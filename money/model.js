import { checkLoanLinks } from './relations.js'
import { checkTracking } from './tracking.js'
import { validateInvestments } from './investments.js'
import { cents, validate } from './ledger.js'
export const collections =
  'accounts tx members rates assets policies pensions budgets settings trades quotes templates reconciliations files drafts'.split(
    ' ',
  )
export const blank = () => Object.fromEntries(collections.map((k) => [k, []]))
// Purchase details follow the expense. Tracking an item never creates a posting.
function purchase(db, t) {
  if (!t || t.lines.length !== 2 || t.reverses) return
  const debit = t.lines.find((l) => +l.amount > 0)
  const credit = t.lines.find((l) => +l.amount < 0)
  const category = db.accounts.find((a) => a.id === debit?.account)
  const payer = db.accounts.find((a) => a.id === credit?.account)
  if (category?.type !== 'expense' || !['asset', 'liability'].includes(payer?.type)) return
  return { date: t.date, currency: category.currency, cost: cents(debit.amount) }
}

export function syncPurchases(db, today) {
  for (const x of db.assets) {
    if (!x.purchaseTx) continue
    const p = purchase(db, db.tx.find((t) => t.id === x.purchaseTx))
    if (!p) throw Error('关联物品需要一笔普通支出，请先取消勾选「同时登记固定资产」。')
    if (p.date > today || (x.sold && p.date > x.sold) ||
        [...x.maintenance, ...x.quotes].some((q) => q.date < p.date))
      throw Error('购买日期不能晚于今天或已有物品记录。')
    if (p.currency !== x.currency && (x.sold || x.maintenance.length || x.quotes.length || x.residual))
      throw Error('物品已有其他金额记录，请先解除关联再更改币种。')
    if (p.cost < x.residual) throw Error('购入价不能低于物品残值。')
    Object.assign(x, p)
  }
}

export function check(db) {
  for (let k of collections) {
    if (
      !Array.isArray(db[k]) ||
      new Set(db[k].map((x) => x.id)).size !== db[k].length ||
      db[k].some((x) => typeof x.id !== 'string' || !x.id)
    )
      throw Error('记录缺少编号或有重复 ' + k)
  }
  validate(db)
  checkTracking(db)
  checkLoanLinks(db)
  validateInvestments(db)
  const journal = new Map(db.tx.map((x) => [x.id, x]))
  for (const x of db.tx) {
    if (x.budgetId) {
      const budget = db.budgets.find(b => b.id === x.budgetId)
      if (budget?.period !== 'special' || x.date < budget.start || x.date > budget.end ||
          !x.lines.some(l => db.accounts.some(a => a.id === l.account && a.type === 'expense')))
        throw Error('请核对专项预算的日期和支出分类。')
    }
    if (x.reverses) {
      const original = journal.get(x.reverses)
      if (
        !original ||
        x.date < original.date ||
        original.lines.length !== x.lines.length ||
        original.lines.some((l, i) => x.lines[i].account !== l.account || +x.lines[i].amount !== -l.amount)
      )
        throw Error('请保留原交易，并确保冲销日期和借贷方向正确。')
    }
  }
  const linked = new Set()
  for (const x of db.assets) {
    if (x.switches?.length) {
      let last = x.date, enabled = !x.switches[0].enabled
      for (const change of x.switches) {
        if (change.date < last || (x.sold && change.date > x.sold) || change.enabled === enabled ||
            (change.enabled && !x.quotes.some(q=>q.date===change.date)))
          throw Error('请保留切换当日的估值，切换日期须在持有期内。')
        last = change.date
        enabled = change.enabled
      }
      if (x.capitalized || enabled !== x.include || !db.accounts.some(a=>a.wealth && a.id===x.account))
        throw Error('固定资产状态与估值记录不一致。')
    }
    if (!x.purchaseTx) continue
    const p = purchase(db, journal.get(x.purchaseTx))
    if (!p || linked.has(x.purchaseTx) || x.source || (x.include && !x.switches?.length) || x.capitalized || x.depreciate ||
        x.date !== p.date || x.cost !== p.cost || x.currency !== p.currency)
      throw Error('固定资产与原支出不一致，请核对关联。')
    linked.add(x.purchaseTx)
  }
  for (const group of [...db.assets, ...db.policies]) {
    for (const event of [...(group.maintenance || []), ...(group.payments || []), ...(group.claims || [])]) {
      if (event.tx && !journal.has(event.tx)) throw Error('请先解除保单或维护记录的交易关联。')
    }
  }
  for (const a of db.pensions)
    if (!db.accounts.some((row) => row.id === a.account)) throw Error('退休账户不存在')
  for (const t of db.templates)
    if (t.lines.some((l) => !db.accounts.some((a) => a.id === l.account)))
      throw Error('交易模板中的科目已移除')
}
export function changes(a, b) {
  let out = []
  for (let k of collections) {
    let old = new Map(a[k].map((x) => [x.id, JSON.stringify(x)]))
    for (let x of b[k]) {
      if (old.get(x.id) !== JSON.stringify(x)) out.push([k, x.id, x])
      old.delete(x.id)
    }
    for (let id of old.keys()) out.push([k, id, null])
  }
  return out
}
export function merge(db, diff) {
  let out = blank()
  for (let k of collections) {
    let map = new Map(db[k].map((x) => [x.id, x]))
    for (let [key, id, x] of diff)
      if (key === k) {
        if (x === null) map.delete(id)
        else if (x.id === id) map.set(id, x)
        else throw Error('编号错误')
      }
    out[k] = Array.from(map.values())
  }
  return out
}

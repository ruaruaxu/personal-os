// Read-only answers for Codex. Every total comes from the same report the pages use.
import { report, cents, shareCents, currencyConverter, categoryPath } from './ledger.js'
const day = /^\d{4}-\d\d-\d\d$/
const money = (n) => Number(n) / 100
const iso = (d) => new Date(d).toISOString().slice(0, 10)
function period({ from, to }, today) {
  const end = to || today, start = from || end.slice(0, 7) + '-01'
  for (const d of [start, end]) if (!day.test(d) || !Number.isFinite(Date.parse(d)) || iso(d) !== d) throw Error('日期请用 YYYY-MM-DD')
  if (start > end) throw Error('起始日期不能晚于结束日期')
  return [start, end]
}
function setup(db, currency) {
  if (!['USD', 'CNY'].includes(currency)) throw Error('请选择币种')
  const accounts = new Map(db.accounts.map((a) => [a.id, a]))
  const paths = new Map(db.accounts.map((a) => [a.id, categoryPath(db.accounts, a).map((p) => p.name)]))
  return { accounts, paths, member: db.members.some((m) => m.id === 'me') ? 'me' : '', convert: currencyConverter(db) }
}
const ranked = (map) => [...map].map(([name, n]) => ({ name, amount: money(n) })).sort((a, b) => b.amount - a.amount)
const add = (map, key, n) => map.set(key, (map.get(key) || 0) + n)

export function analyze(db, args, today) {
  const { group, type = 'expense', currency } = args
  const [from, to] = period(args, today), { accounts, paths, member, convert } = setup(db, currency)
  const base = { from, to, currency, note: '已折合为所选币种，与网页“我”的口径一致。' }
  if (group === 'net_worth') {
    const r = report(db, { from, to, currency, member }), kinds = new Map()
    for (const a of db.accounts) {
      if (!['asset', 'liability'].includes(a.type)) continue
      const n = cents(r.balances[a.id])
      if (n) add(kinds, (a.type === 'asset' ? '资产 / ' : '负债 / ') + (a.kind || '其他'), Number(n))
    }
    return { ...base, group, net: r.net, assets: r.assets, liabilities: r.liabilities, openingNet: r.openingNet, change: Math.round((r.net - r.openingNet) * 100) / 100,
      income: r.income, expense: r.expense, exchangeEffect: r.netFx, groups: ranked(kinds) }
  }
  if (group === 'month') {
    const rows = []
    for (let m = from.slice(0, 7); m <= to.slice(0, 7); ) {
      if (rows.length === 36) throw Error('按月分析一次最多 36 个月')
      const next = iso(Date.UTC(+m.slice(0, 4), +m.slice(5), 1)), last = iso(Date.parse(next) - 864e5)
      const r = report(db, { from: m + '-01' < from ? from : m + '-01', to: last > to ? to : last, currency, member })
      rows.push({ month: m, income: r.income, expense: r.expense, saved: Math.round((r.income - r.expense) * 100) / 100, net: r.net })
      m = next.slice(0, 7)
    }
    return { ...base, group, rows }
  }
  if (!['income', 'expense'].includes(type)) throw Error('请选择收入或支出')
  const r = report(db, { from, to, currency, member }), total = type === 'income' ? r.income : r.expense
  if (group === 'category') {
    const tops = new Map(), subs = new Map()
    for (const a of accounts.values()) {
      const n = a.type === type ? Number(cents(r.activity[a.id] || 0)) : 0
      if (!n) continue
      const path = paths.get(a.id)
      add(tops, path[0], n)
      add(subs, path.join(' / '), n)
    }
    return { ...base, group, type, total, groups: ranked(tops), detail: ranked(subs).slice(0, 60) }
  }
  if (!['merchant', 'tag'].includes(group)) throw Error('请选择分析方式')
  const sums = new Map(), sign = type === 'income' ? -1 : 1
  for (const t of db.tx) {
    if (t.date < from || t.date > to) continue
    for (const l of t.lines) {
      const a = accounts.get(l.account)
      if (a?.type !== type) continue
      const n = sign * Number(shareCents(a, member, cents(convert(l.amount, a.currency, currency, t.date))))
      const keys = group === 'merchant' ? [t.merchant || t.memo || '未填写'] : (t.tags || '').split(/[，,、;；#\n]/).map((x) => x.trim()).filter(Boolean)
      for (const k of keys.length ? keys : ['未打标签']) add(sums, k, n)
    }
  }
  return { ...base, group, type, total, groups: ranked(sums).slice(0, 60),
    ...(group === 'tag' ? { note: '一笔可以有多个标签，各标签相加会超过合计。' } : {}) }
}
export function search(db, args, today) {
  const [from, to] = period({ ...args, from: args.from || '1900-01-01' }, today), { accounts, paths } = setup(db, 'USD')
  const limit = Math.min(Math.max(args.limit || 50, 1), 200), text = (args.text || '').trim().toLowerCase()
  const min = args.min === undefined ? 0 : Number(args.min), max = args.max === undefined ? Infinity : Number(args.max)
  if (!(min >= 0) || !(max >= min)) throw Error('金额范围不正确')
  const found = []
  for (const t of db.tx) {
    if (t.date < from || t.date > to) continue
    const lines = t.lines.map((l) => ({ account: paths.get(l.account)?.join(' / ') || l.account, type: accounts.get(l.account)?.type, currency: accounts.get(l.account)?.currency, amount: Number(l.amount) }))
    const size = Math.max(...lines.map((l) => Math.abs(l.amount)))
    if (size < min || size > max) continue
    if (text && ![t.memo, t.merchant, t.note, t.tags, t.project, ...lines.map((l) => l.account)].some((x) => x?.toString().toLowerCase().includes(text))) continue
    found.push({ id: t.id, date: t.date, memo: t.memo, ...(t.merchant ? { merchant: t.merchant } : {}), ...(t.tags ? { tags: t.tags } : {}), ...(t.note ? { note: t.note } : {}), lines })
  }
  found.sort((a, b) => b.date.localeCompare(a.date))
  return { from, to, matches: found.length, shown: Math.min(limit, found.length), entries: found.slice(0, limit),
    note: '金额为账户原币。支出分类为正数，付款账户为负数。' }
}

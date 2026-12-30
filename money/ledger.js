// Signed posting amounts are debits (+) or credits (-). Only the public
// presentation boundary converts exact integer minor units to major units.
const types = ['asset', 'liability', 'equity', 'income', 'expense']
const cash = new Set(['资金账户', '现金', '银行', '银行存款', '存款', '电子钱包', '活期', '证券现金', '证券'])
const investment = new Set(['资本利得', '投资收益', '股息', '分红', '投资费用'])
const historical = new Set(['固定资产', '累计折旧', '持仓', '证券持仓', '投资资产', '实物资产'])
const flows = ['operating', 'investing', 'financing', 'transfer', 'opening', 'noncash', 'adjustment']
const signed = (account) => (['asset', 'expense'].includes(account.type) ? 1n : -1n)
export const isCash = (account) => account.type === 'asset' && cash.has(account.kind)

// These account ids belong to the completed import. Renaming an account or
// changing its display group must not invalidate already posted trades.
const importedBrokers = new Map([
  ['a7', 'CNY'],
  ['a8', 'CNY'],
  ['a9', 'CNY'],
  ['a21', 'CNY'],
  ['a42', 'USD'],
  ['a43', 'USD'],
])
export function isBroker(db, a) {
  return (
    a?.type === 'asset' &&
    (a.kind === '证券' ||
      (a.kind === '资金账户' &&
        importedBrokers.get(a.id) === a.currency &&
        db.settings?.some((x) => x.id === 'moze' && x.full === true)))
  )
}

function fixed(value, places, label) {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value))
  if (!match || (match[3] || '').length > places)
    throw Error(label + '格式不正确，最多保留 ' + places + ' 位小数')
  return (match[1] ? -1n : 1n) * BigInt(match[2] + (match[3] || '').padEnd(places, '0'))
}
function rounded(n, d) {
  return n < 0n ? -rounded(-n, d) : (n + d / 2n) / d
}
function safe(x) {
  const n = Number(x)
  if (!Number.isSafeInteger(n)) throw Error('金额超出可精确表示的范围')
  return n
}
const minor = (v) => fixed(v, 2, '金额')
const major = (x) => safe(x) / 100
export const cents = (v) => safe(minor(v))
export function decimal(n) {
  if (!Number.isSafeInteger(n)) throw Error('请使用整数分')
  const s = String(Math.abs(n)).padStart(3, '0')
  return (n < 0 ? '-' : '') + s.slice(0, -2) + '.' + s.slice(-2)
}
function dateCheck(date) {
  if (
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    throw Error('日期无效，请使用 YYYY-MM-DD')
}
function currencyCheck(c) {
  if (c !== 'USD' && c !== 'CNY') throw Error('请选择 USD 或 CNY')
}
function rateValue(value) {
  const rate = fixed(value, 12, '汇率')
  if (rate <= 0n) throw Error('汇率必须大于零')
  return rate
}
function fxTable(db) {
  const quotes = new Map()
  for (const tx of db.tx || []) if (tx.fx && !tx.valuationBasis && !tx.localFx) quotes.set(tx.date, rateValue(tx.fx))
  for (const r of db.rates || []) quotes.set(r.date, rateValue(r.rate))
  const dates = [...quotes.keys()].sort()
  return (date) => {
    let l = 0,
      h = dates.length
    while (l < h) {
      const mid = (l + h) >> 1
      if (dates[mid] <= date) l = mid + 1
      else h = mid
    }
    if (!l) throw Error('缺少 ' + date + ' 当日或以前的 USD/CNY 汇率，请先补录')
    return quotes.get(dates[l - 1])
  }
}
export function usdCnyRate(db, date) {
  return Number(fxTable(db)(date)) / 1e12
}
function exchange(x, from, to, date, lookup, override) {
  if (x === 0n || from === to) return x
  const rate = override ? rateValue(override) : lookup(date)
  const scale = 1000000000000n
  return from === 'USD' ? rounded(x * rate, scale) : rounded(x * scale, rate)
}
export function currencyConverter(db) {
  const lookup=fxTable(db)
  return (amount, from, to, date) => major(exchange(minor(amount), from, to, date, lookup))
}
export function convert(db, amount, from, to, date) {
  currencyCheck(from)
  currencyCheck(to)
  return major(exchange(minor(amount), from, to, date, fxTable(db)))
}

// Percentages are precise to six decimal places. Allocate whole cents by
// cumulative ownership to keep all owners' shares equal to the original.
const whole = 100000000n
function portion(a, member) {
  if (!member) return (x) => x
  if (a.owner) return a.owner === member ? (x) => x : () => 0n
  let before = 0n
  for (const id of Object.keys(a.shares || {}).sort()) {
    const after = before + fixed(a.shares[id], 6, '比例')
    if (id === member) return (x) => rounded(x * after, whole) - rounded(x * before, whole)
    before = after
  }
  return () => 0n
}

function balanced(t, usd, cny, lookup) {
  if (usd || cny) {
    if (
      !usd ||
      !cny ||
      (exchange(usd, 'USD', 'CNY', t.date, lookup, t.fx) !== -cny &&
        exchange(cny, 'CNY', 'USD', t.date, lookup, t.fx) !== -usd)
    )
      throw Error(t.date + ' ' + (t.memo || '') + ' 借贷不平衡，请检查分录与汇率')
  }
}

export function categoryPath(accounts, account) {
  const path = [],
    seen = new Set()
  let a = account
  while (a) {
    if (seen.has(a.id)) throw Error('分类上级不能构成循环')
    seen.add(a.id)
    path.unshift(a)
    if (!a.parent) break
    const next = accounts.find((p) => p.id === a.parent)
    if (
      !next ||
      next.type !== a.type ||
      !['expense', 'income'].includes(a.type) ||
      next.currency !== a.currency
    )
      throw Error('上级分类必须同属支出或收入，且币种一致')
    a = next
  }
  return path
}
// An earned income or incurred expense posts once to a clearing account.
// The linked payment only moves that balance to or from the actual cash account.
export function deferPayment(db, t, account, expected, today, id) {
  const bank = db.accounts.find(a => a.id === account)
  if (!bank || !isCash(bank) || bank.archived) throw Error('请选用可收付款的资金账户')
  if (t.date > today) throw Error('尚未发生的收支请在现金规划中添加计划')
  if (expected && expected < t.date) throw Error('预计收付日不能早于发生日')
  const line = t.lines.find(l => l.account === account)
  const type = cents(line.amount) > 0 ? 'asset' : 'liability'
  let clearing = db.accounts.find(a => a.clearingFor === account && a.type === type)
  if (!clearing) {
    const receive = type === 'asset'
    clearing = {
      id: id(), type, kind: receive ? '应收款' : '应付款', clearingFor: account,
      name: (receive ? '待收' : '待付') + ' · ' + bank.name,
      currency: bank.currency, owner: bank.owner, shares: bank.shares,
    }
    db.accounts.push(clearing)
  }
  t.pending = {account, expected, clearing: clearing.id}
  t.flow = 'noncash'
  line.account = clearing.id
}

export function dueAmount(t) {
  return cents(t.lines.find(l => l.account === t.pending.clearing).amount)
}

// Only used for the account report. Never add these rows to the saved ledger.
export function projectedLedger(db, today, end) {
  const paid = new Set(db.tx.filter(t => t.paidFor).map(t => t.paidFor))
  const tx = db.tx.filter(t => t.date <= end).map(t =>
    t.date > today && t.fx ? {...t, localFx:true} : t)
  for (const t of db.tx) {
    if (!t.pending || t.date > today || paid.has(t.id)) continue
    const {expected, account, clearing} = t.pending
    if (!expected || expected < today || expected > end) continue
    const amount = dueAmount(t)
    tx.push({
      id:'forecast:' + t.id, date:expected, projected:true, flow:'operating',
      memo:(amount > 0 ? '预计收款' : '预计付款') + ' · ' + t.memo,
      lines:[{account,amount:decimal(amount)}, {account:clearing,amount:decimal(-amount)}],
    })
  }
  return {...db, tx, projectionDate:today, rates:db.rates.filter(r => r.date <= today)}
}

export function settlePayment(db, key, date, today, id) {
  const t = db.tx.find(x => x.id === key)
  if (!t?.pending || db.tx.some(x => x.paidFor === key)) throw Error('这笔收付已处理，请刷新核对')
  if (!date || date < t.date || date > today) throw Error('实际收付日应在发生日至今天之间')
  const amount = dueAmount(t)
  db.tx.push({
    id: id(), date, flow: 'operating', paidFor: key,
    memo: (amount > 0 ? '收款' : '付款') + ' · ' + t.memo,
    lines: [
      {account: t.pending.account, amount: decimal(amount)},
      {account: t.pending.clearing, amount: decimal(-amount)},
    ],
  })
}

function checkPayments(transactions, accounts) {
  const due = new Map(), paid = new Map()
  for (const t of transactions) {
    if (t.pending) due.set(t.id, t)
    if (t.paidFor) {
      if (paid.has(t.paidFor)) throw Error('一笔待收付只能结清一次')
      paid.set(t.paidFor, t)
    }
  }
  for (const key of paid.keys()) if (!due.has(key)) throw Error('请先撤销收付款，再删除原交易')
  for (const [key, t] of due) {
    const {account, clearing, expected} = t.pending
    const bank = accounts.get(account), accrual = accounts.get(clearing)
    const payment = paid.get(key)
    if (!bank || !isCash(bank) || (!payment && bank.archived) || accrual?.clearingFor !== account ||
        bank.currency !== accrual.currency || accrual.archived)
      throw Error('请保留待收付对应的资金账户，结清后才能归档')
    if (expected) {
      dateCheck(expected)
      if (expected < t.date) throw Error('预计收付日不能早于发生日')
    }
    if (t.lines.length !== 2 || !t.lines.some(l => l.account === clearing) || t.flow !== 'noncash')
      throw Error('待收付需保留原往来分录')
    const n = dueAmount(t), receive = n > 0
    if (accrual.type !== (receive ? 'asset' : 'liability') || accrual.kind !== (receive ? '应收款' : '应付款') ||
        !t.lines.some(l => accounts.get(l.account).type === (receive ? 'income' : 'expense')))
      throw Error('待收付的账户与收支类型不一致')
    if (payment && (payment.date < t.date || payment.lines.length !== 2 || payment.flow !== 'operating' ||
        !payment.lines.some(l => l.account === account && cents(l.amount) === n) ||
        !payment.lines.some(l => l.account === clearing && cents(l.amount) === -n)))
      throw Error('结清金额或日期与原交易不一致，请先撤销收付款')
  }
}

export function validate(db) {
  const accounts = new Map()
  for (const a of db.accounts) {
    if (!a.id || accounts.has(a.id) || !a.name?.trim() || !types.includes(a.type))
      throw Error('科目编号、名称或类别无效')
    currencyCheck(a.currency)
    const shares = Object.values(a.shares || {})
    if (shares.length) {
      let total = 0n
      for (const p of shares) {
        const n = fixed(p, 6, '比例')
        if (n < 0n) throw Error('持有比例不能为负数')
        total += n
      }
      if (total !== whole) throw Error(a.name + ' 的持有比例合计须为 100%')
    }
    if (a.parent) categoryPath(db.accounts, a)
    accounts.set(a.id, a)
  }
  for (const r of db.rates || []) {
    dateCheck(r.date)
    rateValue(r.rate)
  }
  const lookup = fxTable(db),
    ids = new Set()
  for (const t of db.tx) {
    if (!t.id || ids.has(t.id)) throw Error('交易编号重复或缺失')
    ids.add(t.id)
    dateCheck(t.date)
    if (t.valuationBasis) {
      dateCheck(t.valuationBasis)
      if (!t.wealth || t.flow !== 'noncash' || t.valuationBasis > t.date)
        throw Error('估值调整需引用生效日之前或当天的估值。')
    }
    if (!flows.includes(t.flow)) throw Error('请选择现金流分类')
    if (!Array.isArray(t.lines) || t.lines.length < 2) throw Error('分录至少包含借方和贷方')
    if (t.cardPosting) {
      const {account,date}=t.cardPosting
      const card=accounts.get(account)
      if (date!=='') dateCheck(date)
      if (card?.type!=='liability' || card.kind!=='信用卡' || t.pending || t.settlement || t.reverses ||
          (date && date<t.date) || t.lines.length!==2 ||
          !t.lines.some(l=>l.account===account && cents(l.amount)<0) ||
          !t.lines.some(l=>accounts.get(l.account)?.type==='expense' && cents(l.amount)>0))
        throw Error('请核对信用卡消费账户和实际入账日。')
    }
    let usd = 0n,
      cny = 0n,
      usdCash = 0n,
      cnyCash = 0n,
      hasEquity = false
    for (const l of t.lines) {
      const a = accounts.get(l.account)
      if (!a) throw Error('分录引用的科目不存在')
      const n = minor(l.amount)
      safe(n)
      if (!n) throw Error('分录行金额不能为零')
      if (a.currency === 'USD') {
        usd += n
        if (isCash(a)) usdCash += n
      } else {
        cny += n
        if (isCash(a)) cnyCash += n
      }
      if (a.type === 'equity') hasEquity = true
      if (t.flow === 'opening' && ['income', 'expense'].includes(a.type))
        throw Error('期初余额不能使用收支科目')
    }
    balanced(t, usd, cny, lookup)
    if (t.flow === 'noncash' && (usdCash || cnyCash)) throw Error('非现金分录不能改变现金余额')
    if (t.flow === 'opening' && !hasEquity) throw Error('期初余额请使用权益科目作为对方科目')
  }
  checkPayments(db.tx, accounts)
  return true
}

export function nativeBalance(db, id, to = '9999-12-31') {
  const account = db.accounts.find((a) => a.id === id)
  if (!account) throw Error('科目不存在')
  let sum = 0n
  for (const t of db.tx)
    if (t.date <= to) for (const l of t.lines) if (l.account === id) sum += minor(l.amount)
  return major(sum * signed(account))
}

function cashType(t, accounts) {
  if (t.flow !== 'transfer') return t.flow
  const noncash = t.lines.map((l) => accounts.get(l.account)).filter((a) => !isCash(a))
  if (!noncash.length) return 'transfer'
  if (
    noncash.some((a) => ['贷款', '借款', '房贷', '车贷', '长期负债'].includes(a.kind) || a.type === 'equity')
  )
    return 'financing'
  if (noncash.some((a) => historical.has(a.kind) || a.kind === '养老金')) return 'investing'
  return 'operating'
}

// Roll forward once. Historical costs use each posting's rate and ownership
// rounding. Monetary accounts use closing balances and the day's rate.
// Filter the presentation after balancing the complete journal, including both sides of purchases.
export function balanceReport(db, scope) {
  const r = report(db, scope)
  if (!scope.excludedAssets) return r
  let closing = 0n, change = 0n
  for (const id of scope.excludedAssets) {
    closing += minor(r.balances[id])
    change += minor(r.balanceChanges[id])
  }
  return {...r, assets:major(minor(r.assets)-closing), net:major(minor(r.net)-closing),
    openingNet:major(minor(r.openingNet)-closing+change), netChange:major(minor(r.netChange)-change),
    excludedChange:major(-change)}
}

export function dailyWorth(db, from, to, currency, member = '', excludedAssets) {
  const lookup = fxTable(db)
  const flowsById = new Map(db.accounts.filter(a=>a.type==='expense'||a.type==='income')
    .map(a=>[a.id,{a,part:portion(a,member)}]))
  const accounts = new Map(db.accounts.filter(a => (a.type === 'asset' && !excludedAssets?.has(a.id)) || a.type === 'liability')
    .map(a => [a.id, { a, part: portion(a, member), historical: historical.has(a.kind), sum: 0n }]))
  const tx = db.tx.filter(t => t.date <= to).sort((a, b) => a.date.localeCompare(b.date))
  const points = []
  let cursor = 0
  for (let time = Date.parse(from); time <= Date.parse(to); time += 86400000) {
    const date = new Date(time).toISOString().slice(0, 10)
    let income=0n, expense=0n
    while (cursor < tx.length && tx[cursor].date <= date) {
      const t = tx[cursor++]
      for (const l of t.lines) {
        const rec = accounts.get(l.account)
        if (!rec) {
          const f=flowsById.get(l.account)
          if (f && t.date===date && t.flow!=='opening') {
            const v=f.part(exchange(minor(l.amount),f.a.currency,currency,t.valuationBasis||date,lookup,t.fx))
            if (f.a.type==='income') income-=v
            else expense+=v
          }
          continue
        }
        const raw = minor(l.amount)
        rec.sum += rec.historical ? rec.part(exchange(raw, rec.a.currency, currency, t.valuationBasis || t.date, lookup, t.fx)) : raw
      }
    }
    let assets = 0n, liabilities = 0n
    for (const { a, part, historical, sum } of accounts.values()) {
      if (!sum) continue
      const balance = historical ? sum : part(exchange(sum, a.currency, currency, date, lookup))
      if (a.type === 'asset') assets += balance
      else liabilities -= balance
    }
    points.push({ date, value: major(assets - liabilities), assets: major(assets), liabilities: major(liabilities), income:major(income), expense:major(expense) })
  }
  return points
}

// Posting-date conversion for flows and historical-cost balances. Monetary
// balances use the most recent observation on or before each closing date.
export function report(db, { from = '0001-01-01', to = '9999-12-31', currency = 'USD', member = '', projected = false, currentBalance = false } = {}) {
  if (from > to) throw Error('起始日期不能晚于结束日期')
  currencyCheck(currency)
  const accounts = new Map(db.accounts.map((a) => [a.id, a]))
  const lookup = fxTable(db)
  const fields = [
    'assets',
    'liabilities',
    'income',
    'expense',
    'openingNet',
    'openingCash',
    'cash',
    'openingAdjustCash',
    'openingAdjustNet',
    'operating',
    'financing',
    'investing',
    'adjustment',
    'investmentIncome',
    'investmentExpense',
    'revaluation',
    'otherEquity',
    'netFx',
    'fx',
  ]
  const sums = Object.fromEntries(fields.map((k) => [k, 0n]))
  const book = new Map(
    db.accounts.map((a) => [
      a.id,
      { all: 0n, start: 0n, delta: 0n, book: 0n, open: 0n, part: portion(a, member) },
    ]),
  )
  const journal = [],
    cashByTransaction = Object.create(null)
  let memberBalance = 0n,
    periodMember = 0n,
    closingFX = 0n,
    rounding = 0n,
    capital = 0n
  // An opening date of today is the actual balance, before today's unconfirmed payments.
  const startAtActual = projected && (currentBalance || Date.parse(from) === Date.parse(db.projectionDate) + 86400000)
  for (const t of db.tx) {
    if (t.date > to) continue
    const inRange = t.date >= from || (startAtActual && t.projected),
      initial = t.flow === 'opening'
    const amounts = []
    let localUSD = 0n,
      localCNY = 0n
    let cashChange = 0n,
      netChange = 0n,
      total = 0n,
      full = 0n,
      interest = 0n,
      hasDebt = false
    for (const line of t.lines) {
      const a = accounts.get(line.account)
      if (!a) throw Error('分录引用的科目不存在')
      const rec = book.get(a.id),
        raw = minor(line.amount)
      if (a.currency === 'USD') localUSD += raw
      else localCNY += raw
      const value = exchange(raw, a.currency, currency, t.valuationBasis || t.date, lookup, t.fx)
      const slice = rec.part(value)
      full += value
      total += slice
      amounts.push(major(slice))
      rec.all += raw
      rec.book += slice
      if (!inRange) {
        rec.start += raw
        rec.open += slice
        continue
      }
      rec.delta += slice
      if (isCash(a)) cashChange += slice
      if (a.type === 'asset' || a.type === 'liability') netChange += slice
      if (a.type === 'liability') hasDebt = true
      if (a.type === 'expense' && ['利息', '贷款利息', '利息支出'].includes(a.kind)) interest += slice
      if (initial) continue
      if (a.type === 'income') {
        sums.income -= slice
        if (investment.has(a.kind) || (t.trade && ['利息', '手续费'].includes(a.kind)))
          sums.investmentIncome -= slice
      }
      if (a.type === 'expense') {
        sums.expense += slice
        if (investment.has(a.kind) || (t.trade && ['利息', '手续费'].includes(a.kind)))
          sums.investmentExpense += slice
      }
      if (a.type === 'equity') {
        if (a.kind === '重估') sums.revaluation -= slice
        else sums.otherEquity -= slice
      }
    }
    balanced(t, localUSD, localCNY, lookup)
    // Split ownership may place a transaction's two sides in separate
    // households. Do not characterize a contribution as exchange-rate P&L.
    const shareImbalance = member ? total : 0n
    memberBalance += shareImbalance
    if (!member) rounding += full
    if (!inRange) continue
    journal.push({ id: t.id, amounts })
    if (initial) {
      sums.openingAdjustCash += cashChange
      sums.openingAdjustNet += netChange
      continue
    }
    periodMember += shareImbalance
    if (!member) sums.netFx += full
    let flow = cashType(t, accounts)
    if (
      member &&
      flow === 'transfer' &&
      cashChange &&
      new Set(t.lines.map((l) => book.get(l.account).part(whole))).size > 1
    )
      flow = 'financing'
    const detail = { flow, amount: major(cashChange) }
    if (['operating', 'investing', 'financing', 'adjustment'].includes(flow)) {
      sums[flow] += cashChange
      if (flow === 'financing' && hasDebt && interest && cashChange) {
        sums.financing += interest
        sums.operating -= interest
        detail.operating = major(-interest)
        detail.financing = major(cashChange + interest)
      }
    }
    cashByTransaction[t.id] = detail
  }
  const trial = [],
    balances = Object.create(null),
    activity = Object.create(null),
    balanceChanges = Object.create(null)
  let trialSum = 0n
  function trialRow(id, name, amount) {
    trialSum += amount
    trial.push({ id, name, debit: amount > 0n ? major(amount) : 0, credit: amount < 0n ? major(-amount) : 0 })
  }
  const previous = from.slice(0, 8) + String(Number(from.slice(8)) - 1).padStart(2, '0')
  for (const a of db.accounts) {
    const rec = book.get(a.id)
    const monetary = (a.type === 'asset' || a.type === 'liability') && !historical.has(a.kind)
    const current = monetary ? rec.part(exchange(rec.all, a.currency, currency, to, lookup)) : rec.book
    const start = monetary ? rec.part(exchange(rec.start, a.currency, currency, previous, lookup)) : rec.open
    balances[a.id] = major(current * signed(a))
    activity[a.id] = major(rec.delta * signed(a))
    balanceChanges[a.id] = major((current - start) * signed(a))
    trialRow(a.id, a.name, current)
    if (a.type === 'asset' || a.type === 'liability') {
      if (a.type === 'asset') sums.assets += current
      else sums.liabilities -= current
      sums.openingNet += start
      const adjustment = current - rec.book
      sums.netFx += adjustment - (start - rec.open)
      closingFX += adjustment
      if (isCash(a)) {
        sums.cash += current
        sums.openingCash += start
      }
    } else capital -= current
  }
  if (memberBalance) trialRow('@share', '成员往来', -memberBalance)
  if (closingFX + rounding) trialRow('@fx', '汇兑及折算尾差', -closingFX - rounding)
  if (trialSum) throw Error('试算表借贷不平衡')
  sums.openingNet += sums.openingAdjustNet
  sums.openingCash += sums.openingAdjustCash
  sums.otherEquity += periodMember
  sums.net = sums.assets - sums.liabilities
  sums.equity = capital + memberBalance + closingFX + rounding
  sums.netChange = sums.net - sums.openingNet
  sums.profit = sums.income - sums.expense
  sums.otherIncome = sums.income - sums.investmentIncome
  sums.otherExpense = sums.expense - sums.investmentExpense
  sums.fx = sums.cash - sums.openingCash - sums.operating - sums.investing - sums.financing - sums.adjustment
  sums.closingFX = closingFX
  return {
    ...Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, major(v)])),
    balances,
    activity,
    balanceChanges,
    trial,
    journal,
    cashByTransaction,
  }
}

export function shareCents(account, member, n) {
  return safe(portion(account, member)(BigInt(n)))
}

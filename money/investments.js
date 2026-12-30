import { isBroker, cents, decimal, convert, shareCents } from './ledger.js'

const sides = { buy: '买入', sell: '卖出', dividend: '分红', interest: '利息', fee: '费用' }
const assetTypes = ['股票', 'ETF', '基金', '债券', '其他']
const day = 86400000,
  units = 100000000n
const days = (a, b) => (Date.parse(b) - Date.parse(a)) / day
const byDate = (a, b) => a.date.localeCompare(b.date)
const iso = (t) => new Date(t).toISOString().slice(0, 10)
const distinct = (list) => [...new Set(list)]
const acc = (db, id) => db.accounts.find((a) => a.id === id)
const keyOf = (t) => JSON.stringify([t.account, t.symbol])
const required = (ok, msg) => {
  if (!ok) throw Error(msg)
}
function number8(s) {
  const [n, d = ''] = String(s).split('.')
  required(/^\d+(\.\d{1,8})?$/.test(s), '数量和单价应为正数，最多 8 位小数。')
  const i = BigInt(n) * units + BigInt(d.padEnd(8, '0'))
  required(i > 0n, '请填写正数。')
  return i
}
function qtyText(q) {
  return String(q / units) + ('.' + String(q % units).padStart(8, '0')).replace(/\.?0+$/, '')
}
function rounded(n, d) {
  const i = Number((2n * n + d) / (2n * d))
  required(Number.isSafeInteger(i), '金额超过支持范围。')
  return i
}
const gross = (q, p) => rounded(q * number8(p) * 100n, units * units)
function validDate(d) {
  required(
    /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && iso(d) === d,
    '日期应为有效的 YYYY-MM-DD。',
  )
}
function symbol(s) {
  const v = String(s || '')
    .trim()
    .toUpperCase()
  required(
    /^[\p{L}\p{N}][\p{L}\p{N}\-.:_ /]{0,39}$/u.test(v),
    '请填写证券代码或指数名称，仅使用文字、数字、空格或 - . : _ /。',
  )
  return v
}
// Net contributions are positive for funds entering the invested sleeve.
// Commissions on a purchase are included in cost. Sales release weighted average cost.
export function replay(trades) {
  const state = new Map()
  return [...trades].sort(byDate).map((t) => {
    validDate(t.date)
    const k = keyOf(t)
    const old = state.get(k) || { qty: 0n, cost: 0 }
    let { qty, cost } = old,
      flow = 0,
      realized = 0,
      basis = 0
    required(Object.hasOwn(sides, t.kind), '未知的投资交易类型。')
    if (['buy', 'sell'].includes(t.kind)) {
      const q = number8(t.qty),
        amt = gross(q, t.price),
        fee = cents(t.fee || '0')
      required(amt > 0 && fee >= 0, '成交金额须至少为 0.01，手续费不能为负。')
      if (t.kind === 'buy') {
        flow = amt + fee
        qty += q
        cost += flow
      } else {
        required(q <= qty, t.symbol + ' 的卖出数量超过当日持仓。请先核对买入记录。')
        required(fee < amt, '卖出手续费需低于成交金额。')
        flow = fee - amt
        basis = rounded(BigInt(cost) * q, qty)
        qty -= q
        cost -= basis
        realized = -flow - basis
      }
    } else {
      const amt = cents(t.amount)
      required(amt > 0, '分红、利息或费用应为正数。')
      flow = t.kind === 'fee' ? amt : -amt
      realized = -flow
    }
    state.set(k, { qty, cost })
    return { ...t, qtyHeld: qty, cost, flow, realized, basis }
  })
}
function upsert(db, t, id) {
  t.symbol = symbol(t.symbol)
  const broker = acc(db, t.account)
  required(isBroker(db, broker), '请先建立证券现金账户。')
  const overlap = db.trades.find((a) => a.id !== t.id && a.symbol === t.symbol)
  if (overlap)
    required(
      overlap.type === t.type && acc(db, overlap.account).currency === broker.currency,
      '同一代码需使用相同资产类别及币种，请使用带市场后缀的独立代码。',
    )
  const i = db.trades.findIndex((a) => a.id === t.id)
  if (i < 0) db.trades.push(t)
  else db.trades[i] = t
  journals(db, id)
}
function journals(db, id) {
  const entries = []
  for (const t of replay(db.trades)) {
    const broker = acc(db, t.account)
    function linked(type, kind, title, asset = '') {
      let a = db.accounts.find((a) => a.broker === broker.id && a.kind === kind && a.security === asset)
      if (!a) {
        a = {
          id: id(),
          type,
          kind,
          name: broker.name + ' · ' + title,
          broker: broker.id,
          security: asset,
          currency: broker.currency,
          owner: broker.owner || '',
        }
        if (broker.shares) a.shares = broker.shares
        db.accounts.push(a)
      }
      return a.id
    }
    const lines = [{ account: t.account, amount: decimal(-t.flow) }]
    const delta = t.kind === 'buy' ? t.flow : -t.basis
    if (delta) lines.push({ account: linked('asset', '持仓', t.symbol, t.symbol), amount: decimal(delta) })
    if (t.realized) {
      const kind = { fee: '投资费用', sell: '资本利得', dividend: '股息', interest: '利息' }[t.kind]
      lines.push({
        account: linked(t.kind === 'fee' ? 'expense' : 'income', kind, kind),
        amount: decimal(-t.realized),
      })
    }
    const existing = db.tx.find((a) => a.trade === t.id)
    entries.push({
      ...existing,
      id: existing?.id || id(),
      trade: t.id,
      date: t.date,
      memo: sides[t.kind] + ' ' + t.symbol,
      flow: ['buy', 'sell'].includes(t.kind) ? 'investing' : 'operating',
      lines,
    })
  }
  db.tx = db.tx.filter((a) => !a.trade).concat(entries)
}
export function recordTrade(db, t, id) {
  upsert(db, t, id)
}
export function removeTrade(db, tradeId, id) {
  db.trades = db.trades.filter((a) => a.id !== tradeId)
  journals(db, id)
}

// XNPV = 0 with actual days / 365, Newton iteration starting at 10%.
// https://support.microsoft.com/en-gb/excel/functions/xirr-function
export function xirr(flows) {
  const grouped = new Map()
  for (const [d, v] of flows) grouped.set(d, (grouped.get(d) || 0) + v)
  const rows = [...grouped].filter(([, v]) => v).sort(([a], [b]) => a.localeCompare(b))
  if (!rows.some(([, v]) => v > 0) || !rows.some(([, v]) => v < 0)) return null
  const stream = rows.map(([d, v]) => [days(rows[0][0], d) / 365, v])
  const scale = stream.reduce((s, [, v]) => s + Math.abs(v), 0)
  let x = Math.log(1.1)
  for (let i = 0; i < 100; i++) {
    let y = 0,
      dy = 0
    for (const [dt, v] of stream) {
      const pv = v * Math.exp(-dt * x)
      y += pv
      dy -= pv * dt
    }
    if (!Number.isFinite(y) || !Number.isFinite(dy)) return null
    if (Math.abs(y) < scale * 1e-12 && Number.isFinite(Math.expm1(x))) return Math.expm1(x)
    if (dy === 0) return null
    x -= y / dy
  }
  return null
}
function quotesInto(db, items, id) {
  for (const row of items) {
    validDate(row.date)
    const name = symbol(row.symbol)
    number8(row.price)
    const item = { ...row, symbol: name, benchmark: !!row.benchmark }
    required(['USD', 'CNY'].includes(item.currency), '报价币种应为 USD 或 CNY。')
    if (!item.benchmark)
      required(
        !db.trades.some((t) => t.symbol === name && acc(db, t.account).currency !== item.currency),
        '报价与持仓币种不同。',
      )
    const same = db.quotes.find(
      (q) =>
        q.id !== row.id &&
        q.date === row.date &&
        q.symbol === name &&
        q.benchmark === item.benchmark &&
        q.currency === row.currency,
    )
    required(!same, '同日已有 ' + name + ' 的报价，请编辑那条记录。')
    const index = db.quotes.findIndex((q) => q.id === row.id)
    if (index >= 0) db.quotes[index] = item
    else db.quotes.push({ ...item, id: id() })
  }
}
export function importQuotes(db, text, benchmark, id) {
  const lines = text
    .trim()
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.split(',').map((s) => s.trim()))
  required(
    lines.shift().join(',') === 'date,symbol,price,currency' && lines.length > 0,
    '首行需为 date,symbol,price,currency，至少包含一条记录。',
  )
  const rows = lines.map((r) => {
    required(r.length === 4, '每行应有四个字段。')
    return { date: r[0], symbol: r[1], price: r[2], currency: r[3].toUpperCase(), benchmark }
  })
  const copy = { ...db, quotes: [...db.quotes] }
  quotesInto(copy, rows, id)
  db.quotes = copy.quotes
}

function weight(a, member) {
  if (!member || member === 'all') return 1
  if (a.owner) return a.owner === member ? 1 : 0
  return Number(a.shares?.[member] || 0) / 100
}
function fx(db, n, from, to, date) {
  return cents(convert(db, decimal(n), from, to, date).toFixed(2))
}
function summaryStats(path) {
  let peak = 1,
    drawdown = 0
  const monthly = []
  let prev
  for (const { date, nav } of path) {
    peak = Math.max(peak, nav)
    drawdown = Math.min(drawdown, nav / peak - 1)
    if (iso(Date.parse(date) + day).endsWith('-01')) {
      if (prev) {
        const current = new Date(date),
          last = new Date(prev.date)
        if (
          (current.getUTCFullYear() - last.getUTCFullYear()) * 12 +
            current.getUTCMonth() -
            last.getUTCMonth() ===
            1 &&
          prev.nav > 0
        )
          monthly.push(nav / prev.nav - 1)
        else monthly.length = 0
      }
      prev = { date, nav }
    }
  }
  const avg = monthly.reduce((a, b) => a + b, 0) / monthly.length
  // Sample standard deviation of consecutive calendar month-end returns.
  const volatility =
    monthly.length < 2
      ? null
      : Math.sqrt((12 * monthly.reduce((s, r) => s + (r - avg) ** 2, 0)) / (monthly.length - 1))
  return { drawdown, volatility, months: monthly.length }
}
export function portfolio(db, { from, to, currency, member, broker = '', security = '', benchmark = '' }) {
  const txs = replay(
    db.trades.filter(
      (t) =>
        t.date <= to &&
        (!broker || broker === t.account) &&
        (!security || t.symbol === security) &&
        weight(acc(db, t.account), member) > 0,
    ),
  )
  if (!txs.length) return null
  const start = iso(Date.parse(from) - day)
  const holdings = new Map(),
    bench = new Map(),
    series = [],
    costs = [],
    missing = [],
    cash = []
  const dates = new Map()
  const add = (d) => {
    if (!dates.has(d)) dates.set(d, { tx: [], quotes: [] })
    return dates.get(d)
  }
  for (const t of txs) add(t.date).tx.push(t)
  const codes = new Set(txs.map((t) => t.symbol))
  for (const q of db.quotes)
    if (q.date <= to && (q.benchmark ? q.symbol === benchmark : codes.has(q.symbol)))
      add(q.date).quotes.push(q)
  add(start)
  add(to)
  let opening = 0,
    totalFlow = 0, inflow = 0, outflow = 0,
    localNet = 0,
    nav = 1,
    current = null,
    started = false,
    ok = true,
    last = 0,
    first,
    realized = 0
  const valued = (n, date, t) => {
    const a = acc(db, t.account)
    return shareCents(a, member === 'all' ? '' : member, fx(db, n, a.currency, currency, date))
  }
  for (const date of [...dates.keys()].sort()) {
    const { tx, quotes } = dates.get(date)
    let flow = 0
    const prices = new Map()
    for (const t of tx) {
      holdings.set(keyOf(t), t)
      const a = acc(db, t.account)
      if (['buy', 'sell'].includes(t.kind)) prices.set(t.symbol + a.currency, t.price)
      if (date >= from) {
        const amount=valued(t.flow,date,t)
        flow += amount
        if (amount>0) inflow+=amount
        else outflow+=amount
        realized += valued(t.realized, date, t)
        localNet += valued(t.flow, to, t)
      }
    }
    for (const q of quotes) {
      if (q.benchmark) bench.set(date, { price: Number(q.price), currency: q.currency })
      else prices.set(q.symbol + q.currency, q.price)
    }
    if (date < start) continue
    let value = 0,
      whole = true,
      localOpen = 0
    for (const t of holdings.values()) {
      if (!t.qtyHeld) continue
      const a = acc(db, t.account),
        price = prices.get(t.symbol + a.currency)
      const native = price ? gross(t.qtyHeld, price) : null
      const market = native === null ? null : valued(native, date, t)
      if (date === to)
        costs.push({ ...t, price, market, held: qtyText(t.qtyHeld), basisNow: valued(t.cost, to, t) })
      if (market === null) {
        whole = false
        if (date === start || date === to || tx.length) missing.push(date + ' ' + t.symbol)
      } else {
        value += market
        if (date === start) localOpen += valued(native, to, t)
      }
    }
    if (date === start) {
      opening = whole ? value : null
      localNet += localOpen
      if (!whole) ok = false
      if (opening) cash.push([date, -opening])
    }
    if (date === to) current = whole ? value : null
    if (date >= from) {
      totalFlow += flow
      if (flow) cash.push([date, -flow])
    }
    if (!whole) {
      if (tx.length || date === to) ok = false
      continue
    }
    if (!started && !value && !flow) continue
    started = true
    first ??= date
    if (last > 0) nav *= (value - flow) / last
    else if (flow > 0) nav *= value / flow
    else if (date !== start && value - flow !== 0) ok = false
    if (nav < 0) ok = false
    if (ok) series.push({ date, nav, value })
    last = value
  }
  const full = current !== null && opening !== null
  const duration = days(first, to)
  const valid = ok && series.length > 1 && duration > 0
  const ref = bench.get(first)
  if (ref)
    for (const p of series) {
      const b = bench.get(p.date)
      if (b && b.currency === ref.currency) {
        const rate = (d) => fx(db, 1000000, ref.currency, currency, d)
        p.index = (b.price * rate(p.date)) / (ref.price * rate(first))
      }
    }
  const extra = valid ? summaryStats(series) : { volatility: null, drawdown: null, months: 0 }
  return {
    costs,
    txs,
    opening,
    current,
    totalFlow, inflow, outflow,
    realized,
    series,
    missing,
    first,
    profit: full ? current - opening - totalFlow : null,
    fxImpact: full ? localNet - opening - totalFlow : null,
    unrealized: current === null ? null : costs.reduce((s, t) => s + t.market - t.basisNow, 0),
    irr: full ? xirr(cash.concat([[to, current]])) : null,
    twr: valid ? nav - 1 : null,
    annualized: valid && duration >= 365 ? nav ** (365 / duration) - 1 : null,
    ...extra,
  }
}
export function demoInvestments(db, end, brokerageId) {
  let i = 0
  const id = () => 'inv-demo-' + ++i
  const d = new Date(end),
    y = d.getUTCFullYear(),
    m = d.getUTCMonth()
  const dates = [...Array.from({ length: 13 }, (_, i) => iso(Date.UTC(y, m - 12 + i, 0))), end]
  const start = dates[0]
  const quotes = []
  for (const [name, type, qty, prices] of [
    ['NOVA', 'ETF', '10', [100, 99, 106, 107, 103, 101, 110, 106, 112, 116, 118, 115, 120, 124]],
    ['PINE', '股票', '5', [80, 82, 83, 77, 73, 80, 87, 93, 89, 90, 95, 94, 98, 101]],
    ['模拟宽基', '指数', '0', [200, 202, 204, 200, 192, 202, 215, 211, 224, 225, 222, 224, 224, 229]],
  ]) {
    if (type !== '指数')
      upsert(
        db,
        {
          id: id(),
          symbol: name,
          type,
          account: brokerageId,
          date: start,
          kind: 'buy',
          qty,
          price: String(prices[0]),
          fee: '1.00',
        },
        id,
      )
    dates.forEach((date, j) =>
      quotes.push({
        symbol: name,
        currency: 'USD',
        date,
        price: String(prices[j]),
        benchmark: type === '指数',
      }),
    )
    // Fixed illustrative prices only in the demo book. No market data is fetched.
    const recent = days(dates[12], end)
    const path =
      name === 'NOVA'
        ? [0.2, 0.13, 0.51, 0.62, 0.42, 0.83]
        : name === 'PINE'
          ? [0.1, 0.5, 0.45, 0.24, 0.48, 0.92]
          : [0.18, 0.22, 0.48, 0.41, 0.69, 0.75]
    for (let n = 1; n <= 6; n++) {
      const offset = Math.floor((n * recent) / 7)
      if (recent < 7) break
      const date = iso(Date.parse(dates[12]) + offset * day)
      const price = (prices[12] + path[n - 1] * (prices[13] - prices[12])).toFixed(2)
      quotes.push({ symbol: name, currency: 'USD', date, price, benchmark: type === '指数' })
    }
  }
  upsert(
    db,
    {
      id: id(),
      symbol: 'NOVA',
      type: 'ETF',
      account: brokerageId,
      date: dates[8],
      kind: 'dividend',
      amount: '12.00',
    },
    id,
  )
  quotesInto(db, quotes, id)
}

const pct = (v) => (Number.isFinite(v) ? (v * 100).toFixed(2) + '%' : '—')
const filters = { broker: '', security: '', benchmark: null, inception: false, quotes: false }
function curve(path, benchmark, u) {
  if (path.length < 2) return '<p class="muted">至少需要两天可计价的持仓及期间全部资金变动日的价格。</p>'
  return u.chart(path.map(p=>({date:p.date,value:p.nav-1,amount:p.value/100,compare:p.index==null?null:p.index-1})),
    u.currency,{label:'累计回报',investment:true,benchmark})
}
const valuePrefix = 'broker-value-'
const isAccountValue = (x) => x.id.startsWith(valuePrefix)

// Closing values include cash. Only external transfers change capital.
export function accountValues(db, account, to) {
  const rows = db.settings.filter((x) => isAccountValue(x) && x.account === account && x.date <= to).sort(byDate)
  if (!rows.length) return []
  const transfers = db.tx.filter((t) =>
    t.flow === 'transfer' && !t.trade && t.date > rows[0].date && t.date <= rows.at(-1).date &&
    t.lines.some((l) => l.account === account)
  ).sort(byDate)
  let cursor = 0, cumulative = 0
  return rows.map((row, i) => {
    const previous = rows[i - 1]
    if (!previous) return { row, net: null, profit: null, cumulative: null }
    let net = 0
    while (cursor < transfers.length && transfers[cursor].date <= row.date) {
      for (const l of transfers[cursor++].lines) if (l.account === account) net += cents(l.amount)
    }
    const profit = cents(row.value) - cents(previous.value) - net
    cumulative += profit
    return { row, net, profit, cumulative }
  })
}

function valuePanel(u, accounts, selected) {
  const { db, today, to, esc, field, button, modal, save, money } = u
  const edit = (old) => {
    const choices = accounts.filter((a) => !a.archived || a.id === old?.account)
    if (!choices.length) return u.toast('请先在账户页添加证券账户。')
    const initial = selected || (choices.length === 1 ? choices[0].id : '')
    modal(
      old ? '编辑市值' : '更新市值',
      '<div class="fields">' +
        (old ? '<div class="txFact"><small>投资账户</small>' + esc(acc(db, old.account).name) + ' · ' + old.currency + '</div>'
          : field('投资账户', 'account', initial, 'select', [
            ['', '选择账户'], ...choices.map((a) => [a.id, a.name + ' · ' + a.currency]),
          ])) +
        field('估值日期', 'date', old?.date || (to < today ? to : today), 'date') +
        '<div class="wide">' + field('账户总市值（含现金，按账户原币）', 'value', old?.value, 'number') +
        '</div></div><p class="muted">填写当日结束时账户显示的总额。首次记录作为起点，后续自动扣除流水中的净转入。仅用于分析，不改变账户余额。</p>',
      (v) => save((d) => {
        const a = acc(d, old?.account || v.account)
        required(a, '请选择投资账户。')
        validDate(v.date)
        required(v.date <= today, '请选择今天或更早的日期。')
        required(v.value !== '', '请填写账户总市值。')
        const item = { id: old?.id || valuePrefix + u.id(), account: a.id, currency: a.currency,
          date: v.date, value: decimal(cents(v.value)) }
        if (old) d.settings[d.settings.findIndex((x) => x.id === old.id)] = item
        else d.settings.push(item)
      }),
    )
  }
  const amount = (n, a) => n === null ? '—' : (n > 0 ? '+' : '') + money(n / 100, a.currency)
  const cards = accounts.filter((a) => !selected || a.id === selected).map((a) => {
    const history = accountValues(db, a.id, to)
    if (!history.length) return ''
    const { row, net, profit, cumulative } = history.at(-1)
    const stat = (title, value) => '<div><small>' + title + '</small><b>' + value + '</b></div>'
    return '<details class="valueHistory"><summary><span>' + esc(a.name) + ' · ' + a.currency +
      '<small>' + row.date + '</small></span>' +
      stat('总市值', money(row.value, a.currency)) +
      (profit === null ? '<small>首次记录 · 作为基准</small>' :
        stat('本次净转入', amount(net, a)) + stat('较上次盈亏', amount(profit, a)) +
        stat('累计盈亏', amount(cumulative, a))) +
      '<span class="valueExpand">记录 · ' + history.length + '</span></summary>' +
      u.table(['日期', '总市值', '净转入', '较上次盈亏', '累计盈亏', '操作'],
        history.reverse().map((h) => [esc(h.row.date), money(h.row.value, a.currency),
          amount(h.net, a), h.profit === null ? '基准' : amount(h.profit, a), amount(h.cumulative, a),
          button('编辑', () => edit(h.row), 'link')])) +
      '</details>'
  }).join('')
  return '<section class="panel investmentPanel valuePanel"><div class="spread"><h2>账户市值</h2>' +
    button('更新市值', () => edit(), 'primary') + '</div>' +
    (cards || '<p class="muted">按原币记录含现金的账户总市值，更新两次后可看盈亏。</p>') +
    (cards ? '<small>截至 ' + esc(to) + ' · 原币全额，含现金。两次市值的差额扣除期间净转入后为盈亏。</small>' : '') + '</section>'
}
export function resetInvestmentSpan() { filters.inception=false }
export function activeBroker() { return filters.broker }

export function investments(u) {
  const { db, from, to, today, member, currency, esc, money, button, field, save, modal, table, render } = u
  const f = filters
  const brokers = db.accounts.filter((a) => isBroker(db, a))
  const available = brokers.filter((a) => weight(a, member) > 0)
  if (!available.some((a) => a.id === f.broker)) f.broker = ''
  const codes = distinct(db.trades.map((t) => t.symbol))
  const indices = distinct(db.quotes.filter((q) => q.benchmark).map((q) => q.symbol))
  if (!codes.includes(f.security)) f.security = ''
  if (!indices.includes(f.benchmark) && f.benchmark !== '') f.benchmark = indices[0] || ''
  const display = (n) => (n == null ? '—' : money(n / 100, currency))
  const sync = (key, val) => {
    f[key] = val
    render()
  }
  const select = (label, name, value, opts) => field(label, name, value, 'select', opts)
  const note = (t) => `<p class="muted">${esc(t)}</p>`
  const editTrade = (t) => {
    const choices = brokers.filter((a) => !a.archived || a.id === t?.account)
    if (!choices.length) {
      u.toast('请先在账户页添加一个“证券”现金账户。')
      return
    }
    const existing = t?.id
    const code = t?.symbol || f.security
    const type = t?.type || db.trades.find((a) => a.symbol === code)?.type || 'ETF'
    const body = `<div class="fields">
    ${select('投资账户', 'account', t?.account || f.broker || (choices.length === 1 ? choices[0].id : ''), [
      ['', '请选择投资账户'],
      ...choices.map((a) => [a.id, a.name + ' · ' + a.currency]),
    ])}
    ${field('交易日期', 'date', t?.date || today, 'date')}
    ${select('交易类型', 'kind', t?.kind || 'buy', Object.entries(sides))}
    ${select(
      '资产类别',
      'type',
      type,
      assetTypes.map((v) => [v, v]),
    )}
    ${field('证券代码', 'symbol', code || '')}
    ${field('数量 · 买卖', 'qty', t?.qty || '')}
    ${field('成交单价 · 买卖', 'price', t?.price || '')}
    ${field('手续费 · 买卖', 'fee', t?.fee || '0')}
    ${field('实收或实付 · 分红、利息、费用', 'amount', t?.amount || '')}</div>
    ${note('使用账户原币。证券现金的转入转出请通过日常转账登记。修改旧交易会同步重算其后卖出的移动平均成本。')}`
    modal(existing ? '编辑投资交易' : '投资交易', body, (v) => {
      required(v.account, '请选择投资账户。')
      const tx = {
        id: existing || u.id(),
        account: v.account,
        date: v.date,
        type: v.type,
        symbol: v.symbol,
        kind: v.kind,
      }
      if (['buy', 'sell'].includes(v.kind))
        Object.assign(tx, { qty: v.qty.trim(), price: v.price.trim(), fee: v.fee.trim() || '0' })
      else tx.amount = v.amount.trim()
      save((d) => upsert(d, tx, u.id))
    })
  }
  const editQuote = (q = {}) => {
    const code = q.symbol || f.security || codes[0] || ''
    const trade = db.trades.find((t) => t.symbol === code)
    const cur = q.currency || acc(db, trade?.account)?.currency || currency
    modal(
      q.id ? '编辑估值' : '记录估值',
      `<div class="fields">
    ${select('报价类型', 'category', q.benchmark ? 'index' : 'price', [
      ['price', '证券单价'],
      ['index', '基准点位'],
    ])}
    ${field('日期', 'date', q.date || today, 'date')}
    ${field('代码或指数名', 'symbol', code)}
    ${select('币种', 'currency', cur, [
      ['USD', 'USD'],
      ['CNY', 'CNY'],
    ])}
    ${field('单价或点位', 'price', q.price || '')}</div>
    ${note('按交易原币记录，同日价格优先于成交单价。比较基准需录入组合起始日和终止日的指数点位。')}`,
      (v) =>
        save((d) =>
          quotesInto(
            d,
            [
              {
                id: q.id,
                symbol: v.symbol,
                date: v.date,
                price: v.price.trim(),
                currency: v.currency,
                benchmark: v.category === 'index',
              },
            ],
            u.id,
          ),
        ),
    )
  }
  const bulk = () =>
    modal(
      '批量导入估值',
      `${select('每行的数据类型', 'category', 'price', [
        ['price', '证券单价'],
        ['index', '基准点位'],
      ])}
    <p class="muted">粘贴四列 CSV，首行为 date,symbol,price,currency。币种为 USD 或 CNY。遇到重复记录会取消整批导入。</p>
    <textarea required name="csv" style="width:100%;min-height:170px" placeholder="date,symbol,price,currency&#10;2026-01-31,NOVA,45.60,USD"></textarea>`,
      (v) => save((d) => importQuotes(d, v.csv, v.category === 'index', u.id)),
      '导入',
    )
  const remove = (item, trade) =>
    modal(
      '确认删除',
      note(
        item.date +
          ' · ' +
          item.symbol +
          (trade ? ' · 同时撤销这笔分录并重算后续成本。' : ' · 将影响历史估值。'),
      ),
      () =>
        save((d) => {
          if (trade) removeTrade(d, item.id, u.id)
          else d.quotes = d.quotes.filter((q) => q.id !== item.id)
        }),
      '确认删除',
    )
  const filter = () =>
    modal(
      '投资筛选',
      `<div class="fields">
    ${select('证券账户', 'broker', f.broker, [['', '全部账户'], ...available.map((a) => [a.id, a.name])])}
    ${select('证券代码', 'security', f.security, [['', '全部资产'], ...distinct(db.trades.map((t) => t.symbol)).map((x) => [x, x])])}
    ${select('基准指数', 'benchmark', f.benchmark, [['', '不比较'], ...indices.map((x) => [x, x])])}
    ${select('期间', 'span', f.inception ? 'full' : 'range', [
      ['range', '全局所选期间'],
      ['full', '自首次投资起'],
    ])}</div>`,
      (v) => {
        Object.assign(f, {
          broker: v.broker,
          security: v.security,
          benchmark: v.benchmark,
          inception: v.span === 'full',
        })
        render()
      },
      '应用',
    )
  const panel = (title, body, control = '') =>
    `<section class="panel investmentPanel"><div class="row" style="justify-content:space-between"><h2>${title}</h2>${control}</div>${body}</section>`
  const summary = [
    acc(db, f.broker)?.name || '全部投资账户',
    f.security || '全部资产',
    f.inception ? '自首次投资起' : from + ' 至 ' + to,
  ]
  const method = (body) => '<details><summary class="muted">计算说明</summary>' + note(body) + '</details>'
  let html = `<div class="spread investmentTools">
    <div class="row">${button('＋ 记投资', () => editTrade())}${button('筛选与基准', filter)}<details class="more"><summary>估值管理</summary><div>${button('记录估值', () => editQuote())}${button('批量估值', bulk)}${button(f.quotes ? '隐藏历史报价' : '历史报价', () => sync('quotes', !f.quotes))}</div></details></div>
    <span class="muted">${esc(summary.join(' · '))}</span></div>` + valuePanel(u, available, f.broker)
  if (f.quotes)
    html += panel(
      '历史报价',
      table(
        ['日期', '类型', '代码', '币种', '单价或点位', '操作'],
        [...db.quotes]
          .sort((a, b) => byDate(b, a))
          .map((q) => [
            esc(q.date),
            q.benchmark ? '基准' : '证券',
            esc(q.symbol),
            esc(q.currency),
            esc(q.price),
            button('编辑', () => editQuote(q)) + button('删除', () => remove(q, false), 'danger'),
          ]),
      ),
    )
  const begin = f.inception ? '1900-01-01' : from
  const trades = db.trades.filter(
    (t) =>
      t.date <= to &&
      (!f.broker || f.broker === t.account) &&
      (!f.security || f.security === t.symbol) &&
      weight(acc(db, t.account), member),
  )
  const rows = [...trades]
    .reverse()
    .sort((a, b) => byDate(b, a))
    .filter((t) => t.date >= begin)
  const log = panel(
    '投资流水',
    table(
      ['日期', '账户', '证券', '类型', '数量', '单价', '手续费 / 收付', '操作'],
      rows.map((t) => {
        const a = acc(db, t.account)
        return [
          esc(t.date),
          esc(a.name),
          esc(t.symbol),
          sides[t.kind],
          esc(t.qty || '—'),
          esc(t.price || '—'),
          money(Number(t.amount || t.fee || 0), a.currency),
          button('编辑', () => editTrade(t)) + button('删除', () => remove(t, true), 'danger'),
        ]
      }),
    ) + note('流水列示原币全额。组合收益按持有比例汇总，证券账户内未投资现金不计入。'),
  )
  if (!db.trades.length) return html
  if (!trades.length)
    return (
      html +
      panel(
        db.trades.length ? '当前范围没有投资交易' : '还没有投资交易',
        note(
          db.trades.length
            ? '可以切换时间范围或调整筛选条件。'
            : '在投资账户记录买卖和分红，补充估值后查看持仓、收益率和基准走势。',
        ),
      )
    )
  let p
  try {
    p = portfolio(db, { ...f, from: begin, to, currency, member })
  } catch (e) {
    return html + panel('无法计算组合', note(e.message)) + log
  }
  const metric = (label, val) =>
    `<div style="min-width:0;overflow-wrap:anywhere"><span class="muted">${label}</span><div class="num" style="font-size:20px;font-weight:650;text-align:left">${val}</div></div>`
  const node=(label,n)=>'<div><small>'+label+'</small><b class="'+(n>0?'creditBalance':n<0?'owed':'')+'">'+display(n)+'</b></div>'
  const bridge=u.desktop?'<div class="capitalBridge">'+node('期初市值',p.opening)+'<i>＋</i><div>'+
    node('净投入',p.totalFlow)+'<small>投入 '+display(p.inflow)+'<br>转出 '+display(p.outflow)+'</small></div><i>＋</i>'+
    node('期间盈亏',p.profit)+'<i>＝</i>'+node('期末市值',p.current)+'</div>':''
  if (p.missing.length)
    html += panel(
      '需要补充估值',
      note('缺少期初、期末或资金变动日的价格。点击下方项目填写。') +
        `<div class="row">${distinct(p.missing)
          .map((s) => button(s, () => editQuote({ date: s.slice(0, 10), symbol: s.slice(11) })))
          .join('')}</div>`,
    )
  html +=
    '<div class="returnOverview">' +
    panel(
      '持仓收益',
      `<div class="moneyTop"><div class="portfolioValue"><span class="muted">期末市值 · ${currency}</span><strong>${display(p.current)}</strong></div>
    ${metric('期间净投入', display(p.totalFlow))}${metric('期间收益', display(p.profit))}</div>
    ${bridge}<div class="grid2 returnRates">${metric('资金加权年化 · XIRR', pct(p.irr) + (p.irr != null && p.annualized == null ? '<small class="muted" style="display:block;font-size:12px;font-weight:400">期间不足一年，仅供参考</small>' : ''))}${metric('时间加权年化', pct(p.annualized))}${metric('观测最大回撤', pct(p.drawdown))}${metric('年化波动率', pct(p.volatility))}</div>
    <details><summary>收益构成与汇率影响</summary><div class="grid2">
    ${metric('期初市值', display(p.opening))}${metric('期间已实现收益', display(p.realized))}${metric('期末浮动盈亏', display(p.unrealized))}${metric('期间汇率影响', display(p.fxImpact))}</div></details>` +
        method(
          '期间收益 = 期末市值 − 期初市值 − 净投入。分红、利息和卖出款减少净投入。已实现收益含分红、利息和单列费用。浮动盈亏使用期末汇率折算累计持仓价差。汇率影响按期末汇率重算期初价值和每次资金变动，取与交易日折算额之差。',
        ),
    )
  const index = p.series.at(-1)?.index
  html += panel(
    '收益走势 · 时间加权',
    `<div class="row"><b style="color:#245edb">组合 ${pct(p.twr)}</b>${f.benchmark ? `<span style="color:#94621f">${esc(f.benchmark)} · ${index != null && p.twr != null ? pct(index - 1) : '缺同期点位'}</span>` : ''}</div>
    ${p.twr == null ? note('需要至少两天有效估值，以及每个资金变动日的完整持仓价格。') : curve(p.series, f.benchmark, u)}
    ${
      p.twr == null
        ? ''
        : `<details style="margin-bottom:14px"><summary>查看估值明细 · ${p.series.length} 个日期</summary>${table(
            ['日期', '持仓市值', '累计回报', '基准回报'],
            p.series.map((v) => [esc(v.date), display(v.value), pct(v.nav - 1), pct(v.index - 1)]),
          )}</details>`
    }
    ` +
      method(
        '按日末资金进出连接持有期回报。买卖当日未提供估值时使用当日最后成交价。回撤仅基于已观测的完整价格。年化收益需满 365 天，波动率需至少 2 个连续月回报，按样本标准差 × √12。XIRR 需异日正负现金流并能收敛，存在多个解时取从 10% 起算的结果。',
      ),
  )
  html += '</div>'
  const totals = new Map()
  for (const c of p.costs) totals.set(c.type, (totals.get(c.type) || 0) + c.market)
  html += panel(
    '持仓与配置',
    `<div class="row">${p.current ? [...totals].map(([k, v]) => `<b>${esc(k)} · ${pct(v / p.current)}</b>`).join('') : ''}</div>` +
      table(
        ['证券', '账户', '类别', '持有数量', '原币成本', '期末单价', '市值', '配置'],
        p.costs.map((c) => {
          const a = acc(db, c.account)
          return [
            button(c.symbol, () => sync('security', c.symbol)),
            esc(a.name),
            esc(c.type),
            esc(c.held),
            money(c.cost / 100, a.currency),
            c.price
              ? esc(c.price) + ' ' + esc(a.currency)
              : button('补报价', () => editQuote({ symbol: c.symbol, date: to })),
            display(c.market),
            p.current ? pct(c.market / p.current) : '—',
          ]
        }),
      ) +
      note('持有数量与原币成本为账户全额，按移动加权平均成本结转。市值及配置使用所选成员份额。'),
  )
  return html + log
}

// Rebuild the expected postings without touching the stored objects. Import
// and backup restoration use the same journal contract as interactive edits.
export function validateInvestments(db) {
  const values = new Set()
  for (const row of (db.settings || []).filter(isAccountValue)) {
    const account = acc(db, row.account)
    required(isBroker(db, account) && row.currency === account.currency, '请核对估值的投资账户和币种。')
    validDate(row.date)
    const key = row.account + '/' + row.date
    required(!values.has(key), '该日已有市值，请展开账户记录进行编辑。')
    values.add(key)
    cents(row.value)
  }
  const brokers = new Map(db.accounts.map((a) => [a.id, a]))
  const names = new Map()
  for (const t of db.trades) {
    const a = brokers.get(t.account)
    required(
      isBroker(db, a) && assetTypes.includes(t.type) && symbol(t.symbol) === t.symbol,
      '证券账户或投资标的信息不完整。',
    )
    const signature = t.type + '/' + a.currency
    required(
      !names.has(t.symbol) || names.get(t.symbol) === signature,
      '同一证券代码的币种或资产类型不一致。',
    )
    names.set(t.symbol, signature)
  }
  const seen = new Set()
  for (const q of db.quotes) {
    validDate(q.date)
    number8(q.price)
    required(symbol(q.symbol) === q.symbol && ['USD', 'CNY'].includes(q.currency), '报价币种或证券代码错误。')
    const k = JSON.stringify([q.symbol, q.date, q.currency, !!q.benchmark])
    required(!seen.has(k), '存在重复报价。')
    seen.add(k)
  }
  const linked = db.tx.filter((t) => t.trade)
  const byTrade = new Map(linked.map((t) => [t.trade, t]))
  required(
    linked.length === db.trades.length && byTrade.size === linked.length,
    '投资流水和会计分录数量不一致。',
  )
  const copy = { ...db, accounts: [...db.accounts] }
  journals(copy, () => {
    throw Error('投资流水缺少关联科目或分录。')
  })
  for (const journal of copy.tx.filter((t) => t.trade)) {
    const saved = byTrade.get(journal.trade)
    required(
      saved &&
        saved.date === journal.date &&
        saved.flow === journal.flow &&
        saved.lines.length === journal.lines.length &&
        journal.lines.every(
          (line, i) =>
            line.account === saved.lines[i].account && cents(line.amount) === cents(saved.lines[i].amount),
        ),
      '投资流水与分录内容不符，请从投资页编辑。',
    )
  }
}

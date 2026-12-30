import { businesses, transactionIndex, principalLine } from './relations.js'
import { reportExplorer } from './reportExplorer.mjs'
import { trackAdvance, receivableAction, trackingRows, allocateSettlement } from './tracking.js'
import { convert, currencyConverter, categoryPath, cents, decimal, report, isCash, deferPayment, dueAmount, settlePayment } from './ledger.js'
import { cardPairs, localClock, clockOf } from './cards.js'
export const tagList = (t) => [
  ...new Set(
    [t.project, ...String(t.tags || '').split(/[,，、;；#\n]/)]
      .map((x) => x?.trim())
      .filter((x) => x && x !== 'NO_PROJECT'),
  ),
]
function tagChoices(u) {
  return [
    ...new Set(
      [...u.db.tx]
        .reverse()
        .concat(u.past || [])
        .flatMap(tagList),
    ),
  ].slice(0, 48)
}
function tagInput(u, selected, choices = tagChoices(u)) {
  return (
    '<div class="wide tagfield">' +
    u.field('标签 · 可多选，逗号分隔', 'tags', selected.join('，')) +
    '<div class="chips">' +
    choices
      .map(
        (x) =>
          '<button type="button" class="tagpick" aria-pressed="' +
          selected.includes(x) +
          '">' +
          u.esc(x) +
          '</button>',
      )
      .join('') +
    '</div></div>'
  )
}
import { paymentBadge } from './accounts.js'
function entryLabels(u,t) {
  const values=tagList(t)
  return '<div class="wide entryLabels">'+
    '<div class="budgetPick" hidden role="group" aria-label="预算"></div>'+
    '<div class="tagfield entryTags"><div class="tagBox">'+
    '<input name="tags" type="hidden" value="'+u.esc(values.join('，'))+'">'+
    '<div class="tagSelection"></div><input class="tagDraft" aria-label="添加标签" placeholder="＋ 标签" autocomplete="off">'+
    '<div class="tagChoices" hidden></div></div></div>'+
    u.field('备注','note',t.note)+'</div>'
}
function editTags(u,box) {
  const saved=box.querySelector('[name=tags]'), draft=box.querySelector('.tagDraft')
  const chips=box.querySelector('.tagSelection'), suggestions=box.querySelector('.tagChoices')
  let values=tagList({tags:saved.value})
  const choices=Array.from(new Set([...tagChoices(u),...values]))
  function sync() {
    saved.value=tagList({tags:[...values,draft.value].join('，')}).join('，')
    const query=draft.value.trim().toLowerCase()
    suggestions.innerHTML=choices.filter(x=>!values.includes(x) && x.toLowerCase().includes(query))
      .map(x=>'<button type="button" class="tagpick">'+u.esc(x)+'</button>').join('')
    suggestions.hidden=!box.contains(document.activeElement) || !suggestions.childElementCount
  }
  function show() {
    chips.innerHTML=values.map(x=>'<button type="button" class="tagpick" aria-label="移除标签 '+u.esc(x)+'">'+u.esc(x)+'<i aria-hidden="true">×</i></button>').join('')
    draft.placeholder='＋ 标签'
    sync()
  }
  function accept(text) {
    values=tagList({tags:[...values,text].join('，')})
    draft.value=''
    show()
    saved.dispatchEvent(new Event('input',{bubbles:true}))
  }
  draft.onfocus=sync
  draft.oninput=evt=>{
    if (!evt.isComposing && /[,，、;；#]$/.test(draft.value)) accept(draft.value)
    else sync()
  }
  draft.onkeydown=evt=>{
    if (evt.isComposing) return
    if (evt.key==='Enter') {evt.preventDefault();accept(draft.value)}
    if (evt.key==='Escape' && !suggestions.hidden) {evt.preventDefault();suggestions.hidden=true}
  }
  box.onfocusout=evt=>{
    if (box.contains(evt.relatedTarget)) return
    if (draft.value.trim()) accept(draft.value)
    suggestions.hidden=true
  }
  box.onclick=evt=>{
    const b=evt.target.closest('.tagpick')
    if (!b) return
    if (chips.contains(b)) {
      values.splice([...chips.children].indexOf(b),1)
      show()
      saved.dispatchEvent(new Event('input',{bubbles:true}))
    } else accept(b.textContent)
    draft.focus()
  }
  show()
}
function enableTags() {
  const container = document.querySelector('dialog .tagfield'),
    input = container.querySelector('input')
  function refresh() {
    const values = tagList({ tags: input.value })
    for (const el of container.querySelectorAll('.tagpick'))
      el.setAttribute('aria-pressed', values.includes(el.textContent))
  }
  input.oninput = refresh
  container.onclick = (ev) => {
    if (!ev.target.matches('button.tagpick')) return
    const key = ev.target.textContent,
      values = tagList({ tags: input.value })
    input.value = (values.includes(key) ? values.filter((v) => v !== key) : [...values, key]).join('，')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
}
let tags = [],
  matchMode = 'any'
function matchesTags(t) {
  const names = tagList(t)
  return !tags.length || tags[matchMode === 'any' ? 'some' : 'every']((x) => names.includes(x))
}
function tagBadges(u, t, toggle) {
  const keys = tagList(t)
  if (!keys.length) return ''
  return '<span class="txTags">' + keys.map((key) => toggle
    ? u.button(key, () => toggle(key), 'txTag', tags.includes(key))
    : '<span class="txTag">' + u.esc(key) + '</span>'
  ).join('') + '</span>'
}
function historicalDetail(u, t) {
  const { esc: e, modal } = u
  const lines = [
    ['日期', t.date + ' ' + (t.time || '')],
    ['账户', t.account],
    ['原币金额', t.currency + ' ' + t.amount],
    ['类别', t.type],
    ['分类', [t.category, t.sub].filter(Boolean).join(' / ')],
    ['摘要', t.memo],
    ['商家', t.merchant],
    ['标签', tagList(t).join(' · ')],
    ['备注', t.note],
    ['入账日', t.charge],
    ['手续费', t.fee],
    ['奖励', t.bonus],
  ]
  const pair = t.transfer && u.past.find((x) => x.transfer === t.transfer && x.id !== t.id)
  if (pair) lines.push(['对方账户', pair.account + ' · ' + pair.currency + ' ' + pair.amount])
  modal(
    t.amount === 0 ? '零金额记录' : '历史明细',
    u.table(
      ['字段', '记录'],
      lines.filter((r) => r[1]).map(([k, v]) => [k, e(v)]),
    ) + '<p class="muted">按原币保留，未重复计入期初资产。</p>',
  )
}
export function insights(u, kind = false) {
  if (typeof kind === 'string') return reportExplorer(u,kind,{report,categoryPath,tagList,cents,categoryIcon,historicalDetail})
  const { db, member, currency, from, to, button: b, money, esc: e } = u
  const desktop = typeof kind === 'string'
  const byTag = kind === true || kind === 'tag'
  const byBudget = kind === 'budget'
  const accounts = new Map(db.accounts.map((a) => [a.id, a]))
  const entries = new Map(db.tx.map((t) => [t.id, t]))
  const budgets = new Map(db.budgets.filter(x => x.period === 'special').map(x => [x.id, x.name]))
  const breakdown = new Map(), stores = new Map(), largest = []
  let total = 0, refunds = false
  function add(map, key, name, line) {
    if (!map.has(key)) map.set(key, { name, value: 0, lines: [] })
    const group = map.get(key)
    group.value += line.value
    group.lines.push(line)
  }
  // A split belongs to its own category. Totals and rankings count each transaction once.
  function collect(t, lines) {
    if (!lines.length) return
    const keys = byTag ? tagList(t) : []
    let amount = 0
    for (const line of lines) {
      amount += line.value
      if (line.value < 0) refunds = true
      if (byTag) {
        for (const key of keys) add(breakdown, key, key, line)
        if (desktop && !keys.length) add(breakdown, null, '未打标签', line)
      } else if (byBudget) {
        const id = t.budgetId || null
        add(breakdown, id, id ? budgets.get(id) : '日常预算', line)
      } else add(breakdown, line.path[0], line.path[0], line)
      if (t.merchant) add(stores, t.merchant, t.merchant, line)
    }
    total += amount
    if (amount > 0) largest.push({t, value:amount, path:lines[0].path})
  }
  const categories = new Map()
  for (const item of report(db, u).journal) {
    const t = entries.get(item.id)
    if (t.flow === 'opening') continue
    const lines = []
    t.lines.forEach(({account}, i) => {
      const a = accounts.get(account)
      if (a.type !== 'expense') return
      const value = cents(item.amounts[i])
      if (!value) return
      if (!categories.has(account)) categories.set(account, categoryPath(db.accounts, a).map(x => x.name))
      lines.push({t, value, path:categories.get(account)})
    })
    collect(t, lines)
  }
  const prior = u.past.filter(
    (t) => t.date >= from && t.date <= to && t.currency === currency && (!member || member === 'me'),
  )
  for (const t of prior) {
    if (!['支出', '退款', '利息', '手续费'].includes(t.type)) continue
    const value = -Math.round(t.amount * 100)
    if (value) collect(t, [{t, value, path:[t.category || t.type, t.sub].filter(Boolean)}])
  }
  const jump = (tag) => {
    tags = [tag]
    purchaseFilter = business = query = account = ''
    matchMode = 'any'
    limit = 40
    u.analysis('tx', '')
  }
  const open = t => t.lines ? detail(u, t.id) : historicalDetail(u, t)
  const subject = (t, path) => t.memo || t.merchant || path.at(-1)
  // Expense postings are debits. The desktop report shows their effect on the balance.
  const amount = v => desktop && v
    ? '<span class="' + flowColor(-v) + '">' + money(-v / 100, currency) + '</span>'
    : money(v / 100, currency)
  const empty = '<p class="muted">这段时间没有支出记录</p>'
  const drill = ({ name, value, lines }) => {
    u.modal(name + ' · 支出明细',
      '<div class="spread spendSummary"><small>' + e(from + ' 至 ' + to) + '</small><b>' +
      currency + ' ' + amount(value) + '</b></div>' +
      '<div class="spendList">' + [...lines].sort((a,b) => b.t.date.localeCompare(a.t.date))
        .map(({t,value,path}) => {
          const title = subject(t, path)
          const subtitle = [t.date, path.join(' / '), t.merchant !== title && t.merchant].filter(Boolean).join(' · ')
          return b('', () => open(t), 'spendItem').replace('</button>', () =>
            '<span><b>' + e(title) + '</b><small>' + e(subtitle) + '</small></span><b>' +
            amount(value) + '</b></button>')
        }).join('') + '</div>')
  }
  const bars = (map) => {
    const groups = [...map.values()].sort((a,b) => b.value - a.value)
    const high = Math.max(1, ...groups.map(g => Math.abs(g.value)))
    if (desktop && !groups.length) return map === stores ? '<p class="muted">暂无商家记录</p>' : empty
    return '<div class="distribution">' + (groups.map(group => {
      const {name, value} = group
      const color = desktop ? ';background:var(' + (value > 0 ? '--expense' : '--income') + ')' : ''
      const width = '<i style="width:' + Math.abs(value) * 100 / high + '%' + color + '"></i>'
      const price = '<b>' + amount(value) + '</b><small>' +
        (total > 0 ? (value * 100 / total).toFixed(1) + '%' : '—') + '</small>'
      if (!desktop) return '<div><div class="amounts">' +
        (byTag ? b(name, () => jump(name), 'link') : '<span>' + e(name) + '</span>') +
        price + '</div><div class="track">' + width + '</div></div>'
      const icon = kind === 'category' && map === breakdown ? categoryIcon(name) : ''
      return b('', () => drill(group), 'spendGroup' + (value < 0 ? ' refund' : '')).replace('</button>', () =>
        icon + '<span class="spendBar"><span class="amounts"><span>' + e(name) + '</span>' +
        price + '</span><span class="track">' + width + '</span></span></button>')
    }).join('') || '<small>这段时间没有记录</small>') + '</div>'
  }
  function comparison() {
    if (!desktop || byTag || byBudget || !breakdown.size) return ''
    const groups=[...breakdown.values()].sort((a,b)=>b.value-a.value)
    const months=new Map()
    for(let m=from.slice(0,7);m<=to.slice(0,7);) {
      months.set(m,new Map())
      const next=new Date(m+'-01T00:00:00Z')
      next.setUTCMonth(next.getUTCMonth()+1)
      m=next.toISOString().slice(0,7)
    }
    for (const g of groups) for (const l of g.lines) {
      const key=l.t.date.slice(0,7)
      add(months.get(key),g.name,key+' · '+g.name,l)
    }
    const cell=g=>g?b('',()=>drill(g),'link').replace('</button>',()=>amount(g.value)+'</button>'):'—'
    const rows=[...months].reverse().map(([m,map])=>{
      const all=[...map.values()]
      return [m,...groups.map(g=>cell(map.get(g.name))),cell(all.length?{name:m,value:all.reduce((n,g)=>n+g.value,0),lines:all.flatMap(g=>g.lines)}:null)]
    })
    return '<section class="panel monthMatrix"><h2>每月分类支出</h2>'+u.table(['月份',...groups.map(g=>e(g.name)),'合计'],rows)+'</section>'
  }
  const title = byTag ? '标签支出' : byBudget ? '预算支出' : '消费分类'
  const summary = '<section class="panel"><div class="spread"><h2>' + title +
    '</h2><strong>总支出 ' + (desktop ? currency + ' ' : '') + amount(total) + '</strong></div>' +
    bars(breakdown) +
    (byTag ? '<small>同一笔可属于多个标签，总支出只算一次，含未打标签的支出。</small>' : '') +
    (byBudget ? '<small>未关联专项的支出计入日常预算。</small>' : '') +
    (desktop && refunds ? '<small>退款已抵扣支出，正数表示净退回。</small>' : '') +
    (prior.some((t) => t.amount) ? '<p class="muted">早期明细仅含所选原币的已核对记录。</p>' : '') +
    '</section>'
  if (!desktop && byTag) return summary
  const top = largest.sort((a, b) => b.value - a.value).slice(0, 3).map(({t, value, path}) =>
    '<div class="spread item">' +
    (desktop || t.lines ? b(subject(t, path), () => open(t), 'link') : e(subject(t, path))) +
    '<b>' + amount(value) + '</b></div>').join('')
  const rest = '<section class="panel"><h2>最大三笔支出</h2>' +
    (top || (desktop ? '<p class="muted">暂无可排行的支出</p>' : '')) +
    '</section><section class="panel"><h2>商家</h2>' + bars(stores) + '</section>'
  return desktop ? '<div class="spendingReport">' + summary + '<div>' + rest + '</div></div>' + comparison() : summary + rest
}
const categoryIcons = [
  [/餐|外卖|食品|厨房|食材|吃饭/, '#cf8429', 'M4 3v6a3 3 0 0 0 6 0V3M7 3v18M19 3q-5 2-5 11h5m0-11v18'],
  [/饮|咖啡|零食|牛奶|奶茶/, '#cc8240', 'M5 7h14l-2 14H7ZM4 7h16M12 7l2-5h4M7 13q3-2 5 0t5 0'],
  [/购物|日用|日杂|商店/, '#488388', 'M4 8h16l1 13H3ZM8 10V6a4 4 0 1 1 8 0v4'],
  [
    /地铁|公交|火车|通勤/,
    '#4079ae',
    'M5 15V5q0-2 3-2h8q3 0 3 2v10q0 2-2 2H7q-2 0-2-2ZM5 11h14M9 14h.1M15 14h.1M8 17l-3 4M16 17l3 4',
  ],
  [/车|交通|打的|出行/, '#3a7cca', 'M4 11l2-6h12l2 6M3 17h18v-6H3ZM5 17v3m14-3v3M6 14h2m8 0h2'],
  [/服|衣|穿搭|鞋/, '#bf6b76', 'M8 4l-6 3 2 5 3-1v10h10V11l3 1 2-5-6-3a4 4 0 0 1-8 0Z'],
  [/数码|软件|电脑|网络|订阅/, '#5975ad', 'M5 5h14v12H5ZM5 17l-3 3h20l-3-3M10 17h4'],
  [/房|住|租|家庭/, '#248b80', 'M2 11l10-8 10 8M5 9v12h14V9M10 21v-7h4v7'],
  [
    /运动|球|健身/,
    '#9060ac',
    'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M4 7q8 6 0 10M20 7q-8 6 0 10M3 12h18M12 3v18',
  ],
  [
    /音乐|娱乐/,
    '#8460ac',
    'M9 17V6l11-3v12M9 10l11-3M9 17a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0M20 15a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0',
  ],
  [/书|文具|学习|学费/, '#6e6caa', 'M3 4h6l3 2 3-2h6v15h-6l-3 2-3-2H3ZM12 6v15'],
  [/利息|贷款|借入|偿还|分期/, '#6374a3', 'M4 20h16M3 8l9-5 9 5H3Zm3 3v6m6-6v6m6-6v6'],
  [/转账|还款|信用卡|调账|调整/, '#526983', 'M3 7h18l-4-4M21 17H3l4 4'],
  [/工资|收入|奖励|返现|奖金|薪/, '#208974', 'M3 6h18v13H3ZM8 12.5a4 4 0 1 1 8 0 4 4 0 1 1-8 0M5 9h1m12 7h1'],
  [/./, '#607997', 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'],
]
function categoryIcon(label) {
  const [, tone, path] = categoryIcons.find(([key]) => key.test(label || '其他'))
  return (
    '<span class="symbol" style="--tone:' +
    tone +
    '"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="' +
    path +
    '"/></svg></span>'
  )
}
function flowAmount(t, spending) {
  return spending.length
    ? -spending
        .filter((l) => l.a.currency === spending[0].a.currency)
        .reduce((s, l) => s + cents(l.amount), 0) / 100
    : t.lines
      ? null
      : ['支出', '收入', '利息', '退款', '奖励', '返现', '手续费'].includes(t.type)
        ? t.amount
        : null
}
const flowColor = (amount) => (amount > 0 ? 'moneyIn' : amount < 0 ? 'moneyOut' : '')
export function mobileRows(u, records, openPast) {
  const { esc: e, button: b, db } = u
  const acc = new Map(db.accounts.map((a) => [a.id, a]))
  return (
    '<div class="phoneRows">' +
    (records.length || u.hasPlans ? '' : '<p class="quiet">暂无流水</p>') +
    records
      .map((t, i) => {
        const lines = t.lines?.map((l) => ({ ...l, a: acc.get(l.account) })) || []
        const funds = lines.filter((l) => ['liability', 'asset'].includes(l.a.type))
        const spending = lines.filter((l) => ['income', 'expense'].includes(l.a.type))
        const origin = funds.find((l) => +l.amount < 0),
          destination = funds.find((l) => +l.amount > 0)
        const transfer = t.flow === 'transfer' && origin && destination
        const category = transfer ? null : spending[0],
          payment = transfer ? origin : funds[0]
        const amount = flowAmount(t, transfer ? [] : spending)
        const cur = category?.a.currency || payment?.a.currency || lines[0]?.a.currency || t.currency
        const title =
          t.memo === 'MOZE · 期初余额' ? '期初余额' : t.memo || t.sub || t.category || t.type || '查看'
        const glyph = category?.a.name || t.original?.type || t.category || payment?.a.kind || '转账'
        const desc = [
          u.recent ? t.date.slice(5) : '',
          transfer ? origin.a.name + ' → ' + destination.a.name : payment?.a.name || t.account,
          t.merchant,
        ]
          .filter(Boolean)
          .join(' · ')
        const n = Math.abs(amount ?? payment?.amount ?? t.amount ?? lines[0].amount)
        return (
          (!u.chosenDay && (i === 0 || records[i - 1].date !== t.date) ? '<h3>' + e(t.date) + '</h3>' : '') +
          '<div class="phoneEntry">' +
          categoryIcon(glyph) +
          '<div>' +
          b(title, () => (t.lines ? detail(u, t.id) : openPast(t)), 'link') +
          '<small>' +
          e(desc) +
          '</small>' + tagBadges(u, t, u.toggleTag) + '</div><strong class="' +
          flowColor(amount) +
          '">' +
          (amount > 0 ? '+' : amount < 0 ? '−' : '') +
          (cur === 'USD' ? '$' : cur === 'CNY' ? '¥' : e(cur) + ' ') +
          n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
          '</strong></div>'
        )
      })
      .join('') +
    '</div>'
  )
}

const flows = [
  ['operating', '日常收支'],
  ['investing', '投资与资产购置'],
  ['financing', '借款与还本'],
  ['transfer', '内部转账'],
  ['noncash', '非现金'],
  ['adjustment', '余额调整'],
  ['opening', '期初'],
]
const modes = {
  支出: ['expense', 'asset liability', 'operating'],
  收入: ['asset', 'income', 'operating'],
  转账: ['asset', 'asset', 'transfer'],
  信用卡还款: ['liability', 'asset', 'transfer'],
  退款: ['asset liability', 'expense', 'operating'],
  垫付: ['asset', 'asset liability', 'operating'],
  报销: ['asset', 'asset', 'operating'],
  借入: ['asset', 'liability', 'financing'],
  还本付息: ['liability', 'asset', 'financing'],
  分期消费: ['expense', 'liability', 'operating'],
  会计分录: ['', '', 'operating'],
}
const locked = (t) => t.receivableCleanup || t.cardPlan || t.cardPartOf || t.balanceCheck || t.payableExpense || t.pending || t.paidFor || t.settlement || t.trade || t.wealth || t.wealthRef || t.openingAccount
// A new transaction must not inherit an import, receipt, reversal or schedule link.
function reusable(t) {
  const { memo, merchant, project, tags, note, flow, fx, localFx } = t
  return { memo, merchant, project, tags, note, flow, fx, localFx,
    lines: t.lines.map(({ account, amount }) => ({ account, amount })) }
}
function everydayEntry(accounts, t) {
  if (t.lines?.length !== 2 || t.reverses || locked(t)) return
  const dr = t.lines.find(l => +l.amount > 0), cr = t.lines.find(l => +l.amount < 0)
  const a = accounts.find(x => x.id === dr?.account), b = accounts.find(x => x.id === cr?.account)
  if (!a || !b) return
  let mode
  // A card purchase can be noncash on the purchase date. Its two postings still describe an expense.
  if (a.type === 'expense' && ['asset', 'liability'].includes(b.type)) mode = '支出'
  else if (a.type === 'asset' && b.type === 'income') mode = '收入'
  else if (['asset', 'liability'].includes(a.type) && b.type === 'expense') mode = '退款'
  else if (t.flow === 'transfer' && b.type === 'asset') {
    if (a.type === 'asset') mode = '转账'
    if (a.type === 'liability' && a.kind === '信用卡') mode = '信用卡还款'
  }
  if (!mode) return
  const income = mode === '收入'
  return { mode, dr: a.id, cr: b.id, currency: income ? b.currency : a.currency,
    amount: decimal(Math.abs(cents(income ? cr.amount : dr.amount))),
    paid: a.currency === b.currency ? '' : decimal(Math.abs(cents(income ? dr.amount : cr.amount))) }
}
function samePostings(a, b) {
  return a.length === b.length && a.every((line, i) =>
    line.account === b[i].account && cents(line.amount) === cents(b[i].amount))
}
function checkDuplicate(db, rec, form) {
  if (!db.tx.some(t => t.date === rec.date && t.memo === rec.memo && samePostings(t.lines, rec.lines))) return
  let allow = form.querySelector('#allow')
  if (!allow) {
    form.querySelector('.error').insertAdjacentHTML('beforebegin',
      '<label><input id="allow" type="checkbox"> 确认新增相同交易</label>')
    allow = form.querySelector('#allow')
    form.addEventListener('input', event => {
      if (event.target !== allow) allow.checked = false
    })
  }
  if (!allow.checked) throw Error('已有相同日期、摘要和分录的交易')
}
const name = (u, key) => u.esc(u.db.accounts.find((a) => a.id === key)?.name || key)
const month = (d, n) => {
  const x = new Date(d),
    v = x.getUTCDate()
  x.setUTCDate(1)
  x.setUTCMonth(x.getUTCMonth() + n)
  x.setUTCDate(Math.min(v, new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate()))
  return x.toISOString().slice(0, 10)
}
export function installmentSchedule(total,first,principal,anchor,debt,pay,name,offset=0) {
  const count=total-first+1
  if(!Number.isInteger(total) || total<2 || total>120 || !Number.isInteger(first) || first<1 || first>total)
    throw Error('总期数须为 2 至 120 的整数，下期序号须在总期数内')
  if(principal<count) throw Error('每期本金至少为 0.01')
  return Array.from({length:count},(_,i)=>{
    const part=Math.floor(principal/count)+(i<principal%count?1:0)
    return {next:month(anchor,i+offset),memo:name+' · 还款 '+(first+i)+'/'+total,flow:'financing',
      lines:[{account:debt,amount:decimal(part)},{account:pay,amount:decimal(-part)}]}
  })
}
// A dated reclassification moves principal to the card without spending cash.
function principalAccount(db,card,id) {
  let debt=db.accounts.find(a=>a.principalFor===card.id && !a.archived)
  if(!debt) {
    debt={id:id(),name:card.name+' · 分期本金',currency:card.currency,type:'liability',
      kind:'分期未还本金',owner:card.owner,shares:card.shares,principalFor:card.id}
    db.accounts.push(debt)
  }
  return debt.id
}
function cardPart(purchase,debt,card,date,n,index,total,id,original) {
  return {id,date,memo:purchase.memo,flow:'noncash',cardPartOf:purchase.id,part:index,parts:total,
    ...(original?{original,source:original.id}:{}),
    lines:[{account:debt,amount:decimal(n)},{account:card,amount:decimal(-n)}]}
}
export function splitCardPurchase(d,rec,card,count,first,id) {
  if(!first || first<rec.date) throw Error('首期入账日不能早于购买日')
  const debt=principalAccount(d,card,id)
  const credit=rec.lines.find(l=>l.account===card.id)
  credit.account=debt
  rec.cardPlan=card.id
  const schedule=installmentSchedule(count,1,-cents(credit.amount),first,debt,card.id,rec.memo)
  schedule.forEach((p,i)=>d.tx.push(cardPart(rec,debt,card.id,p.next,cents(p.lines[0].amount),i+1,count,id())))
}
export function reviewShopping(d,today,remaining=false) {
  const groups=new Map()
  for(const g of d.settings) if(g.id.startsWith('scheduled-')) for(const t of g.items){
    if(t.type!=='支出'||!t.related||!t.event||!(t.amount<0)) continue
    if(!groups.has(t.event)) groups.set(t.event,[])
    groups.get(t.event).push(t)
  }
  return [...groups].map(([event,future])=>{
    future.sort((a,b)=>a.date.localeCompare(b.date))
    const f=future[0],card=d.accounts.find(a=>a.id===f.accountId)
    const past=d.tx.filter(t=>t.original?.event===event).sort((a,b)=>a.date.localeCompare(b.date))
    const all=past.map(t=>t.original).concat(future)
    const category=past[0]?.lines.find(l=>+l.amount>0)?.account
    const n=all.reduce((sum,t)=>sum-cents(t.amount),0)
    let reason=''
    const delayed=remaining && past.length>0 && all.every(t=>t.charge>t.date)
    const pairs=delayed?cardPairs(d):null
    if(!past.length || (!delayed && past[0].date!==f.charge)) reason='首期或延后入账日期待核实'
    else if(card?.kind!=='信用卡'||card.type!=='liability'||card.archived||card.currency!==f.currency||
      !d.accounts.some(a=>a.id===category&&a.type==='expense'&&a.currency===f.currency)) reason='账户或分类待核实'
    else if(new Set(all.map(t=>t.id)).size!==all.length || all.some((t,i)=>
      !t.id||t.related!==f.related||(!delayed && t.charge!==f.charge)||t.type!=='支出'||t.account!==f.account||
      t.currency!==f.currency||t.memo!==f.memo||t.sub!==f.sub||!(t.amount<0)||!t.date||
      (i && (t.date<=all[i-1].date || (delayed && t.charge<=all[i-1].charge))))) reason='期次或金额不一致'
    else if(![i=>month(delayed?past[0].date:f.charge,i),i=>new Date(Date.parse(f.charge)+i*14*86400000).toISOString().slice(0,10)]
      .some(date=>all.every((t,i)=>t.date===date(i)))) reason='日期不连续'
    else if(past.some(t=>t.date!==t.original.date||t.date>today||t.source!==t.original.id||
      t.memo!==f.memo||locked(t)||t.reverses||t.budgetId||t.lines.length!==2||
      !t.lines.some(l=>(delayed?pairs.get(l.account):l.account)===card.id&&cents(l.amount)===cents(t.original.amount))||
      !t.lines.some(l=>l.account===category&&cents(l.amount)===-cents(t.original.amount))||
      d.assets.some(a=>a.purchaseTx===t.id)||d.tx.some(x=>x.reverses===t.id))) reason='既有流水已调整或有关联'
    else if(future.some(t=>t.accountId!==card.id||d.tx.some(x=>x.source===t.id||x.id==='m'+t.id||
      ((x.date===t.date||x.date===t.charge)&&(x.memo===t.memo||x.lines.some(l=>l.account===card.id&&cents(l.amount)===cents(t.amount)))))||
      d.reconciliations.some(r=>r.account===card.id&&r.date>=t.date))) reason='可能已入账或已经对账'
    return {event,f,card,past,future,category,n,reason,delayed}
  })
}
// Confirm one remaining obligation today. Preserve the existing expense history.
function installmentOffset(d,card,id) {
  let offset=d.accounts.find(a=>a.installmentOffset===card.id)
  if(!offset) {
    offset={id:id(),name:card.name+' · 分期衔接',type:'equity',kind:'自定义',currency:card.currency,
      owner:card.owner,shares:card.shares,installmentOffset:card.id}
    d.accounts.push(offset)
  }
  return offset
}
export function reviseParts(d,key,today,v,id) {
  const rec=d.tx.find(t=>t.id===key)
  const card=d.accounts.find(a=>a.id===rec.cardPlan)
  const debt=principalAccount(d,card,id)
  const future=d.tx.filter(t=>t.cardPartOf===key && t.date>today).sort((a,b)=>a.date.localeCompare(b.date))
  if(!future.length)throw Error('没有未入账分期')
  const total=future[0].parts, count=Number(v.count), amount=cents(v.principal)
  let schedule
  if(v.scheduleMode==='exact'){
    if(!Number.isInteger(count)||count<1||count>total)throw Error('请核对剩余期数')
    let prior=today
    schedule=Array.from({length:count},(_,i)=>{
      const next=v['due'+i], n=cents(v['amount'+i])
      if(!next || next<=prior || n<=0)throw Error('请按日期递增填写今天之后的各期日期与正数本金')
      prior=next
      return {next,n}
    })
    if(schedule.reduce((s,p)=>s+p.n,0)!==amount)throw Error('各期合计应等于剩余本金')
  }else{
    if(!v.next || v.next<=today)throw Error('请选择今天之后的首个入账日')
    const regular=cents(v.regular),last=amount-regular*(count-1)
    if(regular<=0 || last<=0)throw Error('请核对每期金额和尾款')
    schedule=installmentSchedule(total,total-count+1,amount,v.next,debt,card.id,rec.memo)
      .map(({next},i)=>({next,n:i===count-1?last:regular}))
  }
  const delta=amount-future.reduce((s,t)=>s+cents(t.lines.find(l=>l.account===debt).amount),0)
  const moved=v.moved?cents(v.moved):0
  if(moved && (Math.sign(moved)!==Math.sign(delta) || Math.abs(moved)>Math.abs(delta)))throw Error('卡账转回金额不能超过本次本金差额')
  const parts=schedule.map(({next,n},i)=>{
    const old=future.find(p=>p.part===total-count+i+1)
    return cardPart(rec,debt,card.id,next,n,total-count+i+1,total,old?.id||id(),old?.original)
  })
  rec.revisions||=[]
  rec.revisions.push({date:today,previous:future})
  d.tx=d.tx.filter(t=>!future.includes(t))
  d.tx.push(...parts)
  if(delta) d.tx.push({id:id(),date:today,memo:rec.memo+' · 分期本金修订',flow:'noncash',cardPartOf:key,revision:true,
    lines:[{account:debt,amount:decimal(-delta)},
      ...(moved?[{account:card.id,amount:decimal(moved)}]:[]),
      ...(delta!==moved?[{account:installmentOffset(d,card,id).id,amount:decimal(delta-moved)}]:[])]})
}
export function recognizeRemaining(d,event,today,id) {
  const row=reviewShopping(d,today,true).find(x=>x.event===event)
  if(!row || row.reason || row.future[0].date<=today) throw Error('请先核对已到期账款及既有流水')
  const {card,f,future,past}=row
  const debt=principalAccount(d,card,id)
  const amount=future.reduce((n,t)=>n-cents(t.amount),0)
  const offset=installmentOffset(d,card,id)
  const rec={id:id(),date:today,memo:f.memo,flow:'noncash',cardPlan:card.id,remainingOnly:true,
    lines:[{account:offset.id,amount:decimal(amount)},{account:debt,amount:decimal(-amount)}]}
  d.tx.push(rec)
  const ids=new Set(future.map(t=>t.id))
  future.forEach((t,i)=>d.tx.push(cardPart(rec,debt,card.id,row.delayed?t.charge:t.date,-cents(t.amount),past.length+i+1,past.length+future.length,'m'+t.id,t)))
  for(const g of d.settings) if(g.id.startsWith('scheduled-')) g.items=g.items.filter(t=>!ids.has(t.id))
}
export function cancelShoppingReminders(d,event,today) {
  const row=reviewShopping(d,today).find(x=>x.event===event)
  if(!row || row.past.length || row.future.some(t=>t.date<=today || !t.id ||
    t.accountId!==row.f.accountId || t.memo!==row.f.memo || d.tx.some(x=>x.source===t.id || x.id==='m'+t.id)))
    throw Error('只能取消尚未入账的整组未来提醒')
  const selected=new Set(row.future)
  for(const group of d.settings) if(group.id.startsWith('scheduled-'))
    group.items=group.items.filter(t=>!selected.has(t))
}
export function migrateShopping(d,today,id) {
  const remove=new Set()
  for(const {f,card,past,future,category,n,reason} of reviewShopping(d,today)){
    if(reason) continue
    const debt=principalAccount(d,card,id)
    const purchase={id:id(),date:f.charge,memo:f.memo,merchant:f.merchant,project:f.project,tags:f.tags,
      flow:'operating',cardPlan:card.id,lines:[{account:category,amount:decimal(n)},{account:debt,amount:decimal(-n)}]}
    d.tx.push(purchase)
    const total=past.length+future.length
    past.forEach((t,i)=>{
      t.lines.find(l=>l.account===category).account=debt
      Object.assign(t,{cardPartOf:purchase.id,part:i+1,parts:total,flow:'noncash'})
    })
    future.forEach((t,i)=>{
      remove.add(t.id)
      d.tx.push(cardPart(purchase,debt,card.id,t.date,-cents(t.amount),past.length+i+1,total,'m'+t.id,t))
    })
  }
  for(const g of d.settings) if(g.id.startsWith('scheduled-')) g.items=g.items.filter(t=>!remove.has(t.id))
}
function effect(a, sign) {
  if (!sign) return ''
  const title = { asset: '资产', liability: '欠款', expense: '支出', income: '收入', equity: '权益' }
  const debitRaises = a.type === 'asset' || a.type === 'expense'
  return title[a.type] + ((sign > 0) === debitRaises ? '增加' : '减少')
}
const journalHead = '<div class="journalHead"><span>账户或分类</span><span>借方</span><span>贷方</span></div>'
function linesTable(u, t) {
  return '<div class="journal">' + journalHead + t.lines.map((l) => {
    const a = u.db.accounts.find((x) => x.id === l.account)
    return '<div class="posting"><div>' + name(u, l.account) + '<small>' +
      effect(a, +l.amount) + '</small></div>' +
      [1, -1].map((k) => '<span>' + (k * l.amount > 0 ? u.money(Math.abs(l.amount), a.currency) : '') +
        '</span>').join('') + '</div>'
  }).join('') + '</div>'
}
function fact(u, label, value) {
  return value ? '<div class="txFact"><small>' + label + '</small>' + u.esc(value) + '</div>' : ''
}
function txHeader(u, t, edit) {
  const field = (label, key, value, type, options) => edit
    ? u.field(label, key, value, type, options)
    : fact(u, label, options ? options.find(([k]) => k === value)?.[1] : value)
  return '<div class="fields txHeader">' +
    field('摘要', 'memo', t.memo) + field('日期', 'date', t.date, 'date') +
    field('现金流分类', 'flow', t.flow || 'operating', 'select', flows) +
    field('商家', 'merchant', t.merchant) + '</div>'
}
// MOZE links a loan by event and pairs each installment's principal and interest by group.
export function loanLabels(db) {
  const rows = db.tx.map(t=>t.original).filter(x=>x?.event)
  const loans = new Set(rows.filter(x=>x.type==='应付增加' && x.sub==='信用').map(x=>x.event))
  const key = x => x.event + '/' + x.group
  const interest = new Set(rows.filter(x=>x.type==='利息' && x.group).map(key))
  const paired = new Set(rows.filter(x=>loans.has(x.event) && x.type==='偿还' && x.sub==='信用' &&
    x.group && interest.has(key(x))).map(key))
  const confirmed = new Set(rows.filter(x=>paired.has(key(x))).map(x=>x.event))
  return x => {
    if (!x?.event || !confirmed.has(x.event)) return ''
    if (x.type==='应付增加' && x.sub==='信用') return '分期贷款 · 借入本金'
    if (x.type==='偿还' && x.sub==='信用') return '分期贷款 · 偿还本金'
    if (!paired.has(key(x))) return ''
    return x.type==='利息' ? '分期贷款 · 利息' : ''
  }
}
function sourceDetail(u, t) {
  if (!t.original) return ''
  return '<details class="txSource"><summary>' + (u.desktop ? '原始凭证 · 导入时' : '原始记录') + '</summary>' +
    (u.desktop?'<p class="muted">以下为导入时的原始信息，仅供核对。修改交易不会改写这份记录。</p>':'')+
    [t.original, t.counterpart].filter(Boolean).map((x) =>
      '<div class="fields">' + fact(u, '账户', x.account) + fact(u, x.type ? u.esc(x.type) : '金额', x.currency + ' ' + x.amount) +
      fact(u, '账单日', x.charge !== x.date && x.charge) + fact(u, '时间', x.time) +
      fact(u, '调整后', x.balance) + fact(u, '手续费', x.fee) + fact(u, '奖励', x.bonus) + '</div>'
    ).join('') + '</details>'
}
function unlinkPurchase(db, key) {
  const item = db.assets.find((x) => x.purchaseTx === key)
  if (item) delete item.purchaseTx
}

function paymentActions(u, t, remove) {
  const { db, button: b, modal, save, field, esc } = u
  const origin = t.pending ? t : db.tx.find(x => x.id === t.paidFor)
  const paid = t.paidFor ? t : db.tx.find(x => x.paidFor === t.id)
  const {account} = origin.pending
  const bank = db.accounts.find(a => a.id === account)
  const amount = dueAmount(origin), receive = amount > 0
  const action = receive ? '收款' : '付款'
  const summary = esc(bank.name) + '　' + u.money(Math.abs(amount) / 100, bank.currency)
  if (paid) return '<div class="wide"><p class="loanNote">' + paid.date + ' 已' + action + ' · ' + summary +
    '</p><div class="row">' +
    b(t.pending ? '查看' + action + '记录' : '查看原交易', () => detail(u, t.pending ? paid.id : origin.id)) +
    b('撤销' + action, () => modal('撤销' + action + '？',
      '<p>' + summary + '</p><p>撤销实际资金变动，原交易恢复为待' + action + '。如需修改原交易，请先撤销' + action + '。</p>',
      () => save(d => { d.tx = d.tx.filter(x => x.id !== paid.id) }), '确认撤销'), 'danger') +
    '</div></div>'
  return b('确认' + action, () => modal('确认' + action,
      '<p>' + esc(t.memo) + '　' + summary + '</p>' + field('实际' + action + '日', 'date', u.today, 'date') +
      '<p class="muted">按以上金额结清，不再记一次' + (receive ? '收入' : '支出') + '。金额或账户有变动时请先编辑原交易。</p>',
      v => save(d => settlePayment(d, t.id, v.date, u.today, u.id)), '确认' + action), 'secondary') + remove
}

function checkPostingDay(day, purchase, today) {
  if (!day || day<purchase || day>today) throw Error('实际入账日须在消费日和今天之间，含当天。')
}
function cardAction(u,t) {
  const {cardPosting} = t
  if (!cardPosting || !u.desktop) return ''
  const posted = !!cardPosting.date
  const action = posted ? '撤回入账' : '确认入账'
  return u.button(action,()=>u.modal(action,
    '<p>'+u.esc(t.memo)+' · '+name(u,cardPosting.account)+' · 消费日 '+u.esc(t.date)+'</p>'+
    (posted ? '<p>撤回后恢复为待入账，原消费保留。</p>'
      : u.field('实际入账日','date',u.today,'date')+'<p class="muted">仅更新这笔消费的入账状态，不会重复记账。</p>'),
    v=>{
      if (!posted) checkPostingDay(v.date,t.date,u.today)
      return u.save(d=>{d.tx.find(x=>x.id===t.id).cardPosting.date=posted?'':v.date})
    },action))
}

// Only label explicit plan links. Imported memos are not evidence of a payment plan.
function planStatus(t, remaining = 0, today='') {
  if(t.depreciationMonth) return (t.date>today?'预计入账':'已入账')+' · 非现金 · 第 '+t.depreciationMonth+' 个月'
  if(t.revision && t.cardPartOf)return "分期本金修订"
  if(t.cardPartOf) return (t.date>today?'预计自动入账':'自动入账')+' · 第 '+t.part+'/'+t.parts+' 期'
  if(t.remainingOnly) return '分期本金 · 确认剩余负债'
  if(t.cardPlan) return '分期消费 · 已记全额'
  if (t.reverses) return ''
  const source = typeof t.source==='string' ? t.source : ''
  if (remaining || source.startsWith('money:installment:'))
    return '分期消费 · 已入账'+(remaining?' · 待确认 '+remaining+' 期':'')
  if (source.startsWith('money:payment:')) return '分期还款 · 已入账'
  if (source.startsWith('money:recurring:')) return '周期收支 · 已入账'
  return ''
}
function linkedJournal(u,t) {
  if(!u.desktop) return ''
  const index=u.transactionIndex||transactionIndex(u.db,u.loanLabel)
  const links=index.links(t)
  const plans=index.plans.get(index.groupOf(t))||[]
  const accounts=new Map(u.db.accounts.map(a=>[a.id,a]))
  const breakdown=x=>{
    const principal=principalLine(x,accounts)
    if(!principal || cents(principal.amount)<=0) return ''
    const fees=x.lines.filter(l=>accounts.get(l.account)?.type==='expense')
    const fmt=l=>u.money(+l.amount,accounts.get(l.account).currency)
    return fees.length?['本金 '+fmt(principal),...fees.map(l=>accounts.get(l.account).name+' '+fmt(l))].join(' · '):''
  }
  const summary=breakdown(t)?fact(u,'还款明细',breakdown(t)):''
  if(!links.length && !plans.length) return summary
  const amount=x=>{
    if(breakdown(x)) return breakdown(x)
    const line=x.lines[0], a=u.db.accounts.find(a=>a.id===line.account)
    return u.money(Math.abs(line.amount),a.currency)
  }
  const label=x=>[x.date,x.date>u.today?'预计':'',planStatus(x,0,u.today)||index.labels.get(x.id),x.memo,amount(x)].filter(Boolean).join(' · ')
  return summary+'<details class="journalLinks"'+(links.length<=6?' open':'')+'><summary>关联交易 · '+links.length+
    (plans.length?'　待确认计划 · '+plans.length:'')+'</summary><div>'+
    links.map(x=>u.button(label(x),()=>detail(u,x.id),'link')).join('')+
    plans.map(p=>'<small>'+u.esc(p.next+' · 待确认 · '+p.memo+' · '+amount(p))+'</small>').join('')+'</div></details>'
}
export function detail(u, key) {
  const t = u.db.tx.find((x) => x.id === key)
  if (!t) throw Error('交易不存在')
  const { button: b, esc: e, modal, save } = u
  const item = u.db.assets.find((x) => x.purchaseTx === key)
  const remaining = u.db.templates.filter(x => x.installmentOf === key).length
  const warning = (t.payableExpense ? '<p>将撤销溢付转支出，恢复原应付款余额。</p>' : '') +
    (item ? '<p>将解除与「' + e(item.name) + '」的关联，物品及其记录会保留。</p>' : '') +
    (remaining ? '<p>这笔消费还有 ' + remaining + ' 期还款计划，操作后会保留。请另行核对计划。</p>' : '')
  const remove = () => b('删除', () => modal(
    '删除这笔交易？', warning + linesTable(u, t),
    () => save(d => {
      unlinkPurchase(d, key)
      d.tx = d.tx.filter(x => x.id !== key)
    }), '删除'), 'danger')
  const waiting = t.pending && !u.db.tx.some(x => x.paidFor === t.id)
  const restricted = u.desktop && !waiting && t.lines.some(l =>
    u.db.accounts.some(a => a.id === l.account && (a.broker || a.wealth || a.clearingFor)))
  const inline = u.desktop && (waiting || (!restricted && !locked(t)))
  const loan = u.desktop && u.loanLabel?.(t.original) ? '<p class="loanNote">'+u.loanLabel(t.original)+
    (t.original.type==='偿还'?'　本金从应付款转入信用账户，利息另记。':'')+'</p>' : ''
  const status = u.desktop ? fact(u,'计划状态',planStatus(t,remaining,u.today))+linkedJournal(u,t) : ''
  const download = t.attachment ? '<a download="receipt" href="' + u.base + 'file/' + e(t.attachment) + '">下载附件</a>' : ''
  const actions = (u.desktop ? receivableAction(u,t) : '') + (t.payableExpense ? remove() : u.desktop && (t.pending || t.paidFor)
        ? paymentActions(u, t, remove())
        : locked(t) || restricted
        ? '<small>关联记录请在来源页面管理</small>'
        : cardAction(u,t) + (inline ? '' : b('编辑', () => editor(u, t), 'primary')) +
          b('复制', () => editor(u, { ...reusable(t), date: u.today })) +
          (u.desktop ? '<details class="txMore"><summary>更多</summary><div class="row">' : '') +
          b('保存模板', () =>
            modal('保存模板', u.field('名称', 'memo', t.memo), (v) =>
              save((d) => d.templates.push({ ...reusable(t), id: u.id(), memo: v.memo.trim() || t.memo })),
            ),
          ) +
          (!t.cardPosting || t.cardPosting.date ? b(u.desktop ? '新增反向记录' : '抵消这笔账', () =>
            modal(
              u.desktop ? '新增反向记录？' : '抵消这笔账？',
              '<p>保留原记录，并在所选日期新增以下反向分录。只影响账本，不会向银行申请退款。</p>' +
                warning + u.field('生效日期', 'date', u.today, 'date') +
                linesTable(u, { lines: t.lines.map((l) => ({ ...l, amount: -l.amount })) }),
              (v) =>
                save((d) => {
                  if (d.tx.some((x) => x.reverses === key)) throw Error('此交易已冲销')
                  unlinkPurchase(d, key)
                  const {cardPosting,...source}=t
                  d.tx.push({
                    ...source,
                    id: u.id(),
                    memo: '冲销 · ' + t.memo,
                    reverses: key,
                    date: v.date,
                    lines: t.lines.map((l) => ({ ...l, amount: decimal(-cents(l.amount)) })),
                  })
                }),
              u.desktop ? '确认新增' : '确认抵消',
            ),
          ) : '') +
          (u.desktop ? '</div></details>' : '') + remove())
  if (inline) return editor(u, t, { actions, info: loan + status + download })
  modal(
    '交易详情',
    txHeader(u, t, false) + loan + linesTable(u, t) +
      '<div class="txMeta">' + tagBadges(u, t) +
      (item ? fact(u, '关联固定资产', item.name) : '') + status +
      fact(u, '汇率 · 1 USD 折合 CNY', t.fx) + fact(u, '备注', t.note) + download +
      '</div>' + sourceDetail(u, t) + '<div class="row txActions">' + actions + '</div>',
  )
}
export function editor(u, t = {}, inline, initialCadence) {
  const { field: f, db, modal, id, save, esc: e } = u
  if (t.payableExpense) return detail(u,t.id)
  const pending = t.pending
  if (pending) {
    if (db.tx.some(x => x.paidFor === t.id)) throw Error('请先撤销收付款')
    t = {...t, flow: 'operating', lines: t.lines.map(l =>
      l.account === pending.clearing ? {...l, account: pending.account} : l)}
    delete t.pending
  }
  const paired = u.desktop ? cardPairs(db) : new Map()
  if (!t.id && t.lines && paired.size) t = {...t, lines:t.lines.map(l =>
    paired.has(l.account) ? {...l, account:paired.get(l.account)} : l)}
  const all = db.accounts.filter(a => !a.broker && !a.wealth && !a.clearingFor &&
    (!paired.has(a.id) || (t.id && t.lines?.some(l => l.account===a.id))) &&
    (!a.archived || t.lines?.some(l => l.account===a.id)))
  const multiCurrency = new Set(all.map((a) => a.currency)).size > 1
  const opts = (types = '', kind = '') =>
    all
      .filter((a) => !types || types.split(' ').includes(a.type))
      .sort((a, b) => +(b.kind === kind) - +(a.kind === kind))
      .map((a) => [
        a.id,
        categoryPath(db.accounts, a)
          .map((x) => x.name)
          .join(' / ') + (multiCurrency ? ' · ' + a.currency : ''),
      ])
  const sel = (key, options, value) =>
    '<select name="' +
    key +
    '">' +
    options
      .map(
        ([k, n]) =>
          '<option value="' + e(k) + '" ' + (value === k ? 'selected' : '') + '>' + e(n) + '</option>',
      )
      .join('') +
    '</select>'
  const item = t.id && db.assets.find((x) => x.purchaseTx === t.id)
  const tracking = !t.id || item
    ? '<div class="wide itemTrack"><label><input type="checkbox" name="trackItem" ' +
      (item ? 'checked' : '') + '>同时登记固定资产</label>' +
      '<div class="fields itemFields">' + f('物品名称', 'itemName', item?.name) +
      f('物品类别', 'itemKind', item?.kind) +
      '<small class="wide">留空沿用摘要和支出分类。按支出金额跟踪成本，付款只记一次，不计入净资产。</small></div>' +
      (item ? '<small class="unlinkNote">保存后解除关联，保留物品和已有记录。</small>' : '') + '</div>'
    : ''
  const draftCategories = []
  const basic = u.desktop && everydayEntry(all, t)
  const journal = t.lines && !basic
  const specials = u.desktop && !journal ? db.budgets.filter(x => x.period==='special' &&
    (!u.member || x.owner===u.member || x.id===t.budgetId)) : []
  let chosenBudget = t.budgetId || ''
  function budgetFits(x, day, categoryId) {
    if (x.start>day || x.end<day) return false
    if (!x.owner) return true
    const category = all.find(a=>a.id===categoryId) || draftCategories.find(a=>a.id===categoryId)
    return category?.owner ? category.owner===x.owner : category?.shares?.[x.owner]>0
  }
  const info = inline && inline.info + (['支出','收入'].includes(basic?.mode)
    ? fact(u, '原交易汇率 · 1 USD 折合 CNY', t.fx) : '')
  const initial = journal ? '会计分录' : basic ? basic.mode : initialCadence==='cardPayment'?'信用卡还款':'支出'
  const direct = u.desktop && !journal && !t.id
  const types = Object.keys(modes).filter(k => (!t.id && !direct) || k !== '分期消费')
  const hasPlan = t.id && db.templates.some(x => x.installmentOf === t.id)
  const extraFields = tracking + tagInput(u, tagList(t))
  const line = (l = {}) =>
    '<div class="line"><div>' +
    sel('account', opts(), l.account) + '<small></small></div>' +
    '<input type="number" step=".01" min="0" placeholder="—" aria-label="借方" name="debit" value="' +
    (l.amount > 0 ? +l.amount : '') +
    '"><input type="number" step=".01" min="0" placeholder="—" aria-label="贷方" name="credit" value="' +
    (l.amount < 0 ? -l.amount : '') +
    '"><button type="button" class="remove" aria-label="移除分录行">−</button></div>'
  modal(
    t.id ? '编辑交易' : '记一笔',
    (journal ? txHeader(u, t, true) : '') +
      '<div class="fields">' +
      (u.desktop && !journal ? '<div class="entryModes">'+
        '<input type="hidden" name="mode" value="'+initial+'"></div><div class="entryKinds wide" hidden></div>' :
      f(
        '类型',
        'mode',
        initial,
        'select',
        types.map((k) => [k, k]),
      )) +
      (journal ? '' : f('日期', 'date', t.date || u.today, 'date')) +
      (u.desktop ? f('时间','time',t.id?clockOf(t):localClock(),'time').replace('type="time"','type="time" step="1"')
        .replace('</label>',()=> (t.id && !clockOf(t) && t.original?.time?'<small class="sourceTime">原记录时间 '+e(t.original.time)+'</small>':'')+'</label>') : '') +
      '<div id="entries" class="wide"></div>' +
      (journal ? '' : (u.desktop?'<div class="wide entryName">'+f('名称','memo',t.memo)+u.attachment('图片或附件','attachment',t.attachment)+'</div>':f('摘要','memo',t.memo)) + f('商家', 'merchant', t.merchant)) +
      (hasPlan ? '<small class="wide">修改消费不会调整已生成的还款计划，请另行核对。</small>' : '') +
      (u.desktop ? entryLabels(u,t) : extraFields) +
      (u.desktop?'</div><div class="entryExtras"><div class="fields">':
        '</div><details class="entryExtras" '+(journal?'open':'')+'><summary>备注、汇率与附件</summary><div class="fields">') +
      (u.desktop ? tracking : '') +
      (journal ? '' : f('现金流分类', 'flow', t.flow || 'operating', 'select', flows)) +
      f('汇率 · 1 USD 折合 CNY', 'fx', t.fx, 'number') +
      (u.desktop ? '' : f('备注', 'note', t.note)) +
      (u.desktop && !journal?'':u.attachment('小票 · 非敏感附件', 'attachment', t.attachment)) +
      '</div>' + (u.desktop?'':'</details>') + (inline ? '' : sourceDetail(u, t)) +
      (!t.id
        ? '<div class="fields">' +
          f('重复方式', 'repeat', '', 'select', [
            ['', '单次'],
            ['1', '每月'],
            ['3', '每季度'],
            ['12', '每年'],
            ['template', '同时保存为模板'],
          ]) +
          (direct ? '<label class="alsoTemplate" hidden><input type="checkbox">同时保存为模板</label>' : '')+
          '</div>'
        : '') + (u.desktop?'</div>':'') +
      (info ? '<div class="txMeta">' + info + '</div>' : '') +
      (inline ? sourceDetail(u, t) : ''),
    (v, form) => {
      if (inline && form.querySelector('.newCategory input')?.value)
        throw Error('请先选用新分类，或清空新分类名称。')
      if (inline && !isEdited()) return
      if (v.cadence && !v.date) throw Error('请填写交易日期')
      const scheduled = v.cadence === 'installment'
      if (scheduled) {
        if (v.mode!=='支出' || t.id || v.repeat || v.deferred) throw Error('分期仅适用于新建的普通支出')
        v.cr = v.installmentAccount
        v.flow = 'operating'
      }
      const custom = v.mode === '会计分录'
      const categoryId = v.mode==='支出' ? v.dr : v.mode==='收入' ? v.cr : ''
      const added = draftCategories.find(a=>a.id===categoryId)
      const addedParent = added && draftCategories.find(a=>a.id===added.parent)
      let settlementRate
      if (v.original && v.paid) {
        const original=cents(v.amount), actual=cents(v.paid)
        if (original<=0 || actual<=0) throw Error('请按账单填写两种正金额')
        const [usd,cny] = v.original==='USD' ? [original,actual] : [actual,original]
        settlementRate=(cny/usd).toFixed(12)
        if (v.mode==='收入') [v.amount,v.paid]=[v.paid,v.amount]
      }
      const lines = custom
        ? [...form.querySelectorAll('.line')].map((row) => {
            const [a, b] = row.querySelectorAll('input')
            if (+a.value > 0 === +b.value > 0) throw Error('每行只填借方或贷方')
            return {
              account: row.querySelector('select').value,
              amount: decimal(cents(a.value || '0') - cents(b.value || '0')),
            }
          })
        : []
      if (!custom) {
        if (['支出','收入'].includes(v.mode) && !categoryId) {
          const browse = form.querySelector('.browseCat')
          if (browse.getAttribute('aria-expanded') === 'false') browse.click()
          throw Error('请先选择或新建分类')
        }
        if (!v.dr || !v.cr) throw Error('请先创建对应科目')
        if (
          v.paid &&
          [...db.accounts,...draftCategories].find((x) => x.id === v.dr).currency === [...db.accounts,...draftCategories].find((x) => x.id === v.cr).currency
        )
          throw Error('同币种只需填写一笔金额')
        let amount = cents(v.amount),
          interest = cents(v.interest || '0')
        if (amount <= 0 || interest < 0 || v.dr === v.cr) throw Error('请选择不同科目并填写正金额')
        lines.push(
          { account: v.dr, amount: decimal(amount) },
          { account: v.cr, amount: decimal(-cents(v.paid || v.amount) - interest) },
        )
        if (interest) lines.push({ account: v.interestAccount, amount: decimal(interest) })
        if (basic && v.mode === basic.mode && +t.lines[0].amount < 0) lines.reverse()
      }
      const unchanged = t.lines && samePostings(t.lines, lines)
      const rec = {
        ...t,
        id: t.id || id(),
        memo: v.memo.trim() || v.merchant || v.mode,
        merchant: v.merchant,
        project: t.project === 'NO_PROJECT' || tagList(v).includes(t.project) ? t.project : '',
        tags: tagList(v)
          .filter((x) => x !== t.project)
          .join('，'),
        note: v.note,
        flow: v.flow,
        date: v.date,
        ...(u.desktop && clockOf(v)!==clockOf(t) ? {time:clockOf(v)} : {}),
        lines: unchanged ? t.lines : lines,
        attachment: v.attachment,
        fx: t.id && v.original && unchanged ? t.fx : settlementRate || v.fx || undefined,
        ...(settlementRate && (!t.id || !unchanged) ? {localFx:true} : {}),
      }
      if (u.desktop) {
        if (!journal) {
          delete rec.budgetId
          if (v.mode==='支出' && chosenBudget) {
            if (!specials.some(x=>x.id===chosenBudget && budgetFits(x,v.date,categoryId)))
              throw Error('日期或支出分类与专项预算不符，请改选其他专项或日常。')
            rec.budgetId = chosenBudget
          }
        }
        delete rec.cardPosting
        if (v.posting && v.mode==='支出' && !scheduled && !v.deferred && !+v.repeat &&
            all.some(a=>a.id===v.cr && a.type==='liability' && a.kind==='信用卡')) {
          if (!v.date || v.date>u.today) throw Error('请填写今天或更早的消费日期。')
          if (v.posting==='dated') checkPostingDay(v.postingDate,v.date,u.today)
          rec.cardPosting={account:v.cr, date:v.posting==='dated'?v.postingDate:''}
        }
      } else if (rec.cardPosting && !rec.lines.some(l=>l.account===rec.cardPosting.account && +l.amount<0)) {
        delete rec.cardPosting
      }
      if (!t.id && !v.deferred) checkDuplicate(scheduled ? {...db,tx:db.tx.map(x=>x.cardPlan===v.cr?
        {...x,lines:x.lines.map(l=>+l.amount<0?{...l,account:v.cr}:l)}:x)} : db, rec, form)
      const installment = scheduled || v.mode === '分期消费'
      const count = installment ? Number(v.parts) : 1
      if (installment && (!Number.isInteger(count) || count < 2 || count > 120)) throw Error('分期期数须为 2 至 120 的整数')
      if (count > 1 && v.paid) throw Error('跨币种分期请逐笔确认')
      return save((d) => {
        if (addedParent) d.accounts.push(addedParent)
        if (added) d.accounts.push(added)
        if (v.deferred) {
          deferPayment(d, rec, v.mode === '支出' ? v.cr : v.dr, v.expected, u.today, id)
          if (!t.id) checkDuplicate(db, rec, form)
        }
        if (v.trackItem) {
          const expense = lines.find((l) => +l.amount > 0)
          const category = d.accounts.find((a) => a.id === expense?.account)
          const tracked = item ? d.assets.find((x) => x.id === item.id) : {
            id: id(), purchaseTx: rec.id, owner: u.member || '', source: '', account: '',
            include: false, capitalized: false, depreciate: false, months: 36, residual: 0,
            uses: 0, proceeds: 0, quotes: [], maintenance: [],
          }
          tracked.name = v.itemName.trim() || v.memo.trim() || v.merchant.trim() || category?.name
          tracked.kind = v.itemKind.trim() || category?.name
          if (!item) d.assets.push(tracked)
        } else if (item) unlinkPurchase(d, rec.id)
        if (t.id) {
          if (
            d.tx.some((x) => x.settlement === t.source && x.settlement) &&
            !unchanged
          )
            throw Error('已关联信用卡入账，请保留原分录金额和账户')
          if (d.tx.some(x => x.paidFor === t.id)) throw Error('请先撤销收付款')
          d.tx[d.tx.findIndex((x) => x.id === t.id)] = rec
          return
        }
        d.tx.push(rec)
        if (u.desktop && v.mode==='垫付') trackAdvance(d,rec,v.dr)
        if (u.desktop && v.mode==='借入' && d.accounts.some(a=>a.id===v.cr && a.kind==='应付款'))
          d.settings.push({id:'tracking:'+rec.id,origin:rec.id,account:v.cr,currency:d.accounts.find(a=>a.id===v.cr).currency,
            person:rec.merchant||'',stopped:false,payments:[]})
        if (u.desktop && v.originTx) {
          const account=v.mode==='报销'?v.cr:v.dr
          if(d.accounts.some(a=>a.id===account && ['应付款','应收款'].includes(a.kind))) allocateSettlement(d,rec,account,v.originTx)
          else rec.loanOf=v.originTx
        }
        if (count > 1) {
          const debt = db.accounts.find((a) => a.id === v.cr),
            n = cents(v.amount)
          if (debt?.type!=='liability' || d.accounts.find((a) => a.id === v.pay)?.currency !== debt.currency ||
              d.accounts.find(a=>a.id===v.dr)?.currency!==debt.currency || n < count)
            throw Error('请使用同币种还款账户，并检查分期金额')
          if (scheduled && !rec.source) rec.source = 'money:installment:'+rec.id
          const automatic=scheduled && debt.kind==='信用卡'
          if(automatic) splitCardPurchase(d,rec,debt,count,v.firstPosting,id)
          for(const part of installmentSchedule(count,1,n,automatic?v.firstPosting:v.date,v.cr,v.pay,rec.memo,1))
            d.templates.push({id:id(),installmentOf:rec.id,...part})
        }
        if (v.repeat) {
          const planId = id()
          if (direct && !rec.source && +v.repeat && ['支出','收入'].includes(v.mode)) rec.source='money:recurring:'+planId
          d.templates.push({
            ...reusable(rec),
            id: planId,
            anchor: v.date,
            next: v.repeat === 'template' ? '' : month(v.date, +v.repeat),
            every: +v.repeat || 0,
          })
        }
      })
    },
  )
  if (u.desktop) editTags(u,document.querySelector('dialog .entryTags'))
  else enableTags()
  const form = document.querySelector('dialog form'),
    area = form.querySelector('#entries')
  const dateField = u.desktop && !journal && form.elements.date.parentElement
  const nameRow=form.querySelector('.entryName')
  if (nameRow) {
    form.classList.add('quickEntry')
    const more=document.createElement('details')
    more.className='quickMore wide'
    more.innerHTML='<summary>商家、标签与备注</summary>'
    const merchant=form.elements.merchant.parentElement
    merchant.before(more)
    more.append(merchant,form.querySelector('.entryLabels'))
    more.open=!!(t.merchant || t.note || tagList(t).length)
    more.addEventListener('invalid',()=>{more.open=true},true)
    const file=nameRow.querySelector('[data-file]')
    const label=file.parentElement
    label.classList.add('entryFile')
    label.title='图片或 PDF，请勿上传敏感信息'
    const caption=document.createElement('span')
    const updateFile=()=>caption.textContent=file.files[0]?.name || (file.dataset.prev?'已关联附件':'＋ 图片或附件')
    label.replaceChildren(caption,file)
    file.setAttribute('aria-label','图片或附件')
    file.onchange=updateFile
    updateFile()
  }
  const labels = {
    支出: ['支出分类', '付款账户'],
    收入: ['收款账户', '收入分类'],
    转账: ['转入账户', '转出账户'],
    信用卡还款: ['待还信用卡', '付款账户'],
    退款: ['退款到账', '原支出分类'],
    垫付: ['应收账户', '付款账户'],
    报销: ['收款账户', '应收账户'],
    借入: ['收款账户', '借款账户'],
    还本付息: ['贷款账户', '还款账户'],
    分期消费: ['支出分类', '分期账户'],
  }
  function showTracking() {
    const toggle = form.elements.trackItem
    if (!toggle) return
    const box = toggle.closest('.itemTrack')
    toggle.disabled = !item && (form.elements.mode.value !== '支出' || !!form.elements.repeat?.value ||
      form.elements.cadence?.value==='installment')
    box.hidden = toggle.disabled
    box.querySelector('.itemFields').hidden = !toggle.checked
    if (item) box.querySelector('.unlinkNote').hidden = toggle.checked
  }
  if (tracking) {
    form.elements.trackItem.onchange = showTracking
    form.elements.itemName.placeholder = '同摘要'
    form.elements.itemKind.placeholder = '同支出分类'
    if (form.elements.repeat) form.elements.repeat.onchange = showTracking
  }
  function entrySchedule(expense,payment,entry,unit,sync) {
    const modes = [['single','单次'],['recurring','周期']]
    if (expense) modes.push(['installment','分期'])
    entry.insertAdjacentHTML('afterend','<div class="wide entrySchedule">'+
      '<div class="entryCadence" role="group" aria-label="记账方式">'+
      modes.map(([value,label])=>'<button type="button" data-value="'+value+'">'+label+'</button>').join('')+
      '</div><input type="hidden" name="cadence" value="single">'+
      '<label hidden>重复周期'+sel('interval',[['1','每月'],['3','每季度'],['12','每年']],'1')+'</label></div>'+
      '<small class="wide cadenceHint" hidden></small>')
    const {cadence,interval,repeat}=form.elements
    const template=form.querySelector('.alsoTemplate')
    const check=template.querySelector('input')
    check.checked=false
    repeat.parentElement.hidden=true
    const buttons=area.querySelectorAll('.entryCadence button')
    const hint=area.querySelector('.cadenceHint')
    const choose=()=>{
      const single=cadence.value==='single', recurring=cadence.value==='recurring'
      for (const b of buttons) b.setAttribute('aria-pressed',String(b.dataset.value===cadence.value))
      interval.disabled=interval.parentElement.hidden=!recurring
      template.hidden=!single
      repeat.value=recurring?interval.value:single && check.checked?'template':''
      hint.hidden=single
      if (recurring) hint.textContent='本笔保存后入账。后续每期在「账户 → 预测」确认后入账。'
      showTracking()
      sync()
    }
    for (const b of buttons) b.onclick=()=>{
      if (cadence.value===b.dataset.value) return
      cadence.value=b.dataset.value
      if(!initialCadence) cadence.dispatchEvent(new Event('input',{bubbles:true}))
      choose()
    }
    check.onchange=interval.onchange=choose
    if (expense) {
      payment.parentElement.insertAdjacentHTML('afterend',f('分期账户','installmentAccount','','select',[]))
      area.querySelector('.everyday').insertAdjacentHTML('beforeend',
        f('分期月数','parts',3,'number')+f('首期入账日','firstPosting',form.elements.date.value,'date')+f('还款账户','pay','','select',[]))
      Object.assign(form.elements.parts,{min:'2',max:'120',step:'1',required:true})
    }
    const configure=()=>{
      const installment=cadence.value==='installment'
      const {installmentAccount,parts,pay,firstPosting}=form.elements
      if (!expense) return
      payment.disabled=payment.parentElement.hidden=installment
      for (const field of [installmentAccount,parts,pay,firstPosting])
        field.disabled=field.parentElement.hidden=!installment
      if (!installment) return
      if (installmentAccount.dataset.unit!==unit.value) {
        const candidates=all.filter(a=>a.currency===unit.value && (!u.member || a.owner===u.member || a.shares?.[u.member]))
        const fill=(field,items)=>{
          field.replaceChildren(...items.map(a=>new Option(a.name+' · '+a.currency,a.id)))
          if (!items.length) field.add(new Option('暂无 '+unit.value+' 账户',''))
          if (items.some(a=>a.id===payment.value)) field.value=payment.value
          field.required=true
        }
        fill(installmentAccount,candidates.filter(a=>a.type==='liability').sort((a,b)=>+(b.kind==='信用卡')-+(a.kind==='信用卡')))
        fill(pay,candidates.filter(isCash).sort((a,b)=>+(b.kind==='银行')-+(a.kind==='银行')))
        installmentAccount.dataset.unit=unit.value
      }
      const automatic=all.some(a=>a.id===installmentAccount.value && a.kind==='信用卡')
      firstPosting.disabled=firstPosting.parentElement.hidden=!automatic
      firstPosting.required=automatic
      firstPosting.min=form.elements.date.value
      if(!firstPosting.dataset.set) firstPosting.value=form.elements.date.value
      firstPosting.oninput=()=>firstPosting.dataset.set='1'
      installmentAccount.onchange=configure
      hint.textContent = !installmentAccount.value || !pay.value
        ? '请先添加同为 '+unit.value+' 的分期账户和还款账户，或切换实际币种。'
        : automatic?'购买日记全额支出，首期起按月自动转入信用卡。次月起的还款仅供提醒，不自动扣款。仅支持免息、无手续费分期。' : '购买日记全额支出，次月起在「现金规划」逐期确认还款。仅支持同币种，不含利息或手续费。'
    }
    for (const b of buttons) b.setAttribute('aria-pressed',String(b.dataset.value===cadence.value))
    interval.disabled=true
    template.hidden=false
    return configure
  }
  function update() {
    if (dateField) form.elements.date.oninput = null
    if (u.desktop) {
      const picker=form.querySelector('.budgetPick')
      picker.hidden=true
      picker.replaceChildren()
    }
    if (direct) {
      form.elements.repeat.value = ''
      form.elements.repeat.parentElement.hidden = false
      form.elements.repeat.onchange = showTracking
      form.querySelector('.alsoTemplate').hidden = true
    }
    form.elements.fx.disabled=form.elements.fx.parentNode.hidden=false
    form.elements.flow.disabled=form.elements.flow.parentNode.hidden=false
    const mode = form.elements.mode.value,
      [debit, credit, flow] = modes[mode]
    const prefill = basic && basic.mode === mode ? basic : null
    const amount = form.elements.amount?.value || prefill?.amount || ''
    if (dateField) area.after(nameRow,dateField,form.elements.time.parentElement)
    form.elements.flow.value = (mode === '会计分录' || prefill) && t.flow ? t.flow : flow
    const k =
      mode === '信用卡还款' ? '信用卡' : mode === '垫付' ? '应收款' : mode === '还本付息' ? '贷款' : ''
    area.innerHTML =
      mode === '会计分录'
        ? '<div class="journal" id="lines">' + journalHead +
          (t.lines || [{}, {}]).map(line).join('') +
          '</div><button type="button" id="split">＋ 添加分录行</button>'
        : '<div class="fields everyday">' +
          '<div class="wide amountEntry">' +
          f(mode === '还本付息' ? '本金' : '金额', 'amount', amount, 'number') +
          '</div>' +
          '<div class="wide pickChips" hidden></div>' +
          f(labels[mode][0], 'dr', prefill?.dr, 'select', opts(debit, k)) +
          f(
            labels[mode][1],
            'cr',
            prefill?.cr,
            'select',
            opts(
              credit,
              mode === '报销' ? '应收款' : mode === '分期消费' ? '信用卡' : mode === '借入' ? '贷款' : '',
            ),
          ) +
          f('转出金额', 'paid', prefill?.paid, 'number') +
          (mode === '还本付息'
            ? f('利息', 'interest', '', 'number') +
              f('利息费用科目', 'interestAccount', '', 'select', opts('expense', '贷款利息'))
            : '') +
          (mode === '分期消费'
            ? f('分期月数', 'parts', 3, 'number') +
              f('还款账户', 'pay', '', 'select', opts('asset', '银行')) +
              '<small class="wide">购买日记全额消费，次月起按月均分本金。在' +
              (u.desktop ? '「现金规划」' : '「模板与计划」') + '逐期确认还款。仅支持同币种，不含利息和手续费。</small>'
            : '') +
          '</div>'
    if (mode === '会计分录') area.querySelectorAll('.line').forEach(refreshEffect)
    if (mode === '转账' && !prefill) form.elements.cr.selectedIndex = 1
    if (mode === '分期消费') {
      Object.assign(form.elements.parts, { min: '2', max: '120', step: '1', required: true })
      form.elements.repeat.value = ''
      form.elements.repeat.disabled = true
    } else if (form.elements.repeat) form.elements.repeat.disabled = false
    showTracking()
    if (form.elements.amount) {
      const { dr, cr, paid, amount } = form.elements
      if (!prefill && t.entryAccount && ['转账','信用卡还款'].includes(mode)) {
        const side=mode==='信用卡还款' && all.find(a=>a.id===t.entryAccount)?.type==='liability'?dr:cr
        if ([...side.options].some(o=>o.value===t.entryAccount)) side.value=t.entryAccount
        if(mode==='信用卡还款'){
          const bank=all.find(a=>a.id===dr.value)?.cardInfo?.bank
          if(bank && [...cr.options].some(o=>o.value===bank))cr.value=bank
        }
      }
      const row = area.querySelector('.pickChips')
      let schedule, manualPaid=!!prefill?.paid
      const category = mode === '支出' ? dr : mode === '收入' ? cr : null
      if (category) {
        const expense = mode==='支出', type = expense ? 'expense' : 'income'
        const payment = expense ? cr : dr
        const used = new Map()
        for (const tx of db.tx)
          for (const line of tx.lines) used.set(line.account, 1 + (used.get(line.account) || 0))
        const rank = (a,b) => (used.get(b.id)||0)-(used.get(a.id)||0)
        const payers = all.filter(a=>['银行','现金','资金账户','电子钱包','信用卡'].includes(a.kind) &&
          (expense ? ['asset','liability'].includes(a.type) : a.type==='asset') &&
          (!u.member || a.owner===u.member || a.shares?.[u.member])).sort(rank)
        if (!prefill && t.entryAccount && [...payment.options].some(o=>o.value===t.entryAccount))
          payment.value=t.entryAccount
        else if (!prefill && payers.length) payment.value = payers[0].id
        const accountCurrency = () => all.find(a=>a.id===payment.value)?.currency
        const entry = area.querySelector('.amountEntry')
        entry.classList.add('currencyEntry')
        entry.insertAdjacentHTML('beforeend','<label>实际币种<select name="original"><option value="CNY">¥ 人民币 · CNY</option><option value="USD">$ 美元 · USD</option></select></label>')
        const unit = form.elements.original
        unit.value = prefill?.currency || accountCurrency() || 'USD'
        if (u.desktop) {
          category.parentElement.hidden = true
          payment.parentElement.classList.add('payField')
          if(dateField)payment.parentElement.after(dateField)
          const icon=document.createElement('span')
          icon.className='payIcon'
          payment.before(icon)
          const paintBank=()=>{
            const a=all.find(a=>a.id===payment.value)
            icon.innerHTML=a?paymentBadge(a):''
          }
          payment.addEventListener('change',paintBank)
          paintBank()
          paid.parentElement.classList.add('wide')
        }
        row.insertAdjacentHTML('beforebegin','<div class="wide categoryTools">'+
          (u.desktop ? '<span>'+ '建议分类' +'　<strong class="chosenCategory" aria-live="polite"></strong></span>' : '<span>常用分类</span>') +
          '<button type="button" class="link browseCat" aria-expanded="false">全部分类</button></div>')
        row.insertAdjacentHTML('afterend','<div class="wide catBox" hidden><div class="catSearch"><input type="search" placeholder="搜索主类或子类" aria-label="搜索分类"><button type="button" class="addCat">＋ 新建分类</button></div>'+
          '<div class="catResults"></div><div class="newCategory" hidden><select aria-label="所属主类"></select><input aria-label="新分类名称" placeholder="新分类名称" maxlength="40"><button class="newCategoryApply" type="button">选用</button></div></div>')
        const box = area.querySelector('.catBox'), browse = area.querySelector('.browseCat')
        if (u.compact) area.querySelector('.categoryTools').before(entry)
        else if (u.desktop) box.after(entry)
        const search = box.querySelector('input[type=search]'), results = box.querySelector('.catResults')
        const creator = box.querySelector('.newCategory'), parent = creator.querySelector('select'), name = creator.querySelector('input')
        const path = a => categoryPath([...db.accounts,...draftCategories],a).map(x=>x.name).join(' / ')
        const defaults=expense?['饮食','交通','娱乐','购物','个人','医疗','家居','家庭','生活','学习','其他']:['薪资','奖金','投资','还款','彩票','利息']
        const meals=['早餐','午餐','晚餐','点心','饮料','酒类','水果']
        const cats = () => {
          const items=[...all,...draftCategories].filter(a=>a.currency===unit.value && a.type===type)
          if (!u.desktop) return items
          const ordered=[]
          function preset(name,parent='') {
            const match=a=>a.name===name && (!expense || (a.parent||'')===parent)
            let a=items.find(match)
            if (!a) {
              if (db.accounts.some(x=>x.type===type && x.currency===unit.value && match(x))) return
              a={id:id(),name,parent,kind:'其他',currency:unit.value,type,owner:u.member||''}
              draftCategories.push(a)
              items.push(a)
            }
            ordered.push(a)
            return a
          }
          for (const key of defaults) {
            const root=preset(key)
            if (expense && key==='饮食' && root) for (const meal of meals) preset(meal,root.id)
          }
          return [...ordered,...items.filter(a=>!ordered.includes(a))]
        }
        const details = [
          [/薪资|工资|薪水/, '#ba904d','M6 4h12l-3 5q12 12-3 12T9 9ZM9 9h6M10 13h4m-4 3h4m-2-3v5'],
          [/奖金|奖励|奖学金/, '#ba904d','M8 4h8v6a4 4 0 0 1-8 0ZM8 6H4q0 6 4 6m8-6h4q0 6-4 6m-4 2v6m-4 0h8'],
          [/彩票/, '#ba904d','M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4ZM15 7v2m0 2v2m0 2v2'],
          [/还款|报销|返现/, '#ba904d','M3 8h16l-4-4m6 12H5l4 4'],
          [/个人/, '#998f7b','M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0'],
          [/生活|家居/, '#588164','M3 11l9-8 9 8M5 9v12h14V9M10 21v-7h4v7'],
          [/点心|酒类|饮食/, '#c8873c','M4 4v6h6V4M7 4v16M18 4q-5 3-5 11h5m0-11v16'],
          [/外卖|配送/, '#c57729','M3 15h18M5 15a7 7 0 0 1 14 0M12 8V5M10 5h4M4 18h16'],
          [/水果|蔬菜|食材/, '#498a56','M12 8C1 2 2 21 9 21q3-2 6 0C22 21 23 2 12 8ZM12 8q0-5 5-5'],
          [/食堂|早餐|午餐|晚餐/, '#c57729','M3 11h18q-1 9-9 9t-9-9ZM7 8q2-2 0-4m5 4q2-2 0-4m5 4q2-2 0-4'],
          [/医|健康|药|保健/, '#b95569','M3 7h18v14H3ZM8 7V4h8v3M9 14h6m-3-3v6'],
          [/机票|旅行|旅游|航班/, '#3f78b0','M10 9V5a2 2 0 1 1 4 0v4l7 5v2l-7-2v4l2 2v1l-4-1-4 1v-1l2-2v-4l-7 2v-2Z'],
          [/财税|税费|缴费|账单/, '#6575a3','M5 3h14v18l-4-2-3 2-3-2-4 2ZM9 8h6M9 12h4'],
          [/人情|礼物|红包|礼金/, '#b95569','M3 8h18v4H3ZM5 12v9h14v-9M12 8v13M12 8C2 8 7-2 12 8c5-10 10 0 0 0Z'],
          [/投资|理财|分红|证券|基金/, '#208974','M4 4v16h16M7 15l5-5 3 3 6-7m-5 0h5v5'],
        ]
        function iconFor(a,root=a) {
          const detail=details.find(([re])=>re.test(a.name))
          if (!detail) return categoryIcon(categoryIcons.slice(0,-1).some(([re])=>re.test(a.name))?a.name:root.name)
          const [,tone,d]=detail
          return '<span class="symbol" style="--tone:'+tone+'"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="'+d+'"/></svg></span>'
        }
        function open(show) {
          box.hidden = !show
          if (u.desktop) row.hidden = show || !row.children.length
          browse.setAttribute('aria-expanded',String(show))
          browse.textContent = show ? '收起分类' : '全部分类'
          if (show) { search.value=''; creator.hidden=true; list(); search.focus() }
        }
        function pick(a) {
          const fromBox = !box.hidden
          category.value = a.id
          open(false)
          category.dispatchEvent(new Event('input',{bubbles:true}))
          category.dispatchEvent(new Event('change',{bubbles:true}))
          if (fromBox && u.desktop) (amount.value ? payment.disabled ? form.elements.installmentAccount : payment : amount).focus()
        }
        function list() {
          const groups = new Map(), term = search.value.trim().toLowerCase()
          for (const a of cats()) {
            if (!path(a).toLowerCase().includes(term)) continue
            const group = categoryPath([...db.accounts,...draftCategories],a)[0]
            if (!groups.has(group)) groups.set(group,[])
            groups.get(group).push(a)
          }
          results.replaceChildren()
          if (u.desktop && !expense && groups.size) {
            const pane=document.createElement('div')
            pane.className='catPane flatIncome'
            pane.setAttribute('aria-label','收入分类')
            results.append(pane)
            const items=cats()
            for (const a of items) {
              if (!path(a).toLowerCase().includes(term)) continue
              const button=document.createElement('button')
              button.type='button'
              button.className='categoryChoice'
              button.textContent=items.some(x=>x!==a && x.name===a.name)?path(a):a.name
              button.title=path(a)
              button.insertAdjacentHTML('afterbegin',iconFor(a))
              button.setAttribute('aria-pressed',String(a.id===category.value))
              button.onclick=()=>pick(a)
              pane.append(button)
            }
            return
          }
          if (u.desktop && groups.size) {
            const nav=document.createElement('div'), pane=document.createElement('div')
            nav.className='catNav'
            pane.className='catPane'
            nav.setAttribute('role','group')
            nav.setAttribute('aria-label','浏览主类')
            pane.setAttribute('role','group')
            results.append(nav,pane)
            const current=[...groups].find(([,items])=>items.some(a=>a.id===category.value))?.[0]
            function show(group) {
              pane.replaceChildren()
              pane.setAttribute('aria-label',group ? group.name+' 分类' : '搜索结果')
              for(const b of nav.children) b.setAttribute('aria-current',String(b.dataset.key===group?.id))
              for(const [root,items] of groups) {
                if(group && root!==group)continue
                if(!group) {
                  const label=document.createElement('strong')
                  label.textContent=root.name
                  pane.append(label)
                }
                for(const a of items) {
                  const b=document.createElement('button')
                  b.type='button'
                  b.className='categoryChoice'
                  b.textContent=a.id===root.id ? a.name : path(a).split(' / ').slice(1).join(' / ')
                  b.title=path(a)
                  b.insertAdjacentHTML('afterbegin',iconFor(a,root))
                  b.setAttribute('aria-pressed',String(a.id===category.value))
                  b.onclick=()=>pick(a)
                  pane.append(b)
                }
              }
              pane.scrollTop=0
            }
            nav.hidden=!!term
            for(const group of groups.keys()){
              const b=document.createElement('button')
              b.type='button'
              b.textContent=group.name
              b.insertAdjacentHTML('afterbegin',iconFor(group))
              if (group===current) b.className='hasChoice'
              b.dataset.key=group.id
              b.onclick=()=>show(group)
              nav.append(b)
            }
            show(term?null:current||groups.keys().next().value)
            if(!term) {
              const active=nav.querySelector('[aria-current=true]')
              nav.scrollTop=active.offsetTop-(nav.clientHeight-active.offsetHeight)/2
            }
            return
          }
          for (const [group,items] of groups) {
            const section = document.createElement('details')
            section.open = !!term || items.some(a=>a.id===category.value)
            section.innerHTML = '<summary>'+e(group.name)+' · '+items.length+'</summary>'
            for (const a of items) {
              const b = document.createElement('button')
              b.type='button'
              b.className='categoryChoice'
              b.textContent = a.id===group.id ? a.name : path(a).split(' / ').slice(1).join(' / ')
              b.setAttribute('aria-pressed',String(a.id===category.value))
              b.onclick=()=>pick(a)
              section.append(b)
            }
            results.append(section)
          }
          if (!groups.size) results.textContent='没有匹配的 '+unit.value+' 分类，可新建分类。'
        }
        if (u.desktop && !expense) search.placeholder='搜索收入分类'
        search.oninput=list
        browse.onclick=()=>open(box.hidden)
        box.onkeydown=event=>{
          if (event.isComposing) return
          if (u.desktop && event.key.startsWith('Arrow')) {
            const nav=results.querySelector('.catNav'), pane=results.querySelector('.catPane')
            const enter=()=>pane?.querySelector('[aria-pressed=true]') || pane?.querySelector('button')
            const b=event.target
            let focus
            if (b===search && event.key==='ArrowDown') focus=pane?.querySelector('button')
            if (b.parentElement===nav) {
              if (event.key==='ArrowRight') focus=enter()
              if (event.key==='ArrowDown') focus=b.nextElementSibling
              if (event.key==='ArrowUp') focus=b.previousElementSibling || search
              if (focus?.parentElement===nav) focus.click()
            }
            if (b.parentElement===pane) {
              const items=[...pane.querySelectorAll('button')], i=items.indexOf(b)
              const cols=getComputedStyle(pane).gridTemplateColumns.split(' ').length
              const shift={ArrowLeft:-1,ArrowRight:1,ArrowUp:-cols,ArrowDown:cols}[event.key]
              focus=items[i+shift] || (shift<0 ? !nav || nav.hidden || event.key==='ArrowUp' ? search : nav.querySelector('[aria-current=true]') : null)
            }
            if (focus) {event.preventDefault();focus.focus();return}
          }
          if (event.key==='Escape' && u.desktop) {
            event.preventDefault()
            open(false)
            browse.focus()
          }
          if (event.key!=='Enter' || !event.target.matches('input')) return
          event.preventDefault()
          if (event.target===name) box.querySelector('.newCategoryApply').click()
          if (event.target===search && results.querySelectorAll('.categoryChoice').length===1)
            results.querySelector('.categoryChoice').click()
        }
        box.querySelector('.addCat').onclick=()=>{
          creator.hidden=false
          parent.hidden=u.desktop && !expense
          parent.replaceChildren(new Option('新建主类',''))
          for (const a of cats().filter(a=>!a.parent)) parent.add(new Option(a.name,a.id))
          name.value=search.value.trim()
          name.focus()
        }
        box.querySelector('.newCategoryApply').onclick=()=>{
          const text = name.value.trim()
          if (!text) return name.focus()
          const existing = cats().find(a=>a.name===text && ((u.desktop && !expense) || (a.parent||'')===parent.value))
          if (existing) return pick(existing)
          const a={id:id(),name:text,parent:parent.value,kind:'其他',currency:unit.value,type,owner:u.member||''}
          draftCategories.push(a)
          category.add(new Option(path(a)+' · 新建',a.id))
          name.value=''
          pick(a)
        }
        category.required=!u.desktop
        let refreshBudget
        if (u.desktop && expense) {
          const picker=form.querySelector('.budgetPick')
          const date=form.elements.date
          refreshBudget=()=>{
            const options=specials.filter(x=>budgetFits(x,date.value,category.value))
            const invalid=chosenBudget && !options.some(x=>x.id===chosenBudget)
            picker.hidden=false
            const chip=(key,label,title='')=>'<button type="button" data-budget="'+e(key)+
              '" aria-pressed="'+(chosenBudget===key)+'" title="'+e(title)+'">'+e(label)+'</button>'
            picker.innerHTML='<input type="hidden" name="budgetId" value="'+e(chosenBudget)+'">'+
              '<div class="chips"><span>预算</span>'+chip('','日常')+
              options.map(x=>chip(x.id,x.name,x.start+' 至 '+x.end)).join('')+'</div>'+
              (invalid?'<small role="alert">原选专项「'+e(specials.find(x=>x.id===chosenBudget)?.name || '已移除')+
                '」与当前日期或分类不符，请重新选择。</small>':'')
          }
          date.oninput=refreshBudget
          picker.onclick=event=>{
            const button=event.target.closest('[data-budget]')
            if (!button) return
            chosenBudget=button.dataset.budget===chosenBudget?'':button.dataset.budget
            picker.querySelector('input').dispatchEvent(new Event('input',{bubbles:true}))
            refreshBudget()
            picker.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true})
          }
        }
        const highlight = () => {
          refreshBudget?.()
          if (u.desktop) area.querySelector('.chosenCategory').textContent = (!expense && category.value ? [...all,...draftCategories].find(a=>a.id===category.value).name : category.selectedOptions[0].textContent)
          for (const chip of row.children) {
            const active=chip.dataset.id===category.value
            chip.classList.toggle('active',active)
            chip.setAttribute('aria-pressed',String(active))
          }
          if (!box.hidden) list()
        }
        function refreshCategories(initial=false) {
          const previous = [...all,...draftCategories].find(a=>a.id===category.value)
          const items = cats(), ranked = items.slice().sort((a,b)=>rank(a,b) || Number(draftCategories.includes(a))-Number(draftCategories.includes(b)))
          const match = initial ? (prefill ? previous : ranked[0]) : previous && items.find(a=>path(a)===path(previous))
          category.replaceChildren(new Option('请选择 '+unit.value+' 分类',''))
          for (const a of items) category.add(new Option(path(a)+(draftCategories.includes(a)?' · 新建':''),a.id))
          category.value = match?.id || ''
          row.hidden = !items.length || (u.desktop && !box.hidden)
          row.replaceChildren()
          for (const a of ranked.slice(0,u.desktop?10:8)) {
            const chip=document.createElement('button')
            chip.type='button'
            chip.textContent=a.name
            chip.dataset.id=a.id
            chip.title=path(a)
            chip.insertAdjacentHTML('afterbegin',u.desktop?iconFor(a):categoryIcon(a.name))
            chip.onclick=()=>pick(a)
            row.append(chip)
          }
          highlight()
          open(!items.length || (u.desktop && !initial && !match))
        }
        let explicit = !!prefill && prefill.currency !== accountCurrency()
        unit.onchange=()=>{explicit=true;manualPaid=false;paid.value='';refreshCategories();syncCurrency()}
        payment.addEventListener('change',()=>{
          manualPaid=false
          paid.value=''
          if (!u.desktop && prefill && t.flow === 'noncash' && !form.elements.flow.dataset.manual)
            form.elements.flow.value = isCash(all.find(a=>a.id===payment.value)) ? 'operating' : 'noncash'
          if (!explicit && !amount.value && unit.value!==accountCurrency()) {
            unit.value=accountCurrency()
            refreshCategories()
          }
          syncCurrency()
        })
        category.addEventListener('change',highlight)
        refreshCategories(true)
        paid.min='0.01'
        paid.step='0.01'
        paid.parentNode.insertAdjacentHTML('afterend','<output class="wide moneyPreview" aria-live="polite"></output>')
        if (u.desktop && (!t.id || pending)) {
          const action = expense ? '付款' : '收款'
          area.querySelector('.everyday').insertAdjacentHTML('beforeend',
            f(action+'状态', 'deferred', pending ? 'later' : '', 'select',
              [['', '已' + action], ['later', '待' + action]]) +
            f('预计' + action + '日（可选）', 'expected', pending?.expected, 'date') +
            '<small class="wide dueHint">发生日计入' + mode + '，实际' + action +
            '后在流水中确认。预计日期留空时不计入预测。</small>')
          const {deferred, repeat} = form.elements
          deferred.onchange = syncCurrency
          if (repeat) repeat.onchange = () => { showTracking(); syncCurrency() }
        }
        if (u.desktop && expense && !pending && !t.original && !t.reverses && !hasPlan && !planStatus(t)) {
          const status = t.cardPosting ? t.cardPosting.date ? 'dated' : 'pending' : ''
          area.querySelector('.everyday').insertAdjacentHTML('beforeend',
            f('信用卡入账','posting',status,'select',
              [['','发生日已入账'],['pending','待入账'],['dated','指定入账日']]) +
            f('实际入账日','postingDate',t.cardPosting?.date || u.today,'date'))
          form.elements.posting.onchange=syncCurrency
        }
        if (direct) schedule = entrySchedule(expense,payment,entry,unit,syncCurrency)
        amount.oninput=()=>{manualPaid=false;syncCurrency()}
        paid.oninput=()=>{manualPaid=true;syncCurrency()}
        if(u.desktop){
          const refresh=form.elements.date.oninput
          form.elements.date.oninput=event=>{refresh?.call(form.elements.date,event);syncCurrency()}
        }
      }
      form.elements.fx.parentNode.hidden=false
      form.elements.fx.disabled=false
      function syncCurrency() {
        if (category) {
          const expense = mode==='支出'
          const original = form.elements.original.value
          if (schedule) schedule()
          const installment = form.elements.cadence?.value==='installment'
          const bank = all.find(a=>a.id===(installment?form.elements.installmentAccount:expense?cr:dr).value)
          const settlement = bank?.currency
          const cross = !!settlement && original!==settlement
          const {deferred, expected, repeat, posting, postingDate} = form.elements
          if (posting) {
            const enabled = bank?.kind==='信用卡' && bank.type==='liability' && !installment && !+repeat?.value
            posting.disabled = posting.parentNode.hidden = !enabled
            if (!enabled) posting.value = ''
            postingDate.disabled = postingDate.parentNode.hidden = posting.value!=='dated'
          }
          if (deferred) {
            const enabled = !!bank && isCash(bank) && !repeat?.value && !installment
            deferred.disabled = deferred.parentNode.hidden = !enabled
            if (!enabled) deferred.value = ''
            const later = !!deferred.value
            expected.disabled = expected.parentNode.hidden = !later
            area.querySelector('.dueHint').hidden = !later
            if (repeat) repeat.disabled = later
            if (direct) {
              for (const option of area.querySelectorAll('.entryCadence button')) option.disabled = later && option.dataset.value!=='single'
              form.querySelector('.alsoTemplate input').disabled = later
            }
            form.elements.flow.disabled = later || installment
          }
          if (u.desktop) form.elements.flow.parentNode.hidden=true
          amount.parentNode.firstChild.textContent=(expense?'消费金额':'收入金额')+(u.desktop?'':' · '+original)
          paid.parentNode.firstChild.textContent=(deferred?.value?'约定':'实际')+(expense?'扣款':'到账')+' · '+settlement
          paid.disabled=paid.parentNode.hidden=!cross
          paid.required=cross
          form.elements.fx.disabled=form.elements.fx.parentNode.hidden=true
          const preview = area.querySelector('.moneyPreview')
          preview.hidden=!cross
          if(u.desktop && cross){
            if(!manualPaid){
              paid.value=''
              if(amount.value>0 && amount.validity.valid && form.elements.date.value){
                try{
                  const value=convert(db,amount.value,original,settlement,form.elements.date.value)
                  if(value>0)paid.value=value.toFixed(2)
                }catch(error){
                  preview.textContent=error.message+'，或填写银行实际金额'
                  return
                }
              }
            }
            const ratio=original==='USD'?paid.value/amount.value:amount.value/paid.value
            preview.textContent=amount.value>0 && paid.value>0?
              (manualPaid?'按输入金额':'自动折算，可修改')+' · 1 USD ≈ '+Number(ratio.toFixed(8))+' CNY':
              '输入原币金额后自动折算，也可填写银行实际金额'
            return
          }
          preview.textContent = amount.value>0 && paid.value>0 ?
            (expense?'消费 ':'收入 ')+original+' '+amount.value+' · '+(expense?'扣款 ':'到账 ')+settlement+' '+paid.value :
            deferred?.value ? '请填写约定的两种金额，确认收付前可在原记录中修改。' : '请按账单填写两种金额，实际汇率仅用于本笔交易。'
          return
        }
        const a = all.find((x) => x.id === dr.value)?.currency,
          b = all.find((x) => x.id === cr.value)?.currency
        const cross = a && b && a !== b
        amount.parentNode.firstChild.textContent =
          (mode === '还本付息' ? '本金' : '金额') + (a ? ' · ' + a : '')
        paid.disabled = !cross
        paid.parentNode.hidden = !cross
        paid.parentNode.firstChild.textContent = labels[mode][1] + '金额 · ' + b
        paid.required = !!cross
      }
      if(direct && ['报销','还本付息'].includes(mode)) {
        const account=mode==='报销'?cr:dr
        const map=new Map(all.map(a=>[a.id,a]))
        const reversed=new Set(db.tx.map(t=>t.reverses).filter(Boolean))
        const refreshOrigins=()=>{
          const a=map.get(account.value)
          const day=form.elements.date.value||u.today
          const select=form.elements.originTx
          const previous=select.value
          select.replaceChildren(new Option('不指定原交易',''))
          const option=(t,n)=>select.add(new Option(t.date+' · '+t.memo+' · '+u.money(n/100,a.currency),t.id))
          if(a && ['应收款','应付款'].includes(a.kind)) {
            for(const r of trackingRows(db,a,()=>true,day).roots)
              if(r.tracked && r.left && !r.record.stopped) option(r.t,r.left)
          } else if(a) {
            const repaid=new Map()
            for(const x of db.tx) if(x.loanOf && !reversed.has(x.id)) {
              const l=principalLine(x,map)
              if(l) repaid.set(x.loanOf,(repaid.get(x.loanOf)||0)+cents(l.amount))
            }
            for(const t of db.tx) {
              const l=principalLine(t,map)
              if(l?.account!==a.id || t.date>day || reversed.has(t.id)) continue
              const left=-cents(l.amount)-(repaid.get(t.id)||0)
              if(left>0) option(t,left)
            }
          }
          if([...select.options].some(o=>o.value===previous)) select.value=previous
          select.parentElement.hidden=select.options.length===1
        }
        area.querySelector('.everyday').insertAdjacentHTML('beforeend',f('关联原交易 · 剩余本金或往来金额','originTx','','select',[]))
        account.addEventListener('change',refreshOrigins)
        form.elements.date.oninput=refreshOrigins
        refreshOrigins()
      }
      dr.onchange = cr.onchange = syncCurrency
      syncCurrency()
      if (nameRow) {
        area.querySelector('.amountEntry').after(nameRow)
        if(area.querySelector('.payField'))area.querySelector('.everyday').append(form.elements.time.parentElement)
      }
      amount.inputMode = 'decimal'
      amount.placeholder = '0.00'
      amount.min = '0.01'
      amount.step = '0.01'
      form.elements.amount.required = true
      form.elements.amount.focus()
    }
  }
  function refreshEffect(row) {
    const a = all.find((x) => x.id === row.querySelector('select').value)
    const [dr, cr] = row.querySelectorAll('input')
    row.querySelector('small').textContent = a && (+dr.value > 0) !== (+cr.value > 0)
      ? effect(a, +dr.value - +cr.value) : ''
  }
  area.addEventListener('input', (event) => {
    const row = event.target.closest('.line')
    if (row) refreshEffect(row)
  })
  const switches=form.querySelector('.entryModes')
  if (switches) {
    const kinds=form.querySelector('.entryKinds')
    const groups={
      支出:['支出','退款'], 收入:['收入'], 转账:['转账','信用卡还款'],
      应收款项:['垫付','报销'], '贷款与应付':['借入','还本付息','分期消费'], 系统:['会计分录']
    }
    const groupOf=value=>Object.keys(groups).find(key=>groups[key].includes(value))
    const current=()=>form.elements.mode.value
    const add=(container,label,callback)=>{
      const button=document.createElement('button')
      button.type='button'
      button.textContent=label
      button.onclick=callback
      container.append(button)
    }
    function choose(value) {
      if (current()!==value) {
        form.elements.mode.value=value
        form.elements.mode.dispatchEvent(new Event('input',{bubbles:true}))
        form.elements.mode.dispatchEvent(new Event('change',{bubbles:true}))
      }
      const group=groupOf(value)
      for (const button of switches.querySelectorAll('button'))
        button.setAttribute('aria-pressed',String(button.textContent===group))
      const options=groups[group].filter(k=>types.includes(k))
      kinds.hidden=options.length<2
      kinds.replaceChildren()
      for (const k of options) {
        add(kinds,k,()=>choose(k))
        kinds.lastChild.setAttribute('aria-pressed',String(k===value))
      }
    }
    for (const [group,options] of Object.entries(groups))
      add(switches,group,()=>choose(groupOf(current())===group?current():options[0]))
    choose(initial)
  }
  form.elements.mode.onchange = update
  form.elements.flow.onchange = () => { form.elements.flow.dataset.manual = '1' }
  update()
  if(direct && initialCadence==='installment') {
    form.querySelector('.entryCadence [data-value="installment"]').click()
    initialCadence=undefined
  }
  let isEdited
  if (inline) {
    const foot = form.querySelector('.foot')
    foot.insertAdjacentHTML('afterbegin','<div class="row txActions txEditActions">'+inline.actions+'</div>')
    // Secondary actions operate on the saved record. Keep any in-progress edits in this dialog.
    const snapshot = () => JSON.stringify([...new FormData(form)])
    const initialValues = snapshot()
    isEdited = () => initialValues !== snapshot() || form.querySelector('[data-file]')?.files.length ||
      form.querySelector('.newCategory input')?.value
    form.addEventListener('click', event => {
      if (!event.target.closest('.txEditActions button,.journalLinks button')) return
      const busy = foot.querySelector('[type=submit][data-busy]')
      if (!busy && !isEdited()) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (busy) return
      foot.querySelector('.txMore[open]')?.removeAttribute('open')
      const alert = form.querySelector('.error')
      alert.textContent = '请先保存或取消修改，再操作原交易。'
      alert.scrollIntoView({block:'nearest'})
    },true)
  }
  area.onclick = (e) => {
    if (e.target.id === 'split') area.querySelector('#lines').insertAdjacentHTML('beforeend', line())
    if (e.target.classList.contains('remove')) e.target.closest('.line').remove()
  }
}

export function templatesPanel(u) {
  const { db, button: b, field: f, modal, save, esc: e } = u
  function confirmPlan(t) {
    const info = !u.desktop ? '' : t.installmentOf
      ? '<p class="loanNote">本期只记录还款，冲减欠款，不再计入支出。</p>'
      : t.every ? '<p class="loanNote">仅确认本期收支，下期仍需单独确认。</p>' : ''
    modal('确认入账 · ' + t.memo, info + linesTable(u, t) + f('记账日期', 'date', t.next || u.today, 'date'), (v, form) => {
      const rec = { ...reusable(t), id: u.id(), date: v.date }
      if (u.desktop && t.next) {
        if (t.installmentOf) rec.source = 'money:payment:'+t.installmentOf
        else if (t.every) rec.source = 'money:recurring:'+t.id
      }
      checkDuplicate(db, rec, form)
      return save(d => {
        d.tx.push(rec)
        const { next, every, anchor } = t
        if (next && every)
          d.templates.find(x => x.id === t.id).next = month(
            anchor || next,
            (+next.slice(0, 4) - +(anchor || next).slice(0, 4)) * 12 +
              +next.slice(5, 7) - +(anchor || next).slice(5, 7) + every,
          )
        else if (next) d.templates = d.templates.filter(x => x.id !== t.id)
      })
    }, '确认入账')
  }
  function row(t) {
    const edit = u.desktop && !t.next
    const title = t.next ? '计划' : '模板'
    return '<div class="spread item"><span>' + e(t.memo) + '　' +
      e(t.next || '常用') +
      (u.desktop && t.next ? '<small class="loanTag">'+(t.installmentOf?'分期还款':t.every?'周期收支':'计划')+' · 待确认</small>' : '') +
      '</span><div class="row">' +
      b(edit ? '用此模板' : '确认入账', () => edit
        ? editor(u, { ...reusable(t), date: u.today }) : confirmPlan(t)) +
      (u.desktop && t.installmentOf ? b(t.excludeForecast?'计入预测':'排除预测',()=>save(d=>{
        d.templates.find(p=>p.id===t.id).excludeForecast=!t.excludeForecast
      }),'link'):'')+
      b('移除', () => modal('移除' + title + '？', e(t.memo),
        () => save(d => { d.templates = d.templates.filter(x => x.id !== t.id) }), '移除'), 'danger') +
      '</div></div>'
  }
  const visible = u.desktop && u.member ? db.templates.filter(t => t.lines.some(l =>
    db.accounts.some(a => a.id===l.account && (a.type==='asset' || a.type==='liability') &&
      (a.owner===u.member || a.shares?.[u.member])))) : db.templates
  const plans = visible.filter(t => t.next).sort((a, b) => a.next.localeCompare(b.next))
  const templates = visible.filter(t => !t.next)
  if (!u.desktop) return '<details class="templates"><summary>常用模板与周期计划</summary>' +
    '<p class="muted">在交易详情中保存模板。计划到期后，逐笔确认再入账。</p>' +
    [...templates, ...plans].map(row).join('') + '</details>'
  const group = (label, entries, open) =>
    '<details class="planGroup"' + (open ? ' open' : '') + '><summary>' +
    label + ' · ' + entries.length + '</summary>' + entries.map(row).join('') + '</details>'
  return '<section class="panel planTemplates"><h2>周期计划与模板</h2>' +
    '<p class="muted">分期还款按日期计入可用现金预测，已由其他计划覆盖的期次可排除。逾期未确认和普通周期模板不计入预测。实际还款需逐笔确认。</p>' +
    (plans.length ? group('待确认计划', plans, plans[0].next <= u.today) : '') +
    (templates.length ? group('常用模板', templates, !plans.length) : '') + '</section>'
}

let business = '', query = '',
  account = '',
  limit = 40
let sortColumn='date', direction=-1
export function resetLedgerSort(){
  sortColumn='date'
  direction=-1
}
const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'})
function ledgerAccounts(t,accounts){
  if(!t.lines) return t.account+' · '+t.type
  return [1,-1].map(sign=>t.lines.filter(l=>sign*l.amount>0)
    .map(l=>accounts.get(l.account).name).join(' + ')).join(' ← ')
}
function orderLedger(rows,u,accounts){
  const recent=(a,b)=>b.date.localeCompare(a.date)||clockOf(b).localeCompare(clockOf(a))
  if(!u.desktop) return rows.sort((a,b)=>b.date.localeCompare(a.date))
  if(sortColumn==='date') return rows.sort((a,b)=>-direction*recent(a,b))
  const convert=sortColumn==='amount' && currencyConverter(u.db)
  const keys=new Map()
  for(const t of rows){
    let value
    if(sortColumn==='memo') value=t.memo || (t.lines?'查看':t.sub||t.type)
    else if(sortColumn==='account') value=ledgerAccounts(t,accounts)
    else {
      const amounts=t.lines?.filter(l=>['expense','income'].includes(accounts.get(l.account).type))
      const main=t.lines ? (t.lines.length===2 && amounts.length===1?amounts[0]:t.lines[0]) : t
      const unit=t.lines?accounts.get(main.account).currency:t.currency
      try {value=Math.abs(convert(main.amount,unit,u.currency,t.date))}
      catch(error){
        if(!error.message.includes('当日或以前的 USD/CNY 汇率')) throw error
        value=null
      }
    }
    keys.set(t,value)
  }
  return rows.sort((a,b)=>{
    const x=keys.get(a),y=keys.get(b)
    if(x===null||y===null) return (x===null)-(y===null)||recent(a,b)
    return direction*(convert?x-y:collator.compare(x,y))||recent(a,b)
  })
}
let purchaseFilter=''
export function openAccountLedger(id,kind='',purchase='') {
  purchaseFilter=purchase
  business=kind
  account=id
  query=''
  tags=[]
  matchMode='any'
  limit=40
  resetLedgerSort()
}
export function ledgerScope(u) {
  const {db}=u
  const accountMap=new Map(db.accounts.map(a=>[a.id,a]))
  const chosen=accountMap.get(account)
  const index=u.desktop?(u.transactionIndex||transactionIndex(db,u.loanLabel)):null
  const category=u.desktop?business:''
  const selectedIds = chosen && new Set(db.accounts.filter(a =>
    categoryPath(db.accounts, a).includes(chosen)).map(a => a.id))
  if (chosen && u.desktop) for (const [pending,card] of cardPairs(db)) if(card===chosen.id) selectedIds.add(pending)
  if(chosen && u.desktop) for(const a of db.accounts) if(a.principalFor===chosen.id) selectedIds.add(a.id)
  const purchase=category==='分期' && purchaseFilter
  const ids=new Set(),events=new Set()
  if(purchase){
    const root=db.tx.find(t=>t.id===purchase)
    if(root)for(const row of [root,...index.links(root)]){
      ids.add(row.id)
      if(row.original?.event)events.add(row.original.event)
    }
    for(const row of db.tx)if(row.reverses && ids.has(row.reverses))ids.add(row.id)
  }
  const matchesPastAccount = t => {
    if(purchase && !events.has(t.event))return false
    if(category && !(category==='分期' && t.event && t.related && t.type==='支出') &&
      !(category==='贷款' && u.loanLabel?.(t)) && accountMap.get(t.accountId)?.kind!==category) return false
    if (!chosen) return true
    if (chosen.currency !== t.currency) return false
    if (!['expense', 'income'].includes(chosen.type)) return t.accountId?selectedIds.has(t.accountId):chosen.name === t.account
    return chosen.parent ? chosen.name === t.sub && accountMap.get(chosen.parent).name === t.category
      : chosen.name === t.category || (!t.category && chosen.name === t.sub)
  }
  const accept=t=>{
    if(!t.lines)return matchesPastAccount(t)
    if(purchase)return ids.has(t.id)
    return (!category || index.kinds.get(t.id)?.has(category) ||
      (category==='信用卡' && !!t.settlement)) && (!chosen || t.lines.some(l=>selectedIds.has(l.account)))
  }
  return {accept,matchesPastAccount,chosen,index,category,purchase}
}
export function books(u) {
  const { button: b, db, field: f, modal, save, esc: e } = u
  const accountMap = new Map(db.accounts.map((a) => [a.id, a]))
  const budgetNames = new Map(u.desktop ? db.budgets.filter(x=>x.period==='special').map(x=>[x.id,x.name]) : [])
  const chosen = accountMap.get(account)
  const path = a => categoryPath(db.accounts, a).map(x => x.name).join(' / ')
  const accountLabel = a => path(a) + ' · ' + a.currency
  const {accept,matchesPastAccount,index,category,purchase}=ledgerScope(u)
  const match = (t,accounts=accountMap) =>
    accept(t) &&
    (!u.member ||
      t.lines.some((l) => {
        const a = accounts.get(l.account)
        return a.owner === u.member || a.shares?.[u.member] > 0
      })) &&
    (!query ||
      [
        t.memo,
        t.date,
        index?.labels.get(t.id),
        budgetNames.get(t.budgetId),
        ...tagList(t),
        t.original?.amount,
        t.original?.account,
        t.counterpart?.account,
        t.counterpart?.memo,
        t.note,
        t.merchant,
        ...t.lines.map((l) => accountLabel(accounts.get(l.account)) + ' ' + l.amount),
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase()))
  const futureParts=category==='分期' && u.period==='all' && !u.chosenDay && u.to===u.today?
    db.tx.filter(t=>t.cardPartOf && t.date>u.today && match(t) && matchesTags(t)).sort((a,b)=>a.date.localeCompare(b.date)):[]
  const scoped = db.tx
    .filter(
      (t) => (u.desktop || !t.settlement) && !t.id.startsWith('opening-') && t.date >= u.from && t.date <= u.to && match(t),
    )
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date))

  const pastMatch = t =>
      (!u.member || u.member === 'me') &&
      matchesPastAccount(t) &&
      (!query || Object.values(t).join(' ').toLowerCase().includes(query.toLowerCase()))
  const prior=(u.past||[]).filter(t=>t.date>=u.from && t.date<=u.to && pastMatch(t))
  // Keep counts independent of tag selection and pagination.
  const counts = new Map()
  for (const t of [...scoped, ...prior])
    for (const key of tagList(t)) counts.set(key, (counts.get(key) || 0) + 1)
  const ranked = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a))
  const quick = [...new Set([...tags, ...ranked.slice(0, 4)])]
  function toggleTag(key) {
    tags = tags.includes(key) ? tags.filter((x) => x !== key) : [...tags, key]
    if (!tags.length) matchMode = 'any'
    limit = 40
    u.render()
  }
  const list = scoped.filter(matchesTags)
  const past = prior.filter(matchesTags)
  const records=orderLedger([...list,...past],u,accountMap)
  const columns=['','date','memo','account',...(records.some(t=>tagList(t).length)?['tags']:[]),'amount']
  const dateCell=t=>e(t.date)+(u.desktop && clockOf(t)?'<small>'+clockOf(t).slice(0,5)+'</small>':'')
  const heading=(label,key)=>{
    if(!u.desktop) return label
    const active=sortColumn===key
    return b(label,()=>{
      const picked=new Set(checked())
      direction=active?-direction:['date','amount'].includes(key)?-1:1
      sortColumn=key
      u.render()
      for(const box of document.querySelectorAll('.transactionRows .pick')) box.checked=picked.has(box.value)
      document.querySelector('.transactionRows [aria-sort] button')?.focus({preventScroll:true})
    },'ledgerSort'+(key==='amount'?' amountSort':''))
  }
  const visibleRows = records.slice(0, limit)
  const installments = new Map()
  if (u.desktop) for (const t of db.templates) if (t.installmentOf)
    installments.set(t.installmentOf,(installments.get(t.installmentOf)||0)+1)
  const settled = new Set(db.tx.filter(t => t.paidFor).map(t => t.paidFor))
  const showTags = u.desktop?columns.includes('tags'):visibleRows.some(t=>tagList(t).length)
  const openPast = t => historicalDetail(u, t)
  const checked = () => [...document.querySelectorAll('.pick:checked')].map((x) => x.value)
  function batch() {
    const keys = checked()
    if (!keys.length) throw Error('请先勾选普通交易')
    modal(
      '批量编辑 ' + keys.length + ' 笔交易',
      '<div class="fields">' +
        f('统一项目', 'project') +
        f('统一标签', 'tags') +
        f('统一商家', 'merchant') +
        f('统一日期', 'date', '', 'date') +
        '</div><small>空白项保持原值</small>',
      (v) =>
        save((d) => {
          for (let x of d.tx) if (keys.includes(x.id)) for (let k in v) if (v[k]) x[k] = v[k]
        }),
    )
  }
  const plans =
    !u.member || u.member === 'me'
      ? db.settings
          .filter((x) => x.id.startsWith('scheduled-'))
          .flatMap((x) => x.items)
          .filter(
            (t) =>
              t.date >= u.from &&
              t.date <= u.to &&
              matchesTags(t) && (!category || matchesPastAccount(t)) &&
              (!chosen || chosen.id === t.accountId || (chosen.type === 'expense' && matchesPastAccount(t))) &&
              (!query || Object.values(t).join(' ').toLowerCase().includes(query.toLowerCase())),
          )
      : []
  const postings =
    !u.member || u.member === 'me'
      ? (db.settings.find((g) => g.id === 'card-posting')?.items || []).filter(
          (x) => x.date >= u.from && x.date <= u.to && !query && accept(x) && !tags.length,
        )
      : []
  function settle(tx) {
    modal(
      '信用卡入账',
      '<p>' + e(tx.date) + ' · 将待入账金额转到信用卡余额，原消费已计入支出。</p>' + linesTable(u, tx),
      () => {
        if (tx.date > u.today) throw Error('尚未到入账日期')
        save((d) => {
          d.tx.push(tx)
          const group = d.settings.find((g) => g.id === 'card-posting')
          group.items = group.items.filter((x) => x.id !== tx.id)
        })
      },
      '确认入账',
    )
  }
  function nextPlan(t) {
    const acc = db.accounts.find((a) => a.id === t.accountId)
    const category = db.accounts.find(
      (a) => a.name === (t.sub || t.category) && a.currency === t.currency && a.type === 'expense',
    )
    let debit=category
    if(t.type==='偿还') {
      const origins=new Set(db.tx.filter(x=>t.event && x.original?.event===t.event && x.original.type==='应付增加')
        .flatMap(x=>x.lines.filter(l=>cents(l.amount)<0).map(l=>l.account)))
      const candidates=db.accounts.filter(a=>a.kind==='应付款' && a.currency===t.currency && !a.clearingFor &&
        (origins.size?origins.has(a.id):!t.event))
      if(candidates.length!==1) return openPast(t)
      debit=candidates[0]
    }
    if (!debit || !acc || acc.currency !== t.currency || t.amount >= 0) return openPast(t)
    const amount = Math.abs(t.amount).toFixed(2)
    const tx = {
      date: t.date,
      memo: t.memo || t.sub || t.category,
      merchant: t.merchant,
      project: t.project,
      tags: t.tags,
      note: t.note,
      flow: t.type === '偿还' ? 'financing' : 'operating',
      source: t.id,
      original: t,
      lines: [
        { account: debit.id, amount },
        { account: t.accountId, amount: '-' + amount },
      ],
    }
    modal(
      '确认计划 · ' + tx.memo,
      '<p>' + e(t.date) + '</p>' + linesTable(u, tx),
      () =>
        save((d) => {
          if (t.date > u.today) throw Error('尚未到入账日期')
          d.tx.push({ ...tx, id: 'm' + t.id })
          const group = d.settings.find(
            (x) => x.id.startsWith('scheduled-') && x.items.some((y) => y.id === t.id),
          )
          group.items = group.items.filter((y) => y.id !== t.id)
        }),
      '确认入账',
    )
  }
  function search() {
    modal(
      '搜索与筛选',
      '<div class="fields txSearch">' +
        f('关键词', 'query', query) +
        f('账户或分类', 'account', account, 'select', [
          ['', '全部'],
          ...db.accounts.map((a) => [a.id, accountLabel(a)]),
        ]) +
        tagInput(u, tags, [...new Set([...tags, ...ranked, ...tagChoices(u)])]) +
        f('匹配方式', 'how', matchMode, 'select', [
          ['any', '任一标签'],
          ['all', '同时符合'],
        ]) +
        '</div>',
      (v) => {
        tags = tagList(v)
        matchMode = v.how
        query = v.query.trim()
        if(account!==v.account)purchaseFilter=''
        account = v.account
        limit = 40
        u.render()
      },
      '筛选',
      true,
    )
    enableTags()
  }
  const shortcuts = quick.length
    ? '<div class="tagShortcuts" role="group" aria-label="按标签筛选">' +
      '<span>标签</span>' +
      quick.map((key) => b(key + ' · ' + (counts.get(key) || 0), () => toggleTag(key), 'txTag', tags.includes(key))).join('') +
      (ranked.length > 4 ? b('更多标签', search, 'tagMore') : '') +
      (tags.length > 1 ? b(matchMode === 'any' ? '匹配任一' : '同时符合', () => {
        matchMode = matchMode === 'any' ? 'all' : 'any'
        limit = 40
        u.render()
      }, 'tagMode') : '') +
      (tags.length ? b('清空标签', () => {
        tags = []
        matchMode = 'any'
        limit = 40
        u.render()
      }, 'tagMore') : '') + '</div>'
    : ''
  return (
    (u.ledgerChart?.(u,(t,accounts)=>match(t,accounts)&&matchesTags(t),t=>pastMatch(t)&&matchesTags(t)) || '') +
    '<section class="panel ledgerList"><div class="spread"><h2>' +
    (u.desktop && u.chosenDay===u.today?'今天 · ':'') + (u.chosenDay ? u.chosenDay.slice(5).replace('-', ' 月 ') + ' 日' : '明细') +
    ' · ' +
    records.length +
    '</h2><div class="row">' +
    (u.desktop && u.accountPicker?u.accountPicker('按业务筛选',category,[['','全部业务'],...businesses.map(x=>[x,x])],
      value=>{purchaseFilter='';business=value;limit=40;u.render()}):'')+
    (u.desktop && u.accountPicker?u.accountPicker('按账户筛选',account,[['','全部账户'],
      ...db.accounts.filter(a=>['asset','liability'].includes(a.type)||a===chosen).map(a=>[a.id,accountLabel(a)+(a.archived?' · 已归档':'')])],
      id=>{purchaseFilter='';account=id;limit=40;u.render()}):'')+
    (u.desktop?'':b('一句话记账', u.quickEntry, 'link quickEntry')) +
    (u.desktop?b('批量编辑', batch, 'batchSelected'):'') +
    (u.desktop && (!u.member||u.member==='me') && db.settings.some(g=>g.id.startsWith('scheduled-')&&g.items.some(t=>t.type==='支出'&&t.related&&t.event&&t.amount<0))
      ? b('分期核对',()=>{
        const rows=reviewShopping(db,u.today)
        const ready=rows.filter(x=>!x.reason)
        modal('购物分期核对', '<p>通过核对的分期按购买日记全额支出。每期从未还本金转入信用卡，不扣现金。历史收支和净资产会重算。</p>'+
          rows.map(({f,card,past,future,reason,n})=>'<p><b>'+e(f.memo)+' · '+e(card?.name||f.account)+'</b><br>'+
            (reason?'暂缓 · '+e(reason):e(f.charge)+' · 总额 '+e(u.money(n/100,f.currency))+' · 已记 '+past.length+' 期<br>'+
              future.map(t=>e(t.date)+'　'+e(u.money(-t.amount,t.currency))).join('<br>'))+'</p>').join(''),
            ready.length?()=>save(d=>migrateShopping(d,u.today,u.id)):null,'迁移已核对的 '+ready.length+' 组')
      },'link'):'') +
    b('搜索', search) +
    (query || account || category
      ? b('清除筛选', () => {
          tags = []
          matchMode = 'any'
          limit = 40
          purchaseFilter = business = query = account = ''
          u.render()
        })
      : '') +
    '<details class="more"><summary>更多</summary><div>' +
    (u.desktop ? b('一句话记账', u.quickEntry) :
      b('预算目标', () => u.go('budget')) + b('模板与计划', () => {
      document.querySelector('.templates').open = true
      document.querySelector('.templates').scrollIntoView()
    })) +
    b(past.length ? '导出分录 CSV' : '导出 CSV', () =>
      u.csv('journal.csv', [
        ['日期', '摘要', '科目', '借正贷负', '币种', '项目', '商家', '标签', '备注', '分录编号'],
        ...list.flatMap((t) =>
          t.lines.map((l) => {
            const a = db.accounts.find((a) => a.id === l.account)
            return [t.date, t.memo, a.name, l.amount, a.currency, t.project, t.merchant, t.tags, t.note, t.id]
          }),
        ),
      ]),
    ) +
    (past.length
      ? b('导出历史明细', () =>
          u.csv('history.csv', [
            ['日期', '账户', '币种', '金额', '类别', '摘要', '商家', '备注'],
            ...past.map((t) => [t.date, t.account, t.currency, t.amount, t.type, t.memo, t.merchant, t.note]),
          ]),
        )
      : '') +
    '</div></details></div></div>' +
    (u.desktop && (purchase || u.backToParts)?'<div class="tagShortcuts">'+
      (u.backToParts?b('‹ 返回分期购物',u.backToParts,'link'):'')+
      (purchase?b('分期 · '+(db.tx.find(t=>t.id===purchase)?.memo||'分期消费')+' ×',()=>{purchaseFilter='';limit=40;u.render()},'txTag',true):'')+'</div>':'')+
    (futureParts.length?'<details class="futureParts"><summary>预计转入卡账 · '+futureParts.length+' 期</summary>'+
      futureParts.map(t=>{
        const line=t.lines.find(l=>accountMap.get(l.account)?.principalFor)
        const amount=line?u.money(+line.amount,accountMap.get(line.account).currency):''
        return b(t.date+'　'+t.memo+' · 第 '+t.part+'/'+t.parts+' 期　'+amount,()=>u.detail(t.id),'link')
      }).join('')+'</details>':'')+
    (u.desktop && ((chosen && !u.accountPicker) || query) ? '<div class="tagShortcuts">' +
      (chosen && !u.accountPicker ? b(accountLabel(chosen) + ' ×', () => {account=''; limit=40; u.render()}, 'txTag', true) : '') +
      (query ? b('搜索「' + query + '」 ×', () => {query=''; limit=40; u.render()}, 'txTag', true) : '') +
      '</div>' : '') +
    shortcuts +
    postings
      .map(
        (t) =>
          '<div class="planned">' +
          b(t.memo, () => settle(t), 'link') +
          '<small>' +
          e(t.date) +
          ' · 待确认</small></div>',
      )
      .join('') +
    plans
      .map(
        (t) =>
          '<div class="planned">' +
          b(t.memo || t.sub || t.category, () => nextPlan(t), 'link') +
          '<small>' +
          e(t.date) +
          ' · 待确认　' +
          e(t.currency + ' ' + Math.abs(t.amount)) +
          '</small></div>',
      )
      .join('') +
    mobileRows({ ...u, toggleTag, hasPlans: plans.length + postings.length }, visibleRows, openPast) +
    '<div class="desktopTable transactionRows">' +
    (!records.length && plans.length + postings.length
      ? ''
      : u.table(
          ['', heading('日期','date'), heading('摘要','memo'), heading('账户与分类','account'), ...(showTags ? ['标签'] : []), heading('金额','amount')],
          visibleRows.map((t) => {
            if (!t.lines)
              return [
                '',
                dateCell(t),
                b(t.memo || t.sub || t.type, () => openPast(t), 'link'),
                e(t.account + ' · ' + t.type),
                ...(showTags ? [tagBadges(u, t, toggleTag)] : []),
                '<span class="' +
                  flowColor(flowAmount(t, [])) +
                  '">' +
                  e(t.currency + ' ' + t.amount) +
                  '</span>',
              ]

            const lines = t.lines.map(l => ({ ...l, a: accountMap.get(l.account) }))
            const spending = lines.filter(l => ['income', 'expense'].includes(l.a.type))
            const flow = flowAmount(t, spending)
            const tone = flowColor(flow)
            const ordinary = lines.length === 2 && spending.length === 1
            const repayment=u.desktop && t.flow==='financing' && lines.length===3 && spending.length===1 &&
              spending[0].a.type==='expense' && lines.some(l=>l.a.type==='liability' && +l.amount>0) &&
              lines.find(l=>l.a.type==='asset' && +l.amount<0)
            const main = repayment || (ordinary ? spending[0] : lines[0])
            const other = lines.find(l => l.a.currency !== main.a.currency)
            const amount = l => u.money(Math.abs(l.amount), l.a.currency)
            const settledAlready = settled.has(t.id)
            const waiting = t.pending && !settledAlready
            const status = u.desktop && (t.cardPosting
              ? t.cardPosting.date ? e(t.cardPosting.date)+' 已入账' : '信用卡待入账'
              : planStatus(t,installments.get(t.id),u.today))
            const settlement = other && (ordinary ? (waiting ? '约定 ' : +other.amount > 0 ? '到账 ' : '扣款 ') : '')
            return [
              locked(t)
                ? ''
                : '<input class="pick" type="checkbox" aria-label="选择 ' +
                  e(t.memo || t.date) +
                  '" value="' +
                  e(t.id) +
                  '">',
              dateCell(t),
              '<div class="txSubject">'+categoryIcon(spending[0]?.a.name || (t.flow==='transfer'?'转账':t.original?.type || t.memo)) +
              '<div>'+ b(t.memo || '查看', () => detail(u, t.id), 'link') +
                (u.desktop && t.pending ? '<small class="loanTag">' +
                  (settledAlready ? '已结清' : (dueAmount(t)>0 ? '待收款' : '待付款') +
                    (t.pending.expected ? ' · '+e(t.pending.expected) : ' · 日期待定')) + '</small>' :
                  status ? '<small class="loanTag">'+status+'</small>' :
                  index?.labels.has(t.id) ? '<small class="loanTag">'+e(index.labels.get(t.id))+'</small>' :
                  t.merchant && t.merchant!==t.memo ? '<small>'+e(t.merchant)+'</small>' : '') +
                (budgetNames.has(t.budgetId) ? '<small>专项 · '+e(budgetNames.get(t.budgetId))+'</small>' : '') + '</div></div>',
              e(ledgerAccounts(t,accountMap)),
              ...(showTags ? [tagBadges(u, t, toggleTag)] : []),
              '<span class="txAmount ' + tone + '">' +
                (ordinary ? (flow > 0 ? '+' : '−') : '') + amount(main) +
                (other && lines.length === 2 ? '<small>' + (u.desktop && ordinary ? (waiting?'约定 ':'')+(flow>0?'+':'−') : settlement) + amount(other) + '</small>' : '') + '</span>',
            ]
          }),
          u.desktop?{index:columns.indexOf(sortColumn),order:direction===1?'ascending':'descending'}:undefined,
        )) +
    '</div>' +
    (records.length > limit
      ? b('显示更多', () => {
          limit += 40
          u.render()
        })
      : '') +
    '</section>' + (u.desktop ? '' : templatesPanel(u))
  )
}

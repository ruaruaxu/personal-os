// A joke ledger. Nobody has this much money, least of all a graduate student.
import { blank } from './model.js'
import { recordTrade } from './investments.js'
import { demoWealth } from './wealth.js'
import { report } from './ledger.js'
const FORTUNE = 88888888.88
export function chartOfAccounts() {
  const db = blank()
  db.members = [{ id: 'me', name: '我' }]
  const account = (id, name, type, kind, currency = 'USD', x = {}) => ({ id, name, type, kind, currency, owner: 'me', ...x })
  db.accounts = [
    account('bank', '红杉银行 · 零花钱', 'asset', '银行', 'USD', { debitFace: 'fog' }),
    account('save', '红杉银行 · 压箱底', 'asset', '银行', 'USD', { debitFace: 'redwood' }),
    account('cash', '枕头底下', 'asset', '现金', 'USD', { logo: '枕头底下' }),
    account('broker', '海湾证券 · 子弹', 'asset', '证券'),
    account('cmb', '竹里银行 · 火锅基金', 'asset', '银行', 'CNY', { debitFace: 'poppy' }),
    account('alipay', '辣椒钱包', 'asset', '电子钱包', 'CNY'),
    account('card', '红杉银行 · 随便刷', 'liability', '信用卡', 'USD', { statementDay: 12, repayDay: 7, cardInfo: { face: 'tide', bank: 'bank', limit: 100000000 } }),
    account('ski', '雪线信用 · 雪场专用', 'liability', '信用卡', 'USD', { statementDay: 12, repayDay: 7, cardInfo: { face: 'snow', bank: 'bank', limit: 50000000 } }),
    account('night', '竹里银行 · 夜宵卡', 'liability', '信用卡', 'CNY', { statementDay: 12, repayDay: 7, cardInfo: { face: 'bamboo', bank: 'cmb', limit: 8888800 } }),
    account('due', '室友欠我的火锅', 'asset', '应收款'),
    account('owe', '网球队友垫的场地费', 'liability', '应付款'), account('oweCny', '室友垫的串串', 'liability', '应付款', 'CNY'),
    account('opening', '期初净资产', 'equity', '期初'), account('openingCny', '期初净资产 · 人民币', 'equity', '期初', 'CNY'),
    account('salary', '助研工资', 'income', '工资'), account('award', '比赛奖金', 'income', '奖学金'), account('interest', '利息收入', 'income', '利息'),
    account('food', '餐饮', 'expense', '餐饮'), account('home', '住房', 'expense', '住房'), account('travel', '交通出行', 'expense', '交通'),
    account('sport', '网球和滑雪', 'expense', '运动'), account('shop', '唱片和琴谱', 'expense', '购物'), account('misc', '请客', 'expense', '其他'),
    account('gift', '家人与礼物', 'expense', '礼物', 'CNY'), account('foodCny', '国内火锅', 'expense', '餐饮', 'CNY'),
  ]
  return db
}
export function demo(today) {
  const db = chartOfAccounts()
  const two = n => String(n).padStart(2, '0')
  const month = n => { const d = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 + n, 1)); return d.getUTCFullYear() + '-' + two(d.getUTCMonth() + 1) }
  const on = (n, day) => month(n) + '-' + two(day)
  const post = (date, memo, dr, cr, v, flow = 'operating', { pay, ...x } = {}) => {
    if (date > today) return
    db.tx.push({ id: 'd' + db.tx.length, date, memo, project: '', flow, ...x, lines: [{ account: dr, amount: (+v).toFixed(2) }, { account: cr, amount: (-(pay ?? v)).toFixed(2) }] })
  }
  const first = -17, start = on(first, 1), charges = { card: [], ski: [], night: [] }
  const charge = (date, memo, to, v, card = 'card') => { if (date <= today) { charges[card].push([date, v]); post(date, memo, to, card, v) } }
  post(start, '期初零花钱', 'bank', 'opening', 1200000, 'opening')
  post(start, '期初枕头底下', 'cash', 'opening', 8888, 'opening')
  post(start, '期初子弹', 'broker', 'opening', 36000000, 'opening')
  post(start, '期初火锅基金', 'cmb', 'openingCny', 6660000, 'opening')
  post(start, '期初辣椒钱包', 'alipay', 'openingCny', 88888, 'opening')
  for (let n = first; n <= 0; n++) {
    const i = n - first, wave = [0, 90, -60, 140, 30, -110, 70][i % 7], m = +month(n).slice(5)
    post(on(n, 1), '山顶小屋物业费', 'home', 'bank', 8600)
    charge(on(n, 2), '全组火锅，加份毛肚', 'misc', 1888 + wave)
    charge(on(n, 5), 'Blue Bottle Coffee', 'food', 6.75)
    charge(on(n, 8), '坐地铁', 'travel', 40)
    charge(on(n, 9), '草地场包一下午', 'sport', 2600 + wave)
    charge(on(n, 11), 'Berkeley Bowl', 'food', 486 + wave)
    charge(on(n, 14), '包场重看《一一》', 'misc', 4800)
    charge(on(n, 18), '旧书店整面墙', 'shop', 3200 + (i % 5) * 260)
    post(on(n, 20), '钢琴课', 'shop', 'bank', 480)
    charge(on(n, 22), '黑胶唱片', 'shop', 668 + wave)
    post(on(n, 25), '助研工资', 'bank', 'salary', 3390 + Math.floor(i / 12) * 110)
    post(on(n, 28), '利息', 'save', 'interest', 96000 + i * 1700)
    if (m === 12 || m <= 3) charge(on(n, 16), '雪场缆车整条买下一天', 'sport', 26000, 'ski')
    charge(on(n, 10), '雪板打蜡和热巧克力', 'sport', 128 + i * 3, 'ski')
    charge(on(n, 13), '凌晨一点的串串', 'foodCny', 268 + (i % 5) * 36, 'night')
    if (m === 7) charge(on(n, 6), '温网中央球场的好位子', 'sport', 18800)
    if (m === 9) post(on(n, 10), '业余网球赛冠军', 'bank', 'award', 200)
    if (i % 3 === 1) post(on(n, 12), '给火锅基金续杯', 'cmb', 'bank', 710000, 'transfer', { pay: 100000, fx: '7.1' })
    if (i % 2) post(on(n, 15), '给爸妈买水果', 'gift', 'alipay', 388 + (i % 4) * 20)
    if (i % 4 === 2) post(on(n, 6), '成都连吃三天', 'foodCny', 'cmb', 6888)
    // The bill closed on the 12th of last month is paid in full on the 5th.
    for (const [card, from] of [['card', 'bank'], ['ski', 'bank'], ['night', 'cmb']]) {
      const owed = charges[card].filter(([d]) => d > on(n - 2, 12) && d <= on(n - 1, 12)).reduce((s, [, v]) => s + v, 0)
      if (owed) post(on(n, 5), '还信用卡', card, from, owed, 'transfer')
    }
  }
  charge(today, '早餐可颂', 'food', 5.5)
  const ago = days => new Date(Date.parse(today) - days * 864e5).toISOString().slice(0, 10)
  // Money between friends is tracked by name.
  const between = (days, person, memo, dr, cr, v, flow) => {
    const origin = 'd' + db.tx.length, kept = dr === 'due' ? dr : cr
    post(ago(days), memo, dr, cr, v, flow)
    db.settings.push({ id: 'tracking:' + origin, origin, account: kept, currency: db.accounts.find(a => a.id === kept).currency, person, stopped: false, payments: [] })
  }
  between(9, '网球队友', '草地场的场地费', 'sport', 'owe', 260)
  between(4, '室友', '夜里那顿串串', 'foodCny', 'oweCny', 188)
  between(6, '室友', '上周那顿火锅', 'due', 'bank', 88.8, 'transfer')
  db.rates = Array.from({ length: 19 }, (_, i) => ({ id: 'fx' + i, date: on(first - 1 + i, 1), rate: String([7.12, 7.1, 7.09, 7.11, 7.08, 7.06][i % 6]) }))

  // Invented securities with invented prices. Every one of them only seems to go up.
  let n = 0
  const id = () => 'inv-demo-' + ++n
  const trade = (date, kind, symbol, type, x) => date <= today && recordTrade(db, { id: id(), symbol, type, account: 'broker', date, kind, ...x }, id)
  const closes = Array.from({ length: 13 }, (_, i) => { const d = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 13 + i, 0)); return d.toISOString().slice(0, 10) })
  const last = Date.parse(closes[12]), span = Math.round((Date.parse(today) - last) / 864e5)
  for (const [symbol, type, qty, prices] of [
    ['火锅ETF', 'ETF', 200000, [50, 54, 61, 60, 72, 85, 93, 108, 121, 134, 158, 171, 189, 210]],
    ['大桥科技', '股票', 100000, [80, 86, 84, 97, 112, 121, 119, 140, 158, 176, 189, 204, 221, 238]],
    ['雪道地产', '基金', 60000, [100, 103, 109, 118, 116, 124, 131, 137, 146, 151, 160, 166, 173, 181]],
    ['大盘', '指数', 0, [100, 101, 103, 100, 97, 102, 106, 104, 108, 109, 107, 110, 111, 113]],
  ]) {
    const quote = (date, price) => db.quotes.push({ id: 'q' + db.quotes.length, symbol, currency: 'USD', date, price: price.toFixed(2), benchmark: !qty })
    if (qty) trade(closes[0], 'buy', symbol, type, { qty: String(qty), price: String(prices[0]), fee: '1.00' })
    closes.forEach((date, i) => quote(date, prices[i]))
    for (let k = 1; k < 5; k++) if (span > 6) quote(new Date(last + Math.floor(k * span / 5) * 864e5).toISOString().slice(0, 10), prices[12] + (prices[13] - prices[12]) * [0, .3, .22, .64, .8][k])
    if (span) quote(today, prices[13])
  }
  closes.forEach((date, i) => { if (i && i % 3 === 0) trade(date, 'dividend', '火锅ETF', 'ETF', { amount: String(420000 + i * 45000) }) })

  const plan = (key, name, day, amount) => ({ id: 'cash-plan-' + key, name, date: on(on(0, day) > today ? 0 : 1, day), repeat: 'month', amount, currency: 'USD', owner: 'me', skip: [] })
  db.settings.push(plan('home', '山顶小屋物业费', 1, -860000), plan('pay', '助研工资', 25, 350000), plan('rent', '利息', 28, 12600000))
  const limit = (key, name, amount, category) => ({ id: key, name, period: 'daily', cycle: 'month', start, amount, currency: 'USD', owner: 'me', category })
  db.budgets.push(limit('b-food', '餐饮', 88800, 'food'), limit('b-play', '网球和滑雪', 3500000, 'sport'), limit('b-shop', '唱片和琴谱', 600000, 'shop'))
  demoWealth(db, today)
  db.policies[0].name = '手指意外险（弹琴用）'
  // Belongings count towards net worth at what they are worth now.
  const own = x => {
    const [before, now] = [x.cost, x.quotes[0].amount].map(n => n / 100), held = Math.round((Date.parse(today) - Date.parse(x.date)) / 864e5)
    x.include = true; x.account = x.id + '-property'
    const side = (id, name, type, kind) => ({ id, name: x.name + ' · ' + name, type, kind, currency: 'USD', owner: 'me', wealth: true })
    db.accounts.push(side(x.account, '实物', 'asset', '固定资产'), side(x.id + '-gain', '估值变动', 'equity', '期初'))
    post(x.date, x.name, x.account, 'opening', before, 'opening')
    // Its value drifts there a quarter at a time instead of jumping today.
    const steps = Math.max(1, Math.floor(held / 91)), at = k => Math.round((before + (now - before) * k / steps) * 100) / 100
    x.quotes = Array.from({ length: steps + 1 }, (_, k) => ({ id: x.id + '-value' + k, date: ago(held - Math.round(k * (held - 35) / steps)), amount: Math.round(at(k) * 100), memo: k < steps ? k ? '季度估值' : '买入价' : x.quotes[0].memo }))
    if (now !== before) x.quotes.forEach((q, k) => k && post(q.date, x.name + ' · 估值', ...(now > before ? [x.account, x.id + '-gain'] : [x.id + '-gain', x.account]), Math.abs(at(k) - at(k - 1)), 'noncash'))
    return x
  }
  own(db.assets[0])
  const thing = (key, name, kind, months, cost, value, uses, memo) => own({ ...structuredClone(db.assets[0]), id: key, name, kind, date: on(-months, 3), warranty: '', cost: cost * 100, uses, quotes: [{ id: key + '-value', date: ago(1), amount: value * 100, memo }], maintenance: [] })
  db.assets.push(thing('house', '山顶小屋', '住宅', 16, 9800000, 12800000, 480, '推开窗就是海湾'), thing('car', '薄荷绿敞篷车', '汽车', 7, 188000, 168000, 64, '只在晴天开'), thing('cabin', '太浩湖雪屋', '滑雪', 9, 2400000, 3100000, 21, '出门就是雪道'), thing('court', '后院草地球场', '网球', 11, 660000, 720000, 96, '草长得不错'), thing('piano', '九尺三角钢琴', '练琴', 14, 188000, 188000, 402, '越弹越值钱'))
  // The house comes first and the bike last.
  db.accounts.push(...db.accounts.splice(db.accounts.findIndex(a => a.id === 'demo-bike-property'), 1))
  post(start, '期初退休储蓄', 'demo-retire', 'opening', 8000000, 'opening')
  // Stored value sits in the ledger. Visit cards only count visits and never touch the balance.
  const near = days => new Date(Date.parse(today) + days * 864e5).toISOString().slice(0, 10)
  const pass = (kind, art, source, x) => ({ kind, count: kind === '次卡', art, scope: '指定商户', source, face: '', term: '长期有效', until: '', start, ...x })
  const stored = (key, name, currency, value, spends, p) => {
    db.accounts.push({ id: key, name, owner: 'me', type: 'asset', currency, kind: '储值卡', pass: p })
    post(start, name + ' · 起始余额', key, currency === 'CNY' ? 'openingCny' : 'opening', value, 'opening')
    for (const [days, memo, to, v] of spends) post(near(-days), memo, to, key, v)
  }
  stored('hotpot', '老灶火锅 · 储值卡', 'CNY', 8888, [[61, '毛肚两份', 'foodCny', 688], [24, '鸳鸯锅，朋友不吃辣', 'foodCny', 520], [6, '一个人也要吃火锅', 'foodCny', 236]], pass('商户储值', '川菜', '自行购买', { face: '8888' }))
  stored('vinyl', '唱片店礼品卡', 'USD', 300, [[40, '英伦摇滚二手黑胶', 'shop', 64], [9, '盯鞋乐队首版', 'shop', 88]], pass('礼品卡', '礼物', '他人赠送', { face: '300', until: near(75) }))
  stored('clipper', 'Clipper 地铁卡', 'USD', 120, [[12, '去旧金山听现场', 'travel', 9.6], [3, '去打球', 'travel', 5.2]], pass('交通卡', '巴士', '自行购买', { scope: '通用' }))
  const visits = (key, name, art, total, used, p) => db.settings.push({ id: key, name, owner: 'me', pass: pass('次卡', art, '自行购买', { face: String(total), events: [{ date: start, memo: '起始次数', delta: total }, ...used.map(([days, memo]) => ({ date: near(-days), memo, delta: -1 }))], ...p }) })
  visits('tennis', '网球场次卡', '网球', 20, [[33, '发球练习'], [26, '双打，输了'], [19, '双打，赢回来了'], [11, '反手特训'], [4, '和墙打了一下午']], { until: near(140) })
  visits('ski', '太浩湖雪票', '滑雪', 10, [[17, '蓝道热身'], [16, '第一次上黑道，坐着下来的']], { until: near(110) })
  visits('lesson', '琴房课时卡', '钢琴', 24, [[35, '哈农'], [28, '《a 小调圆舞曲》左手'], [21, '《a 小调圆舞曲》右手'], [14, '合手，乱了'], [7, '合手，不乱了']], { until: near(200) })
  // Whatever happened this month, the total lands on the same lucky number.
  const { net } = report(db, { from: start, to: today, currency: 'USD', member: '' })
  post(start, '期初压箱底', 'save', 'opening', FORTUNE - net, 'opening')
  const say = globalThis.i18n?.t
  if (say) {
    for (const t of db.tx) t.memo = say(t.memo)
    for (const x of db.settings) { if (x.id.startsWith('cash-plan-')) x.name = say(x.name); if (x.person) x.person = say(x.person); for (const e of x.pass?.events || []) e.memo = say(e.memo) }
    for (const x of db.assets) for (const q of [...x.quotes, ...x.maintenance]) q.memo = say(q.memo)
  }
  return db
}

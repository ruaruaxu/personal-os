// A fictional ledger: one graduate student, two currencies, eighteen months.
import { blank } from './model.js'
import { demoInvestments } from './investments.js'
import { demoWealth } from './wealth.js'
export function chartOfAccounts() {
  const db = blank()
  db.members = [{ id: 'me', name: '我' }]
  const account = (id, name, type, kind, currency = 'USD', x = {}) => ({ id, name, type, kind, currency, owner: 'me', ...x })
  db.accounts = [
    account('bank', 'Chase · 日常', 'asset', '银行', 'USD', { debitFace: 'fog' }),
    account('save', 'Chase · 储蓄', 'asset', '银行', 'USD', { debitFace: 'redwood' }),
    account('cash', '现金', 'asset', '现金'),
    account('broker', 'Fidelity · 现金', 'asset', '证券'),
    account('cmb', '招商银行 · 一卡通', 'asset', '银行', 'CNY', { debitFace: 'poppy' }),
    account('alipay', '支付宝', 'asset', '电子钱包', 'CNY'),
    account('card', 'Chase · 旅行卡', 'liability', '信用卡', 'USD', { statementDay: 12, repayDay: 7, cardInfo: { face: 'tide', bank: 'bank', limit: 900000 } }),
    account('due', '应收款', 'asset', '应收款'),
    account('opening', '期初净资产', 'equity', '期初'), account('openingCny', '期初净资产 · 人民币', 'equity', '期初', 'CNY'),
    account('salary', '助研工资', 'income', '工资'), account('award', '奖学金', 'income', '奖学金'), account('interest', '利息收入', 'income', '利息'),
    account('food', '餐饮', 'expense', '餐饮'), account('home', '住房', 'expense', '住房'), account('travel', '交通出行', 'expense', '交通'),
    account('sport', '运动休闲', 'expense', '运动'), account('shop', '生活购物', 'expense', '购物'), account('misc', '其他费用', 'expense', '其他'),
    account('gift', '家人与礼物', 'expense', '礼物', 'CNY'), account('foodCny', '国内餐饮', 'expense', '餐饮', 'CNY'),
  ]
  return db
}
export function demo(today) {
  const db = chartOfAccounts()
  const two = n => String(n).padStart(2, '0')
  const month = n => { const d = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 + n, 1)); return d.getUTCFullYear() + '-' + two(d.getUTCMonth() + 1) }
  const on = (n, day) => month(n) + '-' + two(day)
  const post = (date, memo, dr, cr, v, flow = 'operating', x = {}) => {
    if (date > today) return
    db.tx.push({ id: 'd' + db.tx.length, date, memo, project: '', flow, ...x, lines: [{ account: dr, amount: (+v).toFixed(2) }, { account: cr, amount: (-(x.pay ?? v)).toFixed(2) }] })
    delete db.tx.at(-1).pay
  }
  const first = -17, charges = []
  const charge = (date, memo, to, v, x) => { if (date <= today) { charges.push([date, v]); post(date, memo, to, 'card', v, 'operating', x) } }
  post(on(first, 1), '期初存款', 'bank', 'opening', 5200, 'opening')
  post(on(first, 1), '期初储蓄', 'save', 'opening', 11800, 'opening')
  post(on(first, 1), '期初现金', 'cash', 'opening', 180, 'opening')
  post(on(first, 1), '证券账户期初', 'broker', 'opening', 5200, 'opening')
  post(on(first, 1), '期初人民币', 'cmb', 'openingCny', 26000, 'opening')
  post(on(first, 1), '期初余额宝', 'alipay', 'openingCny', 3200, 'opening')
  for (let n = first; n <= 0; n++) {
    const i = n - first, wave = [0, 9, -6, 14, 3, -11, 7][i % 7], m = +month(n).slice(5)
    post(on(n, 1), '房租', 'home', 'bank', 1480)
    post(on(n, 3), '网费与水电', 'home', 'bank', 96 + (i % 4) * 7)
    charge(on(n, 2), 'Berkeley Bowl', 'food', 74.6 + wave)
    charge(on(n, 5), 'Blue Bottle Coffee', 'food', 6.75)
    charge(on(n, 8), '地铁充值', 'travel', 40)
    charge(on(n, 9), 'Trader Joe’s', 'food', 58.2 + wave)
    charge(on(n, 11), '抱石馆月卡', 'sport', 89)
    charge(on(n, 14), '和朋友吃拉面', 'food', 31.4 + (i % 3) * 6)
    charge(on(n, 16), 'Berkeley Bowl', 'food', 69.9 - wave)
    charge(on(n, 18), '旧书店', 'shop', 22.5 + (i % 5) * 8)
    post(on(n, 20), '陶艺课', 'sport', 'bank', 120)
    charge(on(n, 22), 'Trader Joe’s', 'food', 61.3 + wave)
    charge(on(n, 24), 'Philz Coffee', 'food', 7.25)
    post(on(n, 25), '助研工资', 'bank', 'salary', 3390 + Math.floor(i / 12) * 110)
    post(on(n, 26), '存一笔', 'save', 'bank', 450, 'transfer')
    post(on(n, 28), '储蓄利息', 'save', 'interest', (38 + i * 1.6).toFixed(2))
    if (m === 9 || m === 1) post(on(n, 10), '研究奖学金', 'bank', 'award', 2400)
    if (i % 3 === 1) post(on(n, 12), '汇给国内账户', 'cmb', 'bank', 2130, 'transfer', { pay: 300, fx: '7.1' })
    if (i % 2) post(on(n, 15), '给爸妈买水果', 'gift', 'alipay', 128 + (i % 4) * 20)
    if (i % 4 === 2) post(on(n, 6), '支付宝充值', 'alipay', 'cmb', 600, 'transfer')
    if (i % 6 === 4) charge(on(n, 19), '周末去太浩湖', 'travel', 286)
    if (i % 5 === 3) charge(on(n, 21), '换季衣服', 'shop', 148.5)
    // The bill closed on the 12th of last month is paid in full on the 5th.
    const owed = charges.filter(([d]) => d > on(n - 2, 12) && d <= on(n - 1, 12)).reduce((s, [, v]) => s + v, 0)
    if (owed) post(on(n, 5), '还信用卡', 'card', 'bank', owed.toFixed(2), 'transfer')
  }
  charge(today, '早餐可颂', 'food', 5.5)
  db.rates = Array.from({ length: 19 }, (_, i) => ({ id: 'fx' + i, date: on(first - 1 + i, 1), rate: String([7.12, 7.1, 7.09, 7.11, 7.08, 7.06][i % 6]) }))
  const plan = (id, name, day, amount) => ({ id: 'cash-plan-' + id, name, date: on(on(0, day) > today ? 0 : 1, day), repeat: 'month', amount, currency: 'USD', owner: 'me', skip: [] })
  db.settings.push(plan('rent', '房租', 1, -148000), plan('pay', '助研工资', 25, 350000), plan('class', '陶艺课', 20, -12000))
  const limit = (id, name, amount, category) => ({ id, name, period: 'daily', cycle: 'month', start: on(first, 1), amount, currency: 'USD', owner: 'me', category })
  db.budgets.push(limit('b-food', '餐饮', 42000, 'food'), limit('b-shop', '购物', 12000, 'shop'), limit('b-go', '交通', 9000, 'travel'))
  demoInvestments(db, today, 'broker')
  demoWealth(db, today)
  post(on(first, 1), '期初退休储蓄', 'demo-retire', 'opening', 6400, 'opening')
  return db
}

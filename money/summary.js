// The one projection of the ledger that Time is allowed to read.
import { demo } from './demo.js'
import { report, cents, currencyConverter } from './ledger.js'
import { cardBill, cardReminders } from './cards.js'
export function summary(date, currency) {
  const db = demo(demoCalendar.local())
  const r = report(db, { from: date.slice(0, 7) + '-01', to: date, member: 'me', currency })
  const convert = currencyConverter(db)
  let due = 0, debt = 0, estimated = false
  for (const a of db.accounts.filter(a => a.kind === '信用卡')) {
    debt += Math.max(0, cents(r.balances[a.id]))
    const bill = cardBill(db, a, date)
    if (!bill?.left) continue
    due += cents(convert(bill.left / 100, a.currency, currency, date))
    estimated ||= !!bill.automatic
  }
  return { date, currency, assets: r.assets, liabilities: -r.liabilities, net: r.net, cardDebt: -debt / 100,
    reminders: cardReminders(db, date, 'me').map(({ name, date, estimated, review }) => ({ name, date, estimated, review })),
    monthIncome: r.income, monthExpense: -r.expense, statementDue: -due / 100, dueEstimated: estimated, dueIncomplete: false }
}

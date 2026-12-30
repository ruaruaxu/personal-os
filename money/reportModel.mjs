// All amounts are signed integer cents in the report's display currency.
const day = (date, n) => new Date(Date.parse(date) + 86400000 * n).toISOString().slice(0, 10)
export function periods(u) {
  const { from, to, period, ledgerPeriod } = u
  const count = { day: 14, week: 12, month: 12, year: 5, stage: 6 }[period]
  const list = []
  if (count) {
    for (let offset = 1 - count; offset < 0; offset++) {
      const p = ledgerPeriod(to, to, offset)
      if (p && p.to < from) list.push(p)
    }
    list.push({ from, to, name: period === 'stage' ? ledgerPeriod(to, to, 0)?.name : '' })
  } else {
    // Keep custom and all-time totals exact, clipping the first and last buckets.
    const days = (Date.parse(to) - Date.parse(from)) / 86400000 + 1
    const unit = days <= 31 ? 'day' : days <= 731 ? 'month' : 'year'
    for (let a = from; a <= to;) {
      let b = a
      if (unit === 'year') b = a.slice(0, 4) + '-12-31'
      if (unit === 'month') b = day(day(a.slice(0, 7) + '-01', 32).slice(0, 7) + '-01', -1)
      list.push({ from: a, to: b > to ? to : b })
      a = day(b, 1)
    }
    list.unit = unit
  }
  const unit = list.unit || period
  return list.map((p) => ({
    ...p,
    label:
      p.name || (unit === 'year' ? p.from.slice(0, 4) : unit === 'month' ? p.from.slice(0, 7) : p.from.slice(5)),
    range: p.from === p.to ? p.to : p.from + ' 至 ' + p.to,
  }))
}

export function entries(u, parts, { report, categoryPath, tagList, cents }) {
  const { db, to, currency, member } = u,
    from = parts[0].from
  const tx = new Map(db.tx.map((t) => [t.id, t])),
    accounts = new Map(db.accounts.map((a) => [a.id, a]))
  const paths = new Map(),
    lines = []
  for (const { id, amounts } of report(db, { from, to, currency, member }).journal) {
    const t = tx.get(id)
    if (t.flow === 'opening') continue
    t.lines.forEach(({ account, amount }, i) => {
      const a = accounts.get(account)
      if (!['income', 'expense'].includes(a.type)) return
      const value = -cents(amounts[i])
      if (!value) return
      if (!paths.has(account))
        paths.set(
          account,
          categoryPath(db.accounts, a).map((x) => x.name),
        )
      lines.push({ t, value, original:-cents(amount), code:a.currency, side: a.type, path: paths.get(account), tags: tagList(t) })
    })
  }
  if (!member || member === 'me')
    for (const t of u.past) {
      if (t.date < from || t.date > to || t.currency !== currency || !t.amount) continue
      const side = ['收入', '返现', '奖励'].includes(t.type)
        ? 'income'
        : ['支出', '退款', '利息', '手续费'].includes(t.type)
          ? 'expense'
          : ''
      if (side)
        lines.push({
          t,
          value: Math.round(t.amount * 100),
          side,
          path: [t.category || t.type, t.sub].filter(Boolean),
          tags: tagList(t),
        })
    }
  return lines
}
export const sum = (rows) => rows.reduce((v, r) => v + r.value, 0)
export function groups(rows, key) {
  const result = new Map()
  for (const row of rows) {
    const id = key(row)
    if (!result.has(id)) result.set(id, { id, rows: [], value: 0 })
    const g = result.get(id)
    g.rows.push(row)
    g.value += row.value
  }
  return [...result.values()].sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
}

export function breakdown(lines, side, mode, budgets) {
  const rows = lines.filter((r) => side === 'all' || side === r.side)
  const map = new Map()
  const add = (key, label, row) => {
    if (!map.has(key)) map.set(key, { id: key, label, rows: [], value: 0 })
    const item = map.get(key)
    item.value += row.value
    item.rows.push(row)
  }
  for (const r of rows) {
    if (mode === 'tag') {
      if (!r.tags.length) add(null, '未打标签', r)
      for (const tag of r.tags) add(tag, tag, r)
    } else if (mode === 'budget') {
      const id = r.t.budgetId || null
      add(id, id ? budgets.get(id) || '其他专项' : '日常预算', r)
    } else add(r.path[0], r.path[0], r)
  }
  return { rows, map, value: sum(rows) }
}
export function change(now, before) {
  if (!before) return '—'
  const rate = ((now - before) / Math.abs(before)) * 100
  return (rate > 0 ? '+' : '') + rate.toFixed(1) + '%'
}

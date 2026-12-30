// Fictional academic calendar, generated around today so the demo never goes stale.
;(() => {
  const DAY = 864e5
  const iso = t => new Date(t).toISOString().slice(0, 10)
  const local = (d = new Date()) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
  const plus = (date, n) => iso(Date.parse(date) + n * DAY)
  const monday = date => plus(date, -((new Date(date).getUTCDay() + 6) % 7))
  function terms(today = local()) {
    const year = +today.slice(0, 4), marks = []
    for (let y = year - 2; y <= year + 3; y++) {
      const spring = monday(y + '-01-21'), fall = monday(y + '-08-26')
      marks.push(['春学期', y, spring], ['暑假', y, plus(spring, 17 * 7)], ['秋学期', y, fall], ['寒假', y + 1, plus(fall, 17 * 7)])
    }
    return marks.slice(0, -1).map(([name, y, a], i) => ({ name, year: y, a, b: plus(marks[i + 1][2], -1) }))
  }
  globalThis.demoCalendar = { terms, local, plus, monday }
})()

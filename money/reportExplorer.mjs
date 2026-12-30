import { periods, entries, sum, groups, breakdown, change } from './reportModel.mjs'

const colors = [
  '#3166d9',
  '#118878',
  '#b97427',
  '#8861c4',
  '#ce5466',
  '#448bb9',
  '#767d43',
  '#aa5686',
  '#456691',
  '#57786a',
]
const titles = { income: '收入', expense: '支出', net: '结余', all: '收支总览' }
const tones = { income: 'var(--income)', expense: 'var(--expense)', net: 'var(--blue)' }
let side = 'all',
  cleanup
export function reportExplorer(u, mode, tools) {
  const { esc: e, currency, db } = u
  if (mode === 'budget') side = 'expense'
  if (mode === 'tag' && side === 'all') side = 'expense'
  const parts = periods(u)
  const lines = entries(u, parts, tools)
  const budgets = new Map(db.budgets.filter((b) => b.period === 'special').map((b) => [b.id, b.name]))
  const within = (p) => lines.filter((l) => l.t.date >= p.from && l.t.date <= p.to)
  const buckets = parts.map(within)
  const custom = !['day', 'week', 'month', 'year', 'stage'].includes(u.period)
  const initial = custom ? -1 : parts.length - 1
  const totalRows = within(u)
  const fmt = (v) => u.money(v / 100, currency)
  const price = (v) =>
    '<b class="mrAmount" style="color:var(--' +
    (v > 0 ? 'income' : v < 0 ? 'expense' : 'muted') +
    ')">' +
    fmt(v) +
    '</b>'
  const empty = (label) => '<p class="mrEmpty">' + label + '</p>'
  const nav = (k) => (k === 'budget' ? u.analysis('budget', '') : u.analysis('tx', k === 'tag' ? 'tags' : 'profit'))
  const state = { index: initial, selected: null, merchant: null, compare: new Set(), hidden: new Set() }
  let actions = [],
    root
  function button(label, fn, cls = '', attrs = '') {
    return (
      '<button type="button" class="' +
      cls +
      '" data-mr="' +
      (actions.push(fn) - 1) +
      '" ' +
      attrs +
      '>' +
      label +
      '</button>'
    )
  }
  const pressed = (v) => 'aria-pressed="' + v + '"'
  function reset() {
    state.selected = state.merchant = null
    state.compare.clear()
    state.hidden.clear()
  }
  function pick(g) {
    const same = state.selected?.id === g.id && state.selected?.side === g.side
    reset()
    if (!same) state.selected = g
    redraw()
  }
  function period(i, g) {
    state.index = i
    state.merchant = null
    if (g !== undefined) state.selected = g
    redraw(true)
  }
  function redraw(jump = false) {
    const prev = root.querySelector('.mrRanks'),
      left = prev?.scrollTop || 0
    const focused = document.activeElement
    const key = focused?.closest('[data-mr]')?.getAttribute('aria-label')
    const scroll = root.querySelector('.mrMatrix')?.scrollLeft || 0
    const chart = root.querySelector('.mrScroll')?.scrollLeft
    root.innerHTML = html()
    root.querySelector('.mrRanks').scrollTop = left
    root.querySelector('.mrMatrix').scrollLeft = scroll
    const plot = root.querySelector('.mrScroll')
    if (plot) plot.scrollLeft = chart ?? plot.scrollWidth
    if (jump) root.querySelector('.mrPair').scrollIntoView({ block: 'nearest' })
    else if (key)
      Array.from(root.querySelectorAll('button[aria-label]'))
        .find((x) => x.getAttribute('aria-label') === key)
        ?.focus({ preventScroll: true })
  }
  const close = () => {
    reset()
    state.index = initial
    redraw()
  }
  const closeBtn = () => button('×', close, 'mrClose', 'aria-label="返回排行"')
  const split = (rows, s) => breakdown(rows, s, mode, budgets)
  const seriesFor = (s) =>
    [...split(buckets.flat(), s).map.values()]
      .map((g) => ({ ...g, side: s }))
      .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
  const catalog = { income: seriesFor('income'), expense: seriesFor('expense') }
  for (const s of Object.values(catalog)) s.forEach((g, i) => (g.color = colors[i % colors.length]))
  const data = buckets.map((rows) => {
    const income = split(rows, 'income'),
      expense = split(rows, 'expense')
    return { income, expense, net: { value: income.value + expense.value } }
  })
  function tabs() {
    const tabs = ['all', 'income', 'expense']
    return (
      '<div class="mrToolbar"><nav aria-label="收支视图">' +
      tabs
        .map((k) =>
          button(
            titles[k],
            () => {
              side = k
              reset()
              state.index = initial
              if ((k !== 'expense' && mode === 'budget') || (k === 'all' && mode === 'tag')) nav('category')
              else redraw()
            },
            '',
            pressed(side === k),
          ),
        )
        .join('') +
      button('现金流',()=>{side='all';u.analysis('tx','cash')},'',pressed(false))+
      '</nav>' +
      (side === 'all'
        ? ''
        : '<nav aria-label="分组方式">' +
          [
            ['category', '按分类'],
            ['budget', '按预算'],
            ['tag', '按标签'],
          ]
            .filter(([k]) => side === 'expense' || k !== 'budget')
            .map(([k, l]) => button(l, () => nav(k), '', pressed(k === mode)))
            .join('') +
          '</nav>') +
      '</div>'
    )
  }
  function rank(rows, s) {
    const { value, map } = split(rows, s)
    const items = catalog[s]
      .filter((g) => map.has(g.id))
      .sort((a, b) => Math.abs(map.get(b.id).value) - Math.abs(map.get(a.id).value))
    const high = Math.abs(map.get(items[0]?.id)?.value) || 1
    return (
      '<h3>' +
      titles[s] +
      { category: '分类', budget: '预算', tag: '标签' }[mode] +
      price(value) +
      '</h3>' +
      (mode === 'budget' && items.length ? '<small class="mrShare">百分比为占本期' + titles[s] + '的份额，不是预算完成度</small>' : '') +
      (items
        .map((g) => {
          const v = map.get(g.id).value
          const active = state.selected?.side === s && state.selected.id === g.id
          const icon = mode === 'category' ? tools.categoryIcon(g.label) : ''
          return button(
            icon +
              '<span class="mrBar"><span>' +
              e(g.label) +
              price(v) +
              '<small>' +
              (value ? ((100 * v) / value).toFixed(1) + '%' : '—') +
              '</small></span><i><i style="width:' +
              (Math.abs(v) * 100) / high +
              '%;background:' +
              tones[v < 0 ? 'expense' : 'income'] +
              '"></i></i></span>',
            () => pick(g),
            'mrRank',
            pressed(active) + ' aria-label="' + titles[s] + ' · ' + e(g.label) + ' ' + fmt(v) + '"',
          )
        })
        .join('') || empty('本期暂无' + titles[s]))
    )
  }
  function txButton(g) {
    const t = g.id,
      title = t.memo || t.merchant || g.rows[0].path.at(-1)
    const row=g.rows[0]
    const original=g.rows.length===1 && row.code && row.code!==currency?
      '原币 '+u.money(row.original/100,row.code):''
    const info = [t.date, t.merchant !== title && t.merchant, original].filter(Boolean).join(' · ')
    return button(
      '<span>' + e(title) + '<small>' + e(info) + '</small></span>' + price(g.value),
      () => (t.lines ? u.detail(t.id) : tools.historicalDetail(u, t)),
      'mrTx',
    )
  }
  function right(rows) {
    const { selected: g, merchant } = state
    if (!g && !merchant) {
      const top = groups(rows, (x) => x.t)
        .filter((t) => t.value)
        .slice(0, 3)
      const stores = groups(
        rows.filter((x) => x.t.merchant),
        (x) => x.t.merchant,
      )
      return (
        '<h3>最大三笔' +
        (side === 'all' ? '收支' : titles[side]) +
        '</h3>' +
        (top.map(txButton).join('') || empty('本期暂无流水')) +
        '<h3>商家排行' +
        (side === 'all' ? '<small>按净额绝对值</small>' : '') +
        '</h3>' +
        (stores
          .map((m) =>
            button(
              '<span>' + e(m.id) + '</span>' + price(m.value),
              () => {
                state.merchant = m.id
                redraw()
              },
              'mrTx',
            ),
          )
          .join('') || empty('暂无商家记录'))
      )
    }
    const subset = merchant
      ? rows.filter((r) => r.t.merchant === merchant)
      : g.aggregate
        ? rows.filter((r) => g.side === 'all' || r.side === g.side)
        : split(rows, g.side).map.get(g.id)?.rows || []
    const branches = groups(
      subset,
      (r) => (!merchant && !g.aggregate && mode === 'category' ? r.path.slice(1) : r.path).join(' / ') || '未细分',
    )
    return (
      '<h3><span>' +
      e(merchant || g.label) +
      '</span><small>' +
      new Set(subset.map((r) => r.t)).size +
      ' 笔</small>' +
      price(sum(subset)) +
      closeBtn() +
      '</h3>' +
      (branches
        .map((b, i) => {
          const items = groups(b.rows, (x) => x.t).sort((a, b) => b.id.date.localeCompare(a.id.date))
          return (
            '<details ' +
            (i === 0 ? 'open' : '') +
            '><summary>' +
            e(b.id) +
            ' <small>' +
            items.length +
            ' 笔</small>' +
            price(b.value) +
            '</summary>' +
            items.map(txButton).join('') +
            '</details>'
          )
        })
        .join('') || empty('此期间没有匹配的流水'))
    )
  }
  function summary(rows) {
    const keys = side === 'all' ? ['income', 'expense', 'net'] : [side]
    const i = state.index
    return (
      '<div class="mrStats">' +
      keys
        .map((k) => {
          const v = sum(k === 'net' ? rows : rows.filter((r) => r.side === k))
          const prior = i > 0 ? data[i - 1][k].value : 0
          return (
            '<div>' +
            titles[k] +
            price(v) +
            (k !== 'net' && i > 0
              ? '<small title="与上一期比较，基数为零时不计算">环比 ' +
                change(k === 'expense' ? -v : v, k === 'expense' ? -prior : prior) +
                '</small>'
              : '') +
            '</div>'
          )
        })
        .join('') +
      '<small>' +
      e(i < 0 ? u.from + ' 至 ' + u.to : parts[i].range) +
      ' · ' +
      currency +
      '</small>' +
      (i !== initial ? button('返回所选期间', close, 'mrBack') : '') +
      '</div>'
    )
  }

  function series() {
    if (side === 'all')
      return ['income', 'expense', 'net'].map((id) => ({
        id,
        label: titles[id],
        color: tones[id],
        values: data.map((d) => d[id].value),
      }))
    return catalog[side].map((g) => ({ ...g, values: data.map((d) => d[side].map.get(g.id)?.value || 0) }))
  }
  function trend(all) {
    const overview = side === 'all'
    const visible = all.filter((g) => !state.hidden.has(g.id))
    const focus = state.compare.size
      ? state.compare
      : !overview && state.selected && !state.selected.aggregate
        ? new Set([state.selected.id])
        : null
    const chosen = overview || !focus ? visible : visible.filter((g) => focus.has(g.id))
    const curves = overview ? chosen.filter((g) => g.id === 'net') : focus || mode === 'tag' ? chosen : []
    const bars = chosen.filter((g) => !curves.includes(g))
    const label = overview ? '收支' : titles[side]
    const legend = all
      .map((g) => {
        const active = !state.hidden.has(g.id),
          checked = !!focus?.has(g.id) && !overview
        const key = e(g.label)
        return (
          '<span class="mrKey" style="--swatch:' +
          g.color +
          '">' +
          button(
            '<i></i>' + key,
            () => {
              if (active) state.hidden.add(g.id)
              else state.hidden.delete(g.id)
              redraw()
            },
            'mrLegend',
            pressed(active) + ' aria-label="显示' + key + '"',
          ) +
          (overview
            ? ''
            : button(
                checked ? '✓' : '+',
                () => {
                  if (!state.compare.size && state.selected && !state.selected.aggregate)
                    state.compare.add(state.selected.id)
                  state.selected = state.merchant = null
                  if (state.compare.has(g.id)) state.compare.delete(g.id)
                  else {
                    state.compare.add(g.id)
                    state.hidden.delete(g.id)
                  }
                  redraw()
                },
                'mrPlus',
                pressed(checked) + ' aria-label="对比' + key + '" title="加入或移出折线对比"',
              )) +
          '</span>'
        )
      })
      .join('')
    let high = 0,
      low = 0
    const slots = parts.map((p, i) => {
      let up = 0,
        down = 0
      const items = bars.map((g) => {
        const v = g.values[i],
          base = v > 0 ? up : down
        if (v > 0) up += v
        else down += v
        return { g, v, base }
      })
      high = Math.max(high, up, ...curves.map((g) => g.values[i]))
      low = Math.min(low, down, ...curves.map((g) => g.values[i]))
      return items
    })
    const raw = (high - low || 100) / 4
    const power = 10 ** Math.floor(Math.log10(raw))
    const step = Math.max(1, Math.ceil(raw / power) * power)
    high = Math.ceil(high / step) * step
    low = Math.floor(low / step) * step
    if (!high && !low) high = step
    const y = (v) => (100 * (high - v)) / (high - low),
      x = (i) => (100 * (i + 0.5)) / parts.length
    const grid = []
    for (let v = low; v <= high; v += step)
      grid.push(
        '<div class="mrTick ' +
          (v ? '' : 'mrZero') +
          '" style="top:' +
          y(v) +
          '%"><span>' +
          fmt(v) +
          '</span></div>',
      )
    const strokes = curves
      .map(
        (g) =>
          '<polyline points="' +
          g.values.map((v, i) => x(i) + ',' + y(v)).join(' ') +
          '" stroke="' +
          g.color +
          '" vector-effect="non-scaling-stroke"/>',
      )
      .join('')
    const cells = parts
      .map((p, i) => {
        const tip = e([p.range, ...chosen.map((g) => g.label + ' ' + fmt(g.values[i]))].join('\n'))
        const content =
          slots[i]
            .filter((r) => r.v)
            .map(
              ({ g, v, base }) =>
                '<i style="top:' +
                y(Math.max(base, base + v)) +
                '%;height:' +
                Math.abs(y(base + v) - y(base)) +
                '%;background:' +
                g.color +
                '"></i>',
            )
            .join('') +
          curves.map((g) => '<em style="top:' + y(g.values[i]) + '%;background:' + g.color + '"></em>').join('') +
          '<small>' +
          e(p.label) +
          '</small>'
        return button(
          content,
          () => period(i),
          'mrSlot',
          pressed(i === state.index) + ' title="' + tip + '" aria-label="' + tip + '"',
        )
      })
      .join('')
    return (
      '<section class="panel mrTrend"><h2>' +
      label +
      '趋势' +
      (!overview ? '<small>点击图例切换显示，点 ＋ 添加对比</small>' : '') +
      (focus || state.hidden.size
        ? button(
            '重置图例',
            () => {
              reset()
              redraw()
            },
            'mrBack',
          )
        : '') +
      '</h2>' +
      '<div class="mrKeys">' +
      legend +
      '</div>' +
      (chosen.length
        ? '<div class="mrScroll"><div class="mrPlot" style="min-width:' +
          parts.length * 68 +
          'px">' +
          grid.join('') +
          '<svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">' +
          strokes +
          '</svg>' +
          cells +
          '</div></div>'
        : empty(all.length ? '请开启图例或重置选择' : '暂无可比较记录')) +
      '</section>'
    )
  }
  function matrix(all) {
    const metrics = side === 'all' ? all : [...all, { label: '合计', values: data.map((d) => d[side].value) }]
    const i = state.index < 0 ? parts.length - 1 : state.index
    const rows = metrics
      .map((g) => {
        const v = g.values
        const rate = side === 'expense' || (side === 'all' && g.id === 'expense') ? -1 : 1
        const avg = Math.round(v.reduce((n, x) => n + x, 0) / v.length)
        return (
          '<tr><th scope="row">' +
          e(g.label) +
          '</th>' +
          v
            .map(
              (n, j) =>
                '<td>' +
                button(
                  price(n),
                  () => {
                    reset()
                    period(
                      j,
                      g.side
                        ? g
                        : {
                            side: side === 'all' && g.id !== 'net' ? g.id : side,
                            label: g.label,
                            aggregate: true,
                          },
                    )
                  },
                  'mrCell',
                  pressed(i === j) + ' aria-label="' + e(g.label + ' ' + parts[j].range + ' ' + fmt(n)) + '"',
                ) +
                '</td>',
            )
            .join('') +
          '<td>' +
          price(avg) +
          '</td><td>' +
          (i ? change(rate * v[i], rate * v[i - 1]) : '—') +
          '</td></tr>'
        )
      })
      .join('')
    return (
      '<section class="panel"><h2>各期对比<small>均值含零发生期，环比按 ' +
      e(parts[i].label) +
      ' 与上一期计算</small></h2><div class="mrMatrix"><table><thead><tr><th>项目</th>' +
      parts
        .map(
          (p, j) =>
            '<th>' +
            button(e(p.label), () => period(j), 'mrCell', pressed(j === i) + ' title="' + e(p.range) + '"') +
            '</th>',
        )
        .join('') +
      '<th>均值</th><th>环比</th></tr></thead><tbody>' +
      rows +
      '</tbody></table></div></section>'
    )
  }
  function html() {
    actions = []
    const rows = state.index < 0 ? totalRows : buckets[state.index]
    const all = series()
    return (
      tabs() +
      summary(rows) +
      '<div class="mrPair"><section class="panel mrRanks">' +
      (side === 'all' ? rank(rows, 'income') + rank(rows, 'expense') : rank(rows, side)) +
      '</section><section class="panel mrRight" aria-live="polite">' +
      right(side === 'all' ? rows : rows.filter((r) => r.side === side)) +
      '</section></div>' +
      (mode === 'tag'
        ? '<small>多标签交易会在各标签展示，合计只计一次。</small>'
        : mode === 'budget'
          ? '<small>未关联专项的支出计入日常预算。</small>'
          : '') +
      trend(all) +
      matrix(all)
    )
  }
  cleanup?.()
  queueMicrotask(() => {
    root = document.querySelector('[data-money-report]')
    if (!root) return
    for (const el of root.querySelectorAll('.mrScroll,.mrMatrix')) el.scrollLeft = el.scrollWidth
    root.onclick = (evt) => {
      const target = evt.target.closest('button[data-mr]')
      if (target) actions[Number(target.dataset.mr)]()
    }
    const escape = (evt) => {
      if (
        evt.key === 'Escape' &&
        root.isConnected &&
        !document.querySelector('dialog[open]') &&
        (state.selected || state.merchant || state.compare.size || state.index !== initial)
      )
        close()
    }
    document.addEventListener('keydown', escape)
    cleanup = () => document.removeEventListener('keydown', escape)
  })
  return '<div class="mr" data-money-report>' + html() + '</div>'
}

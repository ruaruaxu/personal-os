import { categoryPath, report, balanceReport, isCash, cents, decimal } from './ledger.js'

const modes = {
  balance: '资产与负债',
  profit: '收支分析',
  cash: '现金去向',
  trial: '借贷核对',
  journal: '分录明细',
  worth: '净资产变化',
  bridge: '变动来源',
}
let scopedBalance = false
let mode = 'balance',
  filters = {},
  focus = null
const iso = (d) => new Date(d).toISOString().slice(0, 10)
function move(date, months) {
  const d = new Date(date)
  const m = d.getUTCMonth() + months,
    y = d.getUTCFullYear()
  return iso(Date.UTC(y, m, Math.min(d.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate())))
}
function comparisons(from, to) {
  const prev = iso(Date.parse(from) - 86400000)
  const months = (+to.slice(0, 4) - +from.slice(0, 4)) * 12 + (+to.slice(5, 7) - +from.slice(5, 7)) + 1
  const standard = from.endsWith('-01') && iso(Date.parse(to) + 86400000).endsWith('-01')
  const prior = standard ? move(from, -months) : iso(Date.parse(prev) - Date.parse(to) + Date.parse(from))
  return [
    [prior, prev],
    [move(from, -12), move(to, -12)],
  ]
}
const add = (...values) => values.reduce((n, v) => n + cents(v), 0) / 100
const present = (x) => x !== '' && x != null

export function reports(u, selectedMode) {
  const excludedAssets=selectedMode==='balance'?u.excludedAssets:undefined
  if (selectedMode !== mode || scopedBalance!==!!excludedAssets) {
    scopedBalance=!!excludedAssets
    mode = selectedMode
    focus = null
    filters = {}
  }
  const { db, from, to, currency, member, button, table, field, esc, money } = u
  const scope = { from, to, currency, member, excludedAssets }
  const accounts = new Map(db.accounts.map((a) => [a.id, a]))
  const accountLabel = (id) => accounts.get(id)?.name || '所有科目'
  const memberLabel = db.members.find((m) => m.id === member)?.name || '家庭合并'
  const pairs = (list) => [['', '全部'], ...list.map((a) => [a.id, a.name])]
  const projects = [...new Set(db.tx.map((t) => t.project).filter((x) => x && x !== 'NO_PROJECT'))].sort()
  const filter = () => {
    u.modal(
      '按交易筛选',
      field('科目', 'account', filters.account, 'select', pairs(db.accounts)) +
        field(
          '收支类别',
          'category',
          filters.category,
          'select',
          pairs(db.accounts.filter((a) => ['expense', 'income'].includes(a.type))),
        ) +
        field('项目', 'project', filters.project, 'select', [['', '全部'], ...projects.map((p) => [p, p])]) +
        '<p class="muted wide">保留匹配交易的完整分录。启用筛选后，余额表示所选交易对余额的贡献。</p>',
      (values) => {
        filters = values
        focus = null
        u.render()
      },
      '应用筛选',
    )
  }
  const active = Object.values(filters).some(present)
  const selected = active
    ? db.tx.filter(
        (t) =>
          (!filters.account || t.lines.some((l) => l.account === filters.account)) &&
          (!filters.category ||
            t.lines.some((l) =>
              categoryPath(db.accounts, accounts.get(l.account)).some((x) => x.id === filters.category),
            )) &&
          (!filters.project || t.project === filters.project),
      )
    : db.tx
  const dataset = active
    ? {
        ...db,
        tx: selected,
        rates: [...db.tx.filter((t) => t.fx && !t.valuationBasis).map((t) => ({ date: t.date, rate: t.fx })), ...db.rates],
      }
    : db
  const rep = balanceReport(dataset, scope)
  const periods = comparisons(from, to)
  const issues = []
  const since = db.settings.find((x) => x.id === 'moze')?.start
  const refs = periods.map(([start, end]) => {
    if (since && start < since) {
      issues.push('该时段没有完整账本。')
      return null
    }
    try {
      return balanceReport(dataset, { ...scope, from: start, to: end })
    } catch (e) {
      issues.push(e.message)
      return null
    }
  })
  const units =
    '<span class="muted">' +
    esc(currency) +
    ' · ' +
    esc(memberLabel) +
    ' · ' +
    esc(from) +
    ' 至 ' +
    esc(to) +
    '</span>'
  const tag = [
    filters.account && accountLabel(filters.account),
    filters.category && accountLabel(filters.category),
    filters.project,
  ]
    .filter(Boolean)
    .join(' / ')
  const controls =
    button('交易筛选', filter) +
    (active
      ? button('清空筛选', () => {
          filters = {}
          focus = null
          u.render()
        })
      : '')
  const filterHint = active ? '<p class="muted">仅计算匹配交易的贡献 · ' + esc(tag) + '</p>' : ''
  const title = modes[mode]+(excludedAssets?' · 不含固定资产':'')
  const lineInScope = (l) => {
    if (excludedAssets?.has(l.account)) return false
    if (!member) return true
    const a = accounts.get(l.account)
    return a?.owner ? a.owner === member : a?.shares?.[member] > 0
  }
  const scopeJournal = selected.filter((t) => t.date <= to && t.lines.some(lineInScope))
  const inPeriod = (t) => t.date >= from && t.flow !== 'opening'
  const anyCash = (t) => t.lines.some((l) => isCash(accounts.get(l.account)))
  const line =
    (pred, periodOnly = false) =>
    (t) =>
      (!periodOnly || inPeriod(t)) && t.lines.some((l) => lineInScope(l) && pred(accounts.get(l.account)))
  const named = (label, predicate) =>
    button(
      label,
      () => {
        focus = { label, predicate }
        u.render()
      },
      'report-link',
    )
  const num = (n) => (n == null ? '—' : '<span class="num">' + money(n) + '</span>')
  const resultRows = [],
    csv = []
  let headers = [],
    note = '',
    summary = ''
  const path = focus ? focus.label : title
  if (mode === 'journal' || focus) {
    headers = ['科目', '日期', '摘要', '借方', '贷方', '原币金额']
    const pending = focus ? scopeJournal.filter(focus.predicate) : scopeJournal.filter((t) => t.date >= from)
    // A balance-sheet drill-down includes all postings through the closing date.
    const history = focus ? report(dataset, { ...scope, from: '0001-01-01' }) : rep
    const journal = new Map(history.journal.map((j) => [j.id, j.amounts]))
    const rows = []
    for (const tx of pending) {
      tx.lines.forEach((l, i) => {
        if (!lineInScope(l)) return
        const a = accounts.get(l.account),
          value = journal.get(tx.id)[i]
        const native = a.currency + ' ' + decimal(cents(l.amount))
        const name = tx.memo || tx.id
        rows.push({ account: a.name, tx, name, native, value })
      })
    }
    rows.sort((a, b) => a.account.localeCompare(b.account, 'zh-CN') || a.tx.date.localeCompare(b.tx.date))
    for (const { account, tx, name, native, value } of rows) {
      const debit = value > 0 ? value : 0,
        credit = value < 0 ? -value : 0
      resultRows.push([
        esc(account),
        esc(tx.date),
        button(name, () => u.detail(tx.id), 'report-link'),
        debit ? num(debit) : '—',
        credit ? num(credit) : '—',
        esc(native),
      ])
      csv.push([account, tx.date, name, debit, credit, native])
    }
    note =
      '点击摘要查看交易。显示匹配交易的完整分录，按科目和日期排序。原币金额为完整分录行，借贷栏按成员分摊。'
    if (focus) note += ' 余额明细包含历史期初。期末汇率折算及成员分摊差额不另生成交易。'
  } else if (mode === 'trial') {
    headers = ['科目', '借方余额', '贷方余额']
    let d = 0,
      c = 0
    for (const row of rep.trial) {
      d += cents(row.debit)
      c += cents(row.credit)
      resultRows.push([
        named(row.name, accounts.has(row.id) ? line((a) => a.id === row.id) : () => true),
        num(row.debit),
        num(row.credit),
      ])
      csv.push([row.name, row.debit, row.credit])
    }
    resultRows.push(['<b>合计</b>', num(d / 100), num(c / 100)])
    csv.push(['合计', d / 100, c / 100])
    note = '截至期末，按科目列示。收入和费用保留累计发生额，成员往来和折算差额在报告中单独列出。'
  } else {
    headers = ['项目', '本期', '上期', '环比', '去年同期', '同比']
    const percent = (n, ref) => (ref == null || ref <= 0 ? '—' : (((n - ref) * 100) / ref).toFixed(1) + '%')
    function row(label, get, predicate, strong = false) {
      const value = get(rep)
      const [previous, year] = refs.map((r) => (r ? get(r) : null))
      const name = predicate ? named(label, predicate) : esc(label)
      resultRows.push([
        strong ? '<b>' + name + '</b>' : name,
        num(value),
        num(previous),
        percent(value, previous),
        num(year),
        percent(value, year),
      ])
      csv.push([label, value, previous ?? '', percent(value, previous), year ?? '', percent(value, year)])
    }
    const fieldRow = (label, id, pred, strong = true) => row(label, (r) => r[id], pred, strong)
    function breakdown(type) {
      const isIncome = ['income', 'expense'].includes(type)
      const key = isIncome ? 'activity' : 'balances'
      for (const a of db.accounts.filter((a) => a.type === type && !excludedAssets?.has(a.id))) {
        if (![rep, ...refs].some((r) => r?.[key][a.id])) continue
        row(
          a.name,
          (r) => r[key][a.id],
          line((x) => x.id === a.id, isIncome),
        )
      }
    }
    const equity = line((a) => a.type === 'equity')
    const pnl = line((a) => ['expense', 'income'].includes(a.type), true)
    const changes = (t) => inPeriod(t) && anyCash(t)
    const flowMatch = (k) => (t) => {
      if (!changes(t)) return false
      const d = rep.cashByTransaction[t.id]
      return !!d && (d[k] !== undefined ? d[k] !== 0 : d.flow === k && d.amount !== 0)
    }
    if (mode === 'balance') {
      fieldRow(
        '资产合计',
        'assets',
        line((a) => a.type === 'asset'),
      )
      breakdown('asset')
      fieldRow(
        '负债合计',
        'liabilities',
        line((a) => a.type === 'liability'),
      )
      breakdown('liability')
      if (excludedAssets) {
        fieldRow('净资产（不含固定资产）','net',line(a=>a.type==='asset'||a.type==='liability'))
      } else {
        fieldRow(
          '权益合计',
          'equity',
          line((a) => ['expense', 'income', 'equity'].includes(a.type)),
        )
        breakdown('equity')
        row(
          '累计收支结余',
          (r) =>
            add(
              ...db.accounts
                .filter((a) => a.type === 'expense' || a.type === 'income')
                .map((a) => r.balances[a.id] * (a.type === 'expense' ? -1 : 1)),
            ),
          line((a) => a.type === 'income' || a.type === 'expense'),
        )
        for (const id of ['@share', '@fx'])
          if ([rep, ...refs].some((r) => r?.trial.some((a) => a.id === id))) {
            row(
              id === '@share' ? '成员往来' : '汇率折算与尾差',
              (r) => {
                const e = r.trial.find((t) => t.id === id)
                return e ? add(e.credit, -e.debit) : 0
              },
              () => true,
            )
          }
        row(
          '负债和权益合计',
          (r) => add(r.liabilities, r.equity),
          () => true,
          true,
        )
      }
    } else if (mode === 'profit') {
      fieldRow(
        '收入合计',
        'income',
        line((a) => a.type === 'income', true),
      )
      breakdown('income')
      fieldRow(
        '支出合计',
        'expense',
        line((a) => a.type === 'expense', true),
      )
      breakdown('expense')
      fieldRow('本期结余', 'profit', pnl)
      note = '结余＝收入 − 支出。账户间转账不计入收支，已入账的投资收支已包含在内。'
    } else if (mode === 'cash') {
      fieldRow(
        '期初现金（含建账）',
        'openingCash',
        (t) => anyCash(t) && (!inPeriod(t) || t.flow === 'opening'),
      )
      fieldRow('日常收支', 'operating', flowMatch('operating'), false)
      fieldRow('投资与资产购置', 'investing', flowMatch('investing'), false)
      fieldRow('借款与还本', 'financing', flowMatch('financing'), false)
      fieldRow('余额调整', 'adjustment', flowMatch('adjustment'), false)
      fieldRow('汇率变动及折算尾差', 'fx', anyCash, false)
      row('现金净增加额', (r) => add(r.cash, -r.openingCash), changes, true)
      fieldRow('期末现金', 'cash', anyCash)
      note =
        '现金包含银行、电子钱包和证券现金。期内期初分录计入建账余额。同一主体的现金账户间转账不列为收支。'
    } else if (mode === 'worth') {
      fieldRow('期初净资产（含建账）', 'openingNet', (t) => !inPeriod(t) || t.flow === 'opening')
      fieldRow('期内变动', 'netChange', (t) => inPeriod(t) && t.flow !== 'opening')
      fieldRow('期末净资产', 'net', () => true)
      fieldRow('其中 · 现金', 'cash', anyCash, false)
      row(
        '其中 · 其他资产',
        (r) => add(r.assets, -r.cash),
        line((a) => a.type === 'asset' && !isCash(a)),
      )
      fieldRow(
        '减 · 全部负债',
        'liabilities',
        line((a) => a.type === 'liability'),
        false,
      )
      note = '按账面价值计算。独立投资估值未过账时不计入净资产。'
    } else if (mode === 'bridge') {
      row('日常收支结余', (r) => add(r.otherIncome, -r.otherExpense), pnl)
      row('已入账投资净收益', (r) => add(r.investmentIncome, -r.investmentExpense), pnl)
      fieldRow('汇率变动及折算尾差', 'netFx', () => true, false)
      fieldRow(
        '资产重估',
        'revaluation',
        line((a) => a.kind === '重估' && a.type === 'equity', true),
        false,
      )
      fieldRow(
        '余额调整及其他权益变动（含成员往来）',
        'otherEquity',
        member ? inPeriod : (t) => inPeriod(t) && equity(t),
        false,
      )
      fieldRow('净资产变动', 'netChange', (t) => inPeriod(t) && t.flow !== 'opening')
      note = '损益按交易日汇率折算，货币性余额按截止日可用汇率折算。直接计入重估权益的变动单列。'
    }
    note +=
      ' 上期 ' +
      periods[0].join(' 至 ') +
      '，去年同期 ' +
      periods[1].join(' 至 ') +
      '。基期不大于零时不显示增幅。'
    if (issues.length) note += ' 比较期数据不足。' + [...new Set(issues)].join(' ')
  }
  const download = () =>
    u.csv(path + '.csv', [[path, memberLabel, currency, from, to, tag], [note], headers, ...csv])
  summary = '<div class="row"><h2>' + esc(path) + '</h2>' + units + '</div>'
  const back = focus
    ? button('返回' + title, () => {
        focus = null
        u.render()
      })
    : ''
  return (
    '<section class="panel">' +
    summary +
    '<div class="row noprint">' +
    back +
    controls +
    button('导出 CSV', download) +
    button('打印', () => window.print()) +
    '</div>' +
    filterHint +
    (headers.length === 6 && headers[1] === '本期' && !refs.some(Boolean)
      ? table(
          headers.slice(0, 2),
          resultRows.map((row) => row.slice(0, 2)),
        )
      : table(headers, resultRows)) +
    '<p class="muted">' +
    esc(note) +
    '</p></section>'
  )
}

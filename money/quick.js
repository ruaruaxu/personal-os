import { isBroker, categoryPath, report, decimal, cents, isCash, validate } from './ledger.js'
import { recordTrade } from './investments.js'

// A local, deterministic parser. Untrusted text can produce proposals only.
const classes = [
  [/午餐|午饭|中饭|晚饭|晚餐|外食|餐饮|早餐|早饭|咖啡|奶茶|吃饭|Subway|星巴克/i, '餐饮'],
  [/出行|打车|交通|公交|地铁|Uber|Lyft/i, '交通'],
  [/租房|房租|住房/, '住房'],
  [/运动|网球|滑雪/, '运动'],
  [/购物|超市|Costco/i, '购物'],
  [/工资|薪资|发薪/, '工资'],
  [/奖学金/, '奖学金'],
  [/利息/, '利息'],
]
const classify = (text) => classes.find(([r]) => r.test(text))?.[1] || ''
const normalize = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[\s·，。,.]/g, '')
const match = (a, text) => normalize(a.name).includes(normalize(text))
const ordinaryAccount = (a) => !a.archived && !a.wealth && !a.broker
const required = (ok, msg) => {
  if (!ok) throw Error(msg)
}
const day = (d, offset) => new Date(Date.parse(d) + offset * 86400000).toISOString().slice(0, 10)
const dates = /\d{4}-\d\d-\d\d|今天|今日|昨天|昨日|前天/
const moneyText = /(?:美元|美金|刀|元|人民币|USD|CNY|RMB|[$¥￥])/gi
const choice = (list, hint) => {
  const found = hint ? list.filter((a) => match(a, hint)) : list
  return found.length === 1 ? found[0].id : ''
}
const positive = (s) => {
  const value = cents(s)
  required(value > 0, '金额必须大于零。')
  return decimal(value)
}
export function parseLine(text, today, defaultCurrency = 'USD') {
  const raw = text.trim().replace(/[。！？?!]+$/, '')
  const s = raw
    .replaceAll('，', ',')
    .replace(/(?<=\d),(?=\d{3}(?:\D|$))/g, '')
    .trim()
  const when = s.match(dates)?.[0]
  const date = when?.includes('-') ? when : day(today, when === '前天' ? -2 : /昨天|昨日/.test(when) ? -1 : 0)
  const content = s.replace(dates, '').trim()
  const usd = /美元|美金|刀|USD|\$/i.test(s)
  const cny = /人民币|(?<!美)元|CNY|RMB|¥|￥/i.test(s)
  required(!(usd && cny), '跨币种交易请在专业分录中填写汇率。')
  const currency = cny ? 'CNY' : usd ? 'USD' : defaultCurrency
  const category = classify(content)
  const base = { raw, date, currency, category }
  if (/多少|查询|合计/.test(s)) {
    let from = date,
      to = date
    if (/上个?月/.test(s)) {
      to = day(today.slice(0, 8) + '01', -1)
      from = to.slice(0, 8) + '01'
    } else if (/今年|本年/.test(s)) from = today.slice(0, 4) + '-01-01'
    else if (/这月|本月|这个月/.test(s) || !when) from = today.slice(0, 8) + '01'
    required(!/上周|去年|本周|上季度|最近|过去/.test(s), '可查询今天、昨天、上月、本月或今年的收支。')
    const type = /收入|赚了|工资|奖学金/.test(s) ? 'income' : 'expense'
    required(category || /支出|收入|花了|消费|开销|赚了/.test(s), '暂时只能查询收支合计。')
    return { ...base, kind: 'query', from, to, type }
  }
  const pure = content.replace(moneyText, '').trim()
  const trade = pure.match(
    /(买入|卖出|买了|卖了)\s*(\d+(?:\.\d+)?)\s*股\s*([A-Za-z0-9][\w.-]*)[,\s]*(?:每股|单价)\s*(\d+(?:\.\d+)?)(?:[,\s]*手续费\s*(\d+(?:\.\d+)?))?\s*$/,
  )
  if (trade)
    return {
      ...base,
      kind: 'trade',
      side: trade[1].startsWith('买') ? 'buy' : 'sell',
      qty: trade[2],
      symbol: trade[3].toUpperCase(),
      price: trade[4],
      fee: trade[5] || '0',
    }
  required(
    !/买入|卖出|每股|还贷|还款|退款|分期|报销/.test(pure),
    '请用对应的交易类型登记，避免误记为普通消费。',
  )
  const numbers = pure.match(/-?\d+(?:\.\d+)?/g) || []
  required(numbers.length === 1, '请每行填写一笔交易和一个金额。')
  const amount = positive(numbers[0])
  if (/改成|改为|更正为|实际是|实际为|实际上是/.test(pure)) {
    required(when, '更正需要指定交易日期，例如昨天。')
    return { ...base, kind: 'correct', amount }
  }
  const transfer = pure.match(/^从\s*(.+?)\s*转(?:账|了|出)?\s*\d+(?:\.\d+)?\s*(?:到|至|给)\s*(.+?)$/)
  if (transfer)
    return { ...base, kind: 'transfer', memo: '账户转账', amount, fromHint: transfer[1], toHint: transfer[2] }
  required(!/转账|转入|转出|转了|转到/.test(pure), '请写成「从 A 转了 100 美元到 B」。')
  const kind = /收入|收到|入账|工资|奖学金|利息到账/.test(pure) ? 'income' : 'expense'
  const accountHint =
    pure.match(/(?:用|通过|存入|记到)\s*([^,]+?)(?:支付|付款|付的|付了|付)?$/)?.[1]?.trim() || ''
  const memo =
    pure
      .split(/花了|消费了?|支付了?|付了|收到|收入|入账|用|通过/)[0]
      .replace(numbers[0], '')
      .trim()
      .replace(/[ ,]+$/, '') ||
    category ||
    pure
  return { ...base, kind, memo, amount, accountHint }
}

function accountOptions(db, row) {
  const all = db.accounts.filter((a) => ordinaryAccount(a) && a.currency === row.currency)
  const cash = all.filter(isCash)
  const pay = all.filter((a) => isCash(a) || (a.type === 'liability' && a.kind === '信用卡'))
  const broker = cash.filter((a) => isBroker(db, a))
  const cat = all.filter((a) => a.type === row.kind)
  const matching = cat.filter(
    (a) =>
      row.category &&
      categoryPath(db.accounts, a).some((x) => x.kind === row.category || match(x, row.category)),
  )
  const reversed = new Set(db.tx.map((t) => t.reverses).filter(Boolean))
  const corrections = db.tx.filter(
    (t) =>
      t.date === row.date &&
      !t.trade &&
      !t.wealth &&
      !t.wealthRef &&
      !t.openingAccount &&
      !t.reverses &&
      !reversed.has(t.id) &&
      t.lines.length === 2 &&
      t.flow === 'operating' &&
      t.lines.every((l) => all.some((a) => a.id === l.account)) &&
      t.lines.some((l) => all.some((a) => a.id === l.account && ['income', 'expense'].includes(a.type))),
  )
  const candidates = corrections.filter((t) =>
    t.lines.some((l) => all.some((a) => a.id === l.account && a.kind === row.category)),
  )
  return { cash, pay, broker, cat, matching, corrections, candidates }
}

export function queryAmount(db, row, member = '') {
  const matches = db.accounts.filter(
    (a) =>
      a.type === row.type &&
      (!row.category ||
        categoryPath(db.accounts, a).some((x) => x.kind === row.category || match(x, row.category))),
  )
  required(matches.length, '没有匹配的收支科目。')
  const result = report(db, { from: row.from, to: row.to, currency: row.currency, member })
  return {
    value: matches.reduce((n, a) => n + cents(result.activity[a.id]), 0) / 100,
    names: matches.map((a) => a.name),
  }
}

// IDs are allocated while preparing a throwaway preview. The final confirmed
// change uses these exact IDs, so reviewing a preview cannot mutate the ledger.
export function prepareBatch(db, rows, id) {
  const next = structuredClone(db)
  const duplicate = []
  const updated = new Set()
  for (const row of rows) {
    const { date, kind } = row
    const choices = accountOptions(next, row)
    if (kind === 'correct') {
      const t = choices.corrections.find((t) => t.id === row.existing)
      required(t && !updated.has(t.id), '请选择未被本批次其他行更正的交易。')
      const amount = positive(row.amount)
      t.lines = t.lines.map((l) => ({ ...l, amount: cents(l.amount) > 0 ? amount : '-' + amount }))
      updated.add(t.id)
      continue
    }
    if (kind === 'trade') {
      required(
        choices.broker.some((a) => a.id === row.account),
        '请选择同币种的证券现金账户。',
      )
      required(['股票', 'ETF', '基金', '债券', '其他'].includes(row.type), '请选择证券类别。')
      const t = {
        id: id(),
        date,
        kind: row.side,
        account: row.account,
        symbol: row.symbol,
        type: row.type,
        qty: row.qty,
        price: row.price,
        fee: row.fee,
      }
      if (
        next.trades.some(
          (x) =>
            x.date === date &&
            x.kind === t.kind &&
            x.account === t.account &&
            x.symbol === t.symbol &&
            x.qty === t.qty &&
            x.price === t.price,
        )
      )
        duplicate.push(row.raw)
      recordTrade(next, t, id)
      continue
    }
    // Paying a card moves cash against its balance. The purchases were already counted as spending.
    const repay = kind === 'repay'
    const transfer = repay || kind === 'transfer'
    const origin = transfer ? choices.cash : choices.pay
    const target = repay
      ? next.accounts.filter((a) => a.type === 'liability' && a.kind === '信用卡' && !a.archived && a.currency === row.currency)
      : transfer ? choices.cash : choices.cat
    required(
      origin.some((a) => a.id === row.account) && target.some((a) => a.id === row.other),
      '请选择付款或收款账户及对方科目。',
    )
    required(row.account !== row.other, '转出和转入账户必须不同。')
    const amount = positive(row.amount)
    const [dr, cr] = kind === 'income' ? [row.account, row.other] : [row.other, row.account]
    const tx = {
      id: id(),
      date,
      flow: transfer ? 'transfer' : 'operating',
      memo: row.memo.trim(),
      lines: [
        { account: dr, amount },
        { account: cr, amount: '-' + amount },
      ],
    }
    required(tx.memo, '请填写交易摘要。')
    if (
      next.tx.some(
        (t) =>
          t.date === date &&
          t.lines.length === 2 &&
          tx.lines.every((l) =>
            t.lines.some((x) => x.account === l.account && cents(x.amount) === cents(l.amount)),
          ),
      )
    )
      duplicate.push(row.raw)
    next.tx.push(tx)
    updated.add(tx.id)
  }
  validate(next)
  const previous = new Map(db.tx.map((t) => [t.id, t]))
  const changed = next.tx.filter((t) => JSON.stringify(t) !== JSON.stringify(previous.get(t.id)))
  required(changed.length, '未检测到需要保存的变更。')
  return { next, changed, duplicate }
}

const kinds = { expense: '支出', income: '收入', transfer: '内部转账', correct: '更正', trade: '证券交易' }
export function quick(u, initial = '') {
  const { field, modal, button, esc, db, today, money } = u
  const ledger = u.book === 'demo' ? '演示账本' : '个人账本'
  const select = (label, name, value, list) =>
    field(label, name, value, 'select', [['', '请选择'], ...list.map((a) => [a.id, a.name])])
  function start(value = '') {
    modal(
      '一句话记账',
      '<p class="muted">' +
        ledger +
        ' · 每行一笔。先核对分录，确认后才会入账。</p>' +
        field('记账或查询', 'text', value, 'textarea') +
        '<p class="muted">例如「今天午饭 Subway 花了 12.5 美元，用 Chase」「从 Chase 转了 2000 美元到 Fidelity」「今天买入 5 股 VOO，每股 550 美元」「昨天那笔午餐改成 13.5 美元」「这个月外食花了多少钱」。</p>',
      (v) => {
        const rows = v.text
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => parseLine(s, today, u.currency))
        required(rows.length, '请填写交易内容。')
        if (rows.some((r) => r.kind === 'query')) {
          required(rows.length === 1, '请单独查询收支，不要和记账混在一起。')
          const r = rows[0],
            q = queryAmount(db, r, u.member)
          modal(
            '查询结果',
            '<h2>' +
              money(q.value, r.currency) +
              '</h2><p>' +
              esc(r.from) +
              ' 至 ' +
              esc(r.to) +
              ' · ' +
              (r.type === 'income' ? '收入' : '支出') +
              '</p><p>' +
              esc(db.members.find((m) => m.id === u.member)?.name || '家庭合并') +
              ' · 按科目 ' +
              esc(q.names.join('、')) +
              ' 汇总</p>' +
              button('继续查询', () => start()),
          )
        } else edit(rows)
        return false
      },
      '解析',
    )
  }
  function edit(rows) {
    const body = rows
      .map((r, i) => {
        const { cash, pay, broker, cat, matching, corrections, candidates } = accountOptions(db, r)
        let fields = ''
        if (r.kind === 'trade') {
          required(broker.length, '请先建立 ' + r.currency + ' 证券现金账户。')
          const known = db.trades.find((t) => t.symbol === r.symbol)
          fields =
            select('证券现金', i + '-account', r.account || choice(broker), broker) +
            field('资产类别', i + '-type', r.type || known?.type || '', 'select', [
              ['', '请选择'],
              ...['股票', 'ETF', '基金', '债券', '其他'].map((k) => [k, k]),
            ]) +
            field('数量', i + '-qty', r.qty) +
            field('单价', i + '-price', r.price) +
            field('手续费', i + '-fee', r.fee)
        } else {
          fields = field('金额', i + '-amount', r.amount)
          if (r.kind === 'correct') {
            required(corrections.length, r.date + ' 无匹配的简单收支交易。请打开交易明细执行更正。')
            fields += select(
              '待更正交易',
              i + '-existing',
              r.existing || choice(candidates),
              corrections.map((t) => ({
                id: t.id,
                name: t.memo + ' · ' + money(Math.abs(Number(t.lines[0].amount)), r.currency),
              })),
            )
          } else {
            const transfer = r.kind === 'transfer'
            const source = transfer ? cash : pay
            required(
              source.length && (transfer ? cash.length > 1 : cat.length),
              '请先建立相应的 ' + r.currency + ' 账户和收支科目。',
            )
            fields +=
              field('摘要', i + '-memo', r.memo) +
              select(
                transfer ? '转出账户' : r.kind === 'income' ? '收款账户' : '支付账户',
                i + '-account',
                r.account || choice(source, r.accountHint || r.fromHint),
                source,
              ) +
              select(
                transfer ? '转入账户' : '收支科目',
                i + '-other',
                r.other || (transfer ? choice(cash, r.toHint) : choice(matching)),
                transfer ? cash : cat,
              )
          }
        }
        return (
          '<h3>' +
          esc(r.raw) +
          '</h3><p class="muted">' +
          esc(r.date) +
          ' · ' +
          kinds[r.kind] +
          ' · ' +
          r.currency +
          '</p><div class="fields">' +
          fields +
          '</div>'
        )
      })
      .join('')
    modal(
      '核对草稿',
      body + button('修改原文', () => start(rows.map((r) => r.raw).join('\n'))),
      (v) => {
        const edited = rows.map((r, i) => ({
          ...r,
          ...Object.fromEntries(
            Object.entries(v)
              .filter(([k]) => k.startsWith(i + '-'))
              .map(([k, x]) => [k.slice(String(i).length + 1), x.trim()]),
          ),
        }))
        const batch = prepareBatch(db, edited, u.id)
        confirmChanges(edited, batch)
        return false
      },
      '预览分录',
    )
  }
  function confirmChanges(rows, { next, changed, duplicate }) {
    const summary = changed
      .map((t) => {
        const old = db.tx.find((o) => o.id === t.id)
        function entry(lines) {
          return lines
            .map((l) => {
              const a = next.accounts.find((x) => x.id === l.account)
              return (
                (cents(l.amount) > 0 ? '借' : '贷') +
                ' · ' +
                esc(a.name) +
                ' ' +
                money(Math.abs(Number(l.amount)), a.currency)
              )
            })
            .join('<br>')
        }
        return (
          '<h3>' +
          esc(t.date + ' · ' + t.memo) +
          '</h3>' +
          (old ? '<p class="muted">原分录<br>' + entry(old.lines) + '</p>' : '') +
          '<p>' +
          entry(t.lines) +
          '</p>'
        )
      })
      .join('')
    const trades = rows
      .filter((r) => r.kind === 'trade')
      .map(
        (r) =>
          '<p>' +
          esc(
            [
              r.side === 'buy' ? '买入' : '卖出',
              r.symbol,
              r.type,
              r.qty + ' 股 × ' + r.price,
              r.currency,
              '手续费 ' + r.fee,
            ].join(' · '),
          ) +
          '</p>',
      )
      .join('')
    const warning = duplicate.length
      ? '<label><input type="checkbox" name="duplicate">确认仍要录入疑似重复记录 · ' +
        esc(duplicate.join('、')) +
        '</label>'
      : ''
    modal(
      '确认写入' + ledger,
      trades + summary + warning + button('返回修改', () => edit(rows)),
      (v) => {
        required(!duplicate.length || v.duplicate, '请核实可能重复的交易。')
        u.save((d) => {
          for (const key of ['accounts', 'tx', 'trades', 'rates'])
            required(JSON.stringify(db[key]) === JSON.stringify(d[key]), '账本已更新，请重新核对草稿。')
          for (const key of ['accounts', 'tx', 'trades']) d[key] = next[key]
        })
        u.toast('已登记 ' + changed.length + ' 笔分录')
      },
      '确认入账',
    )
  }
  start(initial)
}

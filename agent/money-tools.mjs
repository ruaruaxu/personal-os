import { parseLine, queryAmount, prepareBatch } from '../money/quick.js'
import { isCash, categoryPath } from '../money/ledger.js'
import { api, isOwner } from './store.mjs'
import { analyze, search } from '../money/analyze.js'
const tools = [
  {
    name: 'money_query',
    description:
      'Read an income or expense total for a specified period from Money. Never retrieves individual records.',
    inputSchema: {
      type: 'object',
      properties: {
        book: { enum: ['demo', 'personal'] },
        text: { type: 'string' },
        currency: { enum: ['USD', 'CNY'] },
      },
      required: ['book', 'text', 'currency'],
    },
  },
  {
    name: 'money_preview',
    description:
      'Parse one or more Chinese transaction drafts. Returns a private link for the owner to review and confirm on Money. Does not submit or save anything.',
    inputSchema: {
      type: 'object',
      properties: { book: { enum: ['demo', 'personal'] }, text: { type: 'string' } },
      required: ['book', 'text'],
    },
  },
]
const transactionFields = {
  date: { type: 'string', description: 'Local YYYY-MM-DD' },
  kind: { type: 'string', enum: ['expense', 'income', 'transfer', 'repay'], description: 'repay pays a credit card from a cash account' },
  currency: { type: 'string', enum: ['USD', 'CNY'] },
  amount: { type: 'string', description: 'Positive decimal, up to two fractional digits' },
  memo: { type: 'string', description: 'Summary of this transaction' },
  account: { type: 'string', description: 'Exact payment or receiving account ID from money_accounts' },
  other: { type: 'string', description: 'Exact category ID, transfer destination account ID, or credit card ID for repay' },
}
const entrySchema = {
  type: 'object',
  properties: {
    ...transactionFields,
    tags: { type: 'string', description: 'Optional comma-separated tags. Show all tags in the preview.' },
  },
  required: Object.keys(transactionFields),
  additionalProperties: false,
}
tools.push(
  {
    name: 'money_accounts',
    description:
      'List available payment accounts and income and expense categories by currency for the owner’s personal Money ledger. No balances.',
    inputSchema: {
      type: 'object',
      properties: { currency: { type: 'string', enum: ['USD', 'CNY'] } },
      required: ['currency'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'money_prepare_entry',
    description:
      'Preview exactly one new personal Money entry using account IDs. Show the returned date, amount, currency, memo and both account names in chat and wait for explicit confirmation. Never saves.',
    inputSchema: entrySchema,
    annotations: { readOnlyHint: true },
  },
  {
    name: 'money_add_confirmed',
    description:
      'Append one personal ledger transaction ONLY after the user explicitly confirms the exact preview in chat. Use the unchanged entry and revision from money_prepare_entry. Never infer approval from the original note. Does not initiate payments. Read back the saved result. Never retry with a new revision without fresh confirmation.',
    inputSchema: {
      type: 'object',
      properties: {
        entry: entrySchema,
        revision: { type: 'integer' },
        confirmed: { type: 'boolean', enum: [true] },
      },
      required: ['entry', 'revision', 'confirmed'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'money_prepare_batch',
    description:
      'Preview 2 to 20 new personal Money entries together. Show every returned entry in chat, flag possible duplicates by number, and wait for explicit confirmation of the whole list. Never saves.',
    inputSchema: {
      type: 'object',
      properties: { entries: { type: 'array', items: entrySchema, minItems: 2, maxItems: 20 } },
      required: ['entries'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'money_add_batch_confirmed',
    description:
      'Append a previewed list ONLY after the user explicitly confirms that exact list in chat. Saves all entries or none. Use the unchanged entries and revision from money_prepare_batch. If the user drops or edits an entry, preview again first. Never retry with a new revision without fresh confirmation.',
    inputSchema: {
      type: 'object',
      properties: {
        entries: { type: 'array', items: entrySchema, minItems: 2, maxItems: 20 },
        revision: { type: 'integer' },
        confirmed: { type: 'boolean', enum: [true] },
      },
      required: ['entries', 'revision', 'confirmed'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
)
const dates = {
  from: { type: 'string', description: 'YYYY-MM-DD. Defaults to the first day of the end month.' },
  to: { type: 'string', description: 'YYYY-MM-DD. Defaults to today.' },
}
tools.push(
  {
    name: 'money_analyze',
    description:
      'Analyze the owner’s Money ledger without changing it. category, merchant and tag break down spending or income for a period. month gives income, spending, savings and net worth per month. net_worth gives assets, debts and what changed. Use this for any question about spending patterns, trends or finances.',
    inputSchema: {
      type: 'object',
      properties: { group: { enum: ['category', 'merchant', 'tag', 'month', 'net_worth'] }, type: { enum: ['expense', 'income'] }, currency: { enum: ['USD', 'CNY'] }, ...dates },
      required: ['group', 'currency'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'money_search',
    description: 'Find individual Money entries by text, date or amount, newest first. Read only. Text matches the memo, merchant, note, tags, account and category.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string' }, from: { type: 'string' }, to: dates.to, min: { type: 'number' }, max: { type: 'number' }, limit: { type: 'integer', minimum: 1, maximum: 200 } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
)
const personalTools = ['money_analyze', 'money_search', 'money_accounts', 'money_prepare_entry', 'money_add_confirmed', 'money_prepare_batch', 'money_add_batch_confirmed']
async function personalTool(request, env, name, args, ctx) {
  const url = new URL('/api/personal/state', request.url)
  async function read() {
    const res = await api(new Request(url), env)
    if (!res.ok) throw Error('读取账本失败')
    return res.json()
  }
  const { data, rev } = await read()
  if (!rev) throw Error('请先打开个人账本')
  if (name === 'money_analyze' || name === 'money_search') {
    const today = new Intl.DateTimeFormat('sv-SE', {}).format(new Date())
    return (name === 'money_analyze' ? analyze : search)(data, args, today)
  }
  const usable = (currency) =>
    data.accounts.filter((a) => !a.archived && !a.wealth && !a.broker && a.currency === currency)
  if (name === 'money_accounts') {
    if (!['USD', 'CNY'].includes(args.currency)) throw Error('请选择币种')
    return usable(args.currency)
      .filter((a) => isCash(a) || a.kind === '信用卡' || ['income', 'expense'].includes(a.type))
      .map((a) => ({
        id: a.id,
        name: categoryPath(data.accounts, a)
          .map((p) => p.name)
          .join(' / '),
        type: a.type,
        currency: a.currency,
      }))
  }
  const batch = name.includes('_batch')
  const posting = name.endsWith('_confirmed')
  const entries = batch ? args.entries : [posting ? args.entry : args]
  if (!Array.isArray(entries) || entries.length > 20 || (batch && entries.length < 2))
    throw Error('批量记账每次 2 至 20 笔')
  for (const input of entries) {
    if (!['USD', 'CNY'].includes(input?.currency)) throw Error('请选择币种')
    if (
      !['expense', 'income', 'transfer', 'repay'].includes(input.kind) ||
      !Object.keys(transactionFields).every((k) => typeof input[k] === 'string') ||
      (input.tags !== undefined && typeof input.tags !== 'string') ||
      Object.keys(input).some((k) => k !== 'tags' && !Object.hasOwn(transactionFields, k))
    )
      throw Error('请核对新增交易的完整字段')
  }
  if (posting && (args.confirmed !== true || !Number.isSafeInteger(args.revision)))
    throw Error('请先在聊天中确认预览')
  const revision = posting ? args.revision : rev
  // IDs follow the previewed revision, so a repeated call finds the same records.
  const ids = entries.map((_, i) => 'chat-' + (revision + 1) + (batch ? '-' + (i + 1) : ''))
  const base = { ...data, tx: data.tx.filter((t) => !ids.includes(t.id)) }
  const queue = [...ids]
  const preview = prepareBatch(base, entries.map((x, i) => ({ ...x, raw: i })), () => queue.shift())
  const txs = preview.next.tx.slice(-entries.length)
  entries.forEach(({ tags }, i) => {
    if (tags)
      txs[i].tags = [
        ...new Set(
          tags
            .split(/[,，、;；#\n]/)
            .map((x) => x.trim())
            .filter(Boolean),
        ),
      ].join('，')
  })
  const label = (k) =>
    categoryPath(
      data.accounts,
      data.accounts.find((a) => a.id === k),
    )
      .map((x) => x.name)
      .join(' / ')
  const rows = entries.map((entry, i) => ({
    entry,
    accountName: label(entry.account),
    otherName: label(entry.other),
    ...(posting ? {} : { possibleDuplicate: preview.duplicate.includes(i) }),
  }))
  const details = batch ? { book: 'personal', rows, revision } : { book: 'personal', ...rows[0], revision }
  if (!posting)
    return {
      ...details,
      status: '未入账，请向用户展示完整内容，有疑似重复时明确提示，再等待确认。',
    }
  const id = batch ? { ids } : { id: ids[0] }
  const matches = (state) =>
    txs.every((tx) => JSON.stringify(state.tx.find((t) => t.id === tx.id)) === JSON.stringify(tx))
  if (rev !== revision) {
    if (matches(data)) return { ...details, ...id, status: '已入账，未重复保存' }
    throw Error('账本已变化，请重新预览并确认')
  }
  const res = await api(
    new Request(url, {
      method: 'POST',
      headers: { origin: url.origin, 'content-type': 'application/json' },
      body: JSON.stringify({ rev, diff: txs.map((tx) => ['tx', tx.id, tx]) }),
    }),
    env,
    ctx,
  )
  if (!res.ok) throw Error('保存未确认，请重新核对账本版本')
  const { backup } = await res.json()
  const current = await read()
  if (!matches(current.data)) throw Error('无法核实写入结果，请勿重复提交')
  return {
    ...details,
    ...id,
    savedRevision: current.rev,
    backup,
    status: backup === false ? '已入账并读回核对，备份待重试，请勿重复记账' : '已入账并读回核对',
  }
}
export async function mcp(request, env, ctx) {
  if (request.method !== 'POST') return new Response(null, { status: 403 })
  const { id, method, params } = await request.json()
  const respond = (result) =>
    Response.json({ jsonrpc: '2.0', id, result }, { headers: { 'cache-control': 'no-store' } })
  if (method === 'server/discover')
    return respond({ supportedVersions: ['2026-07-28'], capabilities: { tools: {} } })
  if (method === 'tools/list') return respond({ tools })
  if (!isOwner(request, env)) return new Response(null, { status: 403 })
  if (method !== 'tools/call')
    return Response.json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Unknown method' } })
  const reply = (msg, isError = false) =>
    respond({ content: [{ type: 'text', text: JSON.stringify(msg) }], isError })
  try {
    if (personalTools.includes(params.name))
      return reply(await personalTool(request, env, params.name, params.arguments, ctx))
    const { book, text, currency } = params.arguments
    if (!['demo', 'personal'].includes(book) || !text?.trim()) throw Error('请选择账本并提供文字')
    const today = new Intl.DateTimeFormat('sv-SE', {}).format(new Date())
    if (params.name === 'money_preview') {
      const rows = text
        .split(/\r?\n/)
        .filter((x) => x.trim())
        .map((x) => parseLine(x, today))
      const url = new URL('/?book=' + book, request.url)
      url.hash = 'draft=' + encodeURIComponent(text)
      return reply({ book, rows, review: url.href, status: '未入账，需在 Money 核对并确认' })
    }
    if (params.name !== 'money_query' || !['USD', 'CNY'].includes(currency)) throw Error('请核对读取请求')
    const row = parseLine(text, today, currency)
    if (row.kind !== 'query') throw Error('仅接受收支合计查询')
    const state = await (await api(new Request(new URL('/api/' + book + '/state', request.url)), env)).json()
    if (!state.rev) throw Error('请先打开对应账本')
    return reply({
      book,
      from: row.from,
      to: row.to,
      currency: row.currency,
      ...queryAmount(state.data, row),
    })
  } catch (e) {
    return reply(e.message, true)
  }
}

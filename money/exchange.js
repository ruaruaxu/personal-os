import { blank, merge, check, changes, collections } from './model.js'
import { isBroker, cents, decimal, nativeBalance } from './ledger.js'

const ensure = (ok, message) => {
  if (!ok) throw Error(message)
}
const bytes = (text) => new TextEncoder().encode(text)
const text = (data) => new TextDecoder('utf-8', { fatal: true }).decode(data)
const b64 = (data) => {
  let value = ''
  for (let i = 0; i < data.length; i += 8192) value += String.fromCharCode(...data.subarray(i, i + 8192))
  return btoa(value)
}
const decode = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const signature = 'MoneyArchive-v1'
const fileKey = (id) => /^[a-zA-Z0-9_-]{1,90}$/.test(id)
// Key material and unique GCM nonces use unseeded platform cryptography.
// No simulation RNG is involved. Offline keys stay in the browser. Online snapshots use a separate server key.
export function newKey() {
  return crypto.getRandomValues(new Uint8Array(32))
}
async function keyFor(raw, usage) {
  ensure(raw?.length === 32, '请使用配套的 32 字节 Money 密钥文件。')
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [usage])
}
export function encodeBackup(archive, key) {
  return encryptBytes(bytes(JSON.stringify(archive)), key)
}
export async function encryptBytes(raw, key, context = '') {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const body = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: bytes(context) },
    await keyFor(key, 'encrypt'),
    raw,
  )
  const out = new Uint8Array(12 + body.byteLength)
  out.set(iv)
  out.set(new Uint8Array(body), 12)
  return out
}
export async function decodeBackup(blob, key) {
  return JSON.parse(text(await decryptBytes(blob, key)))
}
export async function decryptBytes(blob, key, context = '') {
  const aes = await keyFor(key, 'decrypt')
  try {
    const body = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: blob.subarray(0, 12), additionalData: bytes(context) },
      aes,
      blob.subarray(12),
    )
    return new Uint8Array(body)
  } catch {
    throw Error('无法解密，请检查密钥文件或备份是否完整。')
  }
}
export async function collectArchive(book, read) {
  const state = await (await read('state')).json()
  ensure(state.version === 1, '不支持当前数据库版本。')
  const { rev, logs, audit } = await (await read('audit')).json()
  ensure(rev === state.rev, '备份过程中出现其他保存，请重试。')
  return assemble(book, read, state, logs, audit, new Date().toISOString())
}
export async function replayBackup(book, rev, read) {
  const logs = [],
    audit = [],
    diff = []
  for (let n = 1; n <= rev; n++) {
    const entry = await (await read('backups/versions/' + n)).json()
    ensure(entry.log.book === book && entry.log.rev === n && entry.audit.length, '缺少版本 r' + n)
    logs.push(entry.log)
    for (const row of entry.audit) {
      ensure(row.book === book && row.rev === n && collections.includes(row.kind), '备份记录与版本不符')
      diff.push([row.kind, row.uid, JSON.parse(row.current)])
      audit.push(row)
    }
  }
  const state = { version: 1, rev, data: merge(blank(), diff) }
  return assemble(
    book,
    (path) => read('backups/' + path),
    state,
    logs.reverse(),
    audit.reverse(),
    logs[0].stamp,
  )
}
async function assemble(book, read, state, logs, audit, created) {
  const rev = state.rev
  const files = new Map(state.data.files.map((x) => [x.id, x]))
  for (const event of audit)
    if (event.kind === 'files') {
      for (const raw of [event.previous, event.current]) {
        const file = typeof raw === 'string' ? JSON.parse(raw) : raw
        if (file) files.set(file.id, file)
      }
    }
  const payloads = []
  for (const file of files.values()) {
    ensure(fileKey(file.id), '附件编号无效。')
    const data = new Uint8Array(await (await read('file/' + file.id)).arrayBuffer())
    ensure(data.length === file.size, '附件大小不符，请核对 ' + file.name)
    payloads.push({ id: file.id, body: b64(data) })
  }
  const archive = {
    signature,
    version: state.version,
    book,
    rev,
    created,
    data: state.data,
    logs,
    audit,
    payloads,
  }
  validateArchive(archive, book)
  return archive
}
export function validateArchive(a, book) {
  ensure(
    a?.signature === signature && a.version === 1 && Number.isInteger(a.rev),
    '备份版本不兼容。请选择 Money v1 完整备份。',
  )
  ensure(a.book === book, '演示账本和个人账本不能相互覆盖。请切换到对应账本。')
  ensure(Array.isArray(a.logs) && Array.isArray(a.audit) && Array.isArray(a.payloads), '备份缺少历史或附件。')
  ensure(a.data && Object.keys(a.data).every((k) => collections.includes(k)), '包含无法识别的数据表。')
  check(a.data)
  const blobs = new Map(a.payloads.map((p) => [p.id, p.body]))
  ensure(blobs.size === a.payloads.length, '附件编号重复。')
  const active = new Set(a.data.files.map((f) => f.id))
  for (const t of [...a.data.tx, ...a.data.assets]) {
    for (const ref of [t.attachment, t.photo])
      if (ref) ensure(active.has(ref), '交易或物品引用了丢失的附件。')
  }
  for (const file of a.data.files) {
    ensure(
      fileKey(file.id) && blobs.has(file.id) && decode(blobs.get(file.id)).length === file.size,
      '备份附件缺失或大小不符。',
    )
  }
  return a.data
}
export async function restoreArchive(a, book, id, upload) {
  const db = structuredClone(validateArchive(a, book))
  const remap = new Map(),
    entries = new Map(a.payloads.map((p) => [p.id, p.body]))
  for (const f of db.files) {
    const key = id()
    await upload(key, decode(entries.get(f.id)))
    remap.set(f.id, key)
    f.id = key
  }
  for (const x of [...db.tx, ...db.assets]) {
    if (x.attachment) x.attachment = remap.get(x.attachment)
    if (x.photo) x.photo = remap.get(x.photo)
  }
  check(db)
  return db
}
export function download(filename, content) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: 'application/octet-stream' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export function csvText(rows) {
  const cell = (val) => {
    let s = String(val ?? '')
    if (typeof val !== 'number' && /^[\s]*[=+\-@＝＋－＠\t\r\n]/u.test(s) && !/^-\d+(\.\d+)?$/.test(s))
      s = "'" + s
    return '"' + s.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n')
}
export function csv(filename, rows) {
  download(filename, new Blob([csvText(rows)], { type: 'text/csv;charset=utf-8' }))
}
export function parseCsv(input) {
  const source = input.replace(/^\uFEFF/, '')
  let value = '',
    quoted = false,
    after = false
  const rows = [],
    row = []
  function push() {
    row.push(value.trim())
    value = ''
    after = false
  }
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (quoted) {
      if (c !== '"') value += c
      else if (source[i + 1] === '"') {
        value += '"'
        i++
      } else {
        quoted = false
        after = true
      }
    } else if (c === ',') push()
    else if (c === '\n' || c === '\r') {
      push()
      if (c === '\r' && source[i + 1] === '\n') i++
      if (row.some(Boolean)) rows.push([...row])
      row.length = 0
    } else if (c === '"' && !value && !after) quoted = true
    else {
      ensure(!after && c !== '"', 'CSV 引号位置错误。')
      value += c
    }
  }
  ensure(!quoted, 'CSV 存在未闭合的引号。')
  if (value || row.length || after) {
    push()
    rows.push([...row])
  }
  const header = rows.shift()
  ensure(
    header?.length >= 3 && header.every(Boolean) && new Set(header).size === header.length,
    'CSV 至少应有三列，表头不得重复或留空。',
  )
  ensure(rows.length && rows.every((r) => r.length === header.length), 'CSV 没有明细或列数不一致。')
  return { header, rows }
}

const lookup = (db, id) => db.accounts.find((a) => a.id === id)
const signed = (n) => (n > 0 ? '+' + decimal(n) : decimal(n))
const fingerprint = (t) =>
  JSON.stringify([
    t.date,
    t.memo || '',
    t.lines.map((l) => [l.account, cents(l.amount)]).sort(([a], [b]) => a.localeCompare(b)),
  ])
const importFields = {
  date: '日期',
  amount: '金额',
  account: '账户',
  category: '分类 / 对方账户',
  memo: '商户或摘要',
  type: '交易类型',
  currency: '币种',
}
const kindLabels = { expense: '支出', income: '收入', transfer: '转账' }
export function mappedRows(parsed, index) {
  return parsed.rows.map((r, i) => {
    const item = { line: i + 2 }
    for (const k of Object.keys(importFields)) item[k] = r[index[k]] || ''
    return item
  })
}
export function previewCsv(db, rows, accounts, categories, kinds) {
  const seen = new Set(db.tx.map(fingerprint))
  const deltas = new Map()
  const preview = rows.map((r) => {
    const kind = kinds.get(r.type)
    const a = lookup(db, accounts.get(r.account)),
      b = lookup(db, categories.get(r.category))
    const date = r.date
      .replace(/[./]/g, '-')
      .replace(
        /^(\d{4})-(\d{1,2})-(\d{1,2})$/,
        (_, y, m, d) => y + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0'),
      )
    try {
      ensure(
        /^\d{4}-\d\d-\d\d$/.test(date) &&
          Number.isFinite(Date.parse(date)) &&
          new Date(date).toISOString().slice(0, 10) === date,
        '需有效的年、月、日',
      )
      const n = cents(r.amount)
      ensure(n > 0, '请使用正金额，由类型指示方向')
      ensure(
        a &&
          b &&
          a.id !== b &&
          ['asset', 'liability'].includes(a.type) &&
          !a.broker &&
          !b.broker &&
          !a.wealth &&
          !b.wealth,
        '账户未映射或不兼容',
      )
      ensure(
        a.currency === b.currency && (!r.currency || r.currency.toUpperCase() === a.currency),
        '币种与账户不一致，请单独登记跨币种交易',
      )
      ensure(
        kind === 'transfer'
          ? ['asset', 'liability'].includes(b.type)
          : ['income', 'expense'].includes(kind) && b.type === kind,
        '交易类型与分类科目不一致',
      )
      const sign = kind === 'income' ? 1 : -1
      const tx = {
        date,
        memo: r.memo,
        flow: kind === 'transfer' ? 'transfer' : 'operating',
        lines: [
          { account: a.id, amount: decimal(n * sign) },
          { account: b.id, amount: decimal(-n * sign) },
        ],
      }
      const key = fingerprint(tx)
      if (seen.has(key)) return { ...r, status: '疑似重复，已跳过' }
      seen.add(key)
      for (const l of tx.lines) {
        const account = lookup(db, l.account)
        const direction = ['liability', 'income', 'equity'].includes(account.type) ? -1 : 1
        deltas.set(account.id, (deltas.get(account.id) || 0) + direction * cents(l.amount))
      }
      return { ...r, tx, status: '待导入' }
    } catch (e) {
      return { ...r, status: e.message }
    }
  })
  return { preview, deltas }
}
export function appendCsv(db, preview, id) {
  const additions = preview.filter((r) => r.tx).map((r) => ({ ...r.tx, id: id() }))
  ensure(additions.length, '无可导入记录。')
  const merged = { ...db, tx: [...db.tx, ...additions] }
  check(merged)
  db.tx = merged.tx
}

function migration(u) {
  const { db, modal, esc, table, field } = u
  const sel = (label, k, initial, options) => field(label, k, initial, 'select', options)
  modal(
    '导入历史流水',
    `<p>仅支持同币种的收入、支出和转账。金额填正数，日期使用年、月、日。请在导入前完成独立备份。</p>
 <label>CSV 文件（UTF-8）<input type="file" name="input" accept=".csv"></label>
 <p class="muted">也可以直接粘贴含表头的 CSV。交易类型、账户和分类为空时可在下一步统一指定。</p>
 <textarea aria-label="粘贴 CSV" name="raw" rows="6" style="width:100%" placeholder="日期,金额,账户,分类,类型,摘要"></textarea>`,
    async (v) => {
      const parsed = parseCsv(v.input.size ? text(await v.input.arrayBuffer()) : v.raw)
      const opts = parsed.header.map((label, i) => [String(i), label])
      modal(
        '匹配字段',
        `<div class="fields">${Object.entries(importFields)
          .map(([k, label]) => {
            const index = parsed.header.findIndex(
              (s) =>
                s === k ||
                s === label.split(/[或 ]/)[0] ||
                (k === 'type' && s === '类型') ||
                (k === 'memo' && s === '摘要'),
            )
            return sel(label, k, index < 0 ? '' : index, [['', '不映射'], ...opts])
          })
          .join('')}</div>` +
          table(
            parsed.header.map(esc),
            parsed.rows.slice(0, 3).map((r) => r.map(esc)),
          ),
        (v) => {
          ensure(v.date && v.amount, '至少需要日期和金额。')
          ensure(
            new Set(Object.values(v).filter(Boolean)).size === Object.values(v).filter(Boolean).length,
            '每列只能映射一次。',
          )
          const rows = mappedRows(parsed, v)
          const names = (key) => [...new Set(rows.map((r) => r[key]))]
          const accounts = db.accounts.filter((a) => !a.broker && !a.archived)
          const choices = (values, source, prefix, title) =>
            values
              .map((val, i) =>
                sel(
                  title + ' · ' + (val || '全部'),
                  prefix + i,
                  source.find(([, name]) => name === val)?.[0] || '',
                  [['', '请选择'], ...source],
                ),
              )
              .join('')
          const from = accounts.filter((a) => ['asset', 'liability'].includes(a.type))
          const to = accounts.filter((a) => a.type !== 'equity')
          modal(
            '映射账户及分类',
            '<div class="fields">' +
              choices(names('type'), Object.entries(kindLabels), 'k', '交易类型') +
              choices(
                names('account'),
                from.map((a) => [a.id, a.name]),
                'a',
                '付款或收款账户',
              ) +
              choices(
                names('category'),
                to.map((a) => [a.id, a.name]),
                'b',
                '分类或转入账户',
              ) +
              '</div><p class="muted">转账时，原账户为转出方，分类列映射到转入账户。请先在账户管理中创建缺少的科目。</p>',
            (v) => {
              const map = (name, prefix) => new Map(names(name).map((s, i) => [s, v[prefix + i]]))
              const { preview, deltas } = previewCsv(
                db,
                rows,
                map('account', 'a'),
                map('category', 'b'),
                map('type', 'k'),
              )
              const n = preview.filter((r) => r.tx).length
              const errors = preview.filter((r) => !r.tx && !r.status.includes('重复')).length
              const pending = preview.length - errors - n
              const summary =
                `<p>准备导入 ${n} 条，跳过疑似重复 ${pending} 条，需修正 ${errors} 条。</p>
         <p class="muted">日期、摘要和分录完全相同的记录会跳过。确实发生的相同交易请核对后单独录入。错误行会阻止整批写入。</p>` +
                table(
                  ['科目', '原余额', '变动', '预计余额'],
                  [...deltas].map(([id, delta]) => {
                    const a = lookup(db, id),
                      before = cents(nativeBalance(db, id).toFixed(2))
                    return [
                      esc(a.name) + ' · ' + a.currency,
                      decimal(before),
                      signed(delta),
                      decimal(before + delta),
                    ]
                  }),
                ) +
                table(
                  ['行', '日期', '摘要', '金额', '状态'],
                  preview.map((r) => [r.line, esc(r.date), esc(r.memo), esc(r.amount), esc(r.status)]),
                )
              modal(
                '预览与对账',
                summary,
                n && !errors ? () => u.save((d) => appendCsv(d, preview, u.id)) : null,
                '确认导入 ' + n + ' 条',
              )
              return false
            },
            '预览与对账',
          )
          return false
        },
        '继续',
      )
      return false
    },
    '匹配字段',
  )
}
function stream(u) {
  return async (path) => {
    const response = await fetch(u.base + path, { cache: 'no-store' })
    ensure(response.ok, '读取备份数据失败。请确认连接和附件是否完整。')
    return response
  }
}
export function exchange(u) {
  const { db, book, button, modal, table, esc, today } = u
  const setting = 'money.export.' + book
  const stamp = 'money-' + book + '-' + today
  const file = (label, name, accept) =>
    `<label>${label}<input type="file" name="${name}" accept="${accept}" required></label>`
  const key = file('Money 密钥文件', 'key', '.key')
  const binary = async (f) => new Uint8Array(await f.arrayBuffer())
  const exportBook = (encrypted) =>
    modal(
      encrypted ? '加密完整备份' : '明文完整备份',
      '<p>将下载当前已保存的账本、历史记录及附件。请确保私密保存。</p>' +
        (encrypted ? key : '<strong>该 JSON 文件含全部明文数据。分享或上传前请核对访问权限。</strong>'),
      async (v) => {
        const a = await collectArchive(book, stream(u))
        ensure(!changes(db, a.data).length, '页面与已保存数据不一致，请等同步完成或刷新页面。')
        const content = encrypted ? await encodeBackup(a, await binary(v.key)) : JSON.stringify(a)
        if (encrypted) validateArchive(await decodeBackup(content, await binary(v.key)), book)
        download(stamp + '-r' + a.rev + (encrypted ? '.money' : '.json'), content)
        localStorage.setItem(
          setting,
          new Date().toLocaleString('zh-CN') + ' · ' + (encrypted ? '已加密' : '明文') + ' · r' + a.rev,
        )
        u.render()
        u.toast('已请求下载，请检查文件是否保存成功。')
      },
      '下载完整备份',
    )
  function previewBook(a, same = false) {
    const data = validateArchive(a, book)
    const preview =
      (same ? '<p><strong>逐条核对通过，内容与当前账本一致。</strong></p>' : '') +
      `<p>版本时间 ${esc(a.created)} · r${a.rev} · ${book === 'demo' ? '演示' : '个人'}账本</p>` +
      table(
        ['项目', '当前', '恢复后'],
        [
          ['科目', 'accounts'],
          ['交易', 'tx'],
          ['投资流水', 'trades'],
          ['实物', 'assets'],
          ['保单', 'policies'],
          ['成员', 'members'],
          ['附件', 'files'],
        ].map(([label, k]) => [label, db[k].length, data[k].length]),
      ) +
      (same
        ? ''
        : '<p>恢复将替换当前活动记录。原审计历史保留，归档历史留在下载文件中。附件会以新编号写入。请先导出当前版本，再决定是否恢复。</p>')
    modal(
      '恢复预览',
      preview,
      same
        ? null
        : async () => {
            const live = await (await stream(u)('state')).json()
            ensure(!changes(db, live.data).length, '页面与已保存数据不一致，不能恢复。')
            const restored = await restoreArchive(a, book, u.id, u.upload)
            u.save((d) => {
              ensure(!changes(db, d).length, '恢复时当前页面已有变更，请重新预览。')
              Object.assign(d, restored)
            }, 'restore')
          },
      '确认替换当前账本',
    )
    return false
  }
  const backup = u.backup
  const list = backup?.items || []
  const latest = list[0]
  const date = (x) => new Date(x).toLocaleString('zh-CN', { hour12: false })
  const pick = (saveFile) =>
    modal(
      saveFile ? '下载加密副本' : '选择恢复版本',
      u.field(
        '备份版本',
        'revision',
        latest.rev,
        'select',
        list.map((x) => [x.rev, 'r' + x.rev + ' · ' + date(x.stamp)]),
      ) +
        (saveFile
          ? key + '<p>使用自己另存的密钥，即使无法登录本站也能保留离线副本。</p>'
          : '<p>将从加密备份重建账本供核对。预览不会修改账本。</p>'),
      async (v) => {
        const a = await replayBackup(book, Number(v.revision), stream(u))
        const same = !changes(db, a.data).length
        if (a.rev === u.rev) ensure(same, '账本与备份内容不一致，请确认已保存并刷新。')
        if (saveFile) {
          const secret = await binary(v.key)
          const content = await encodeBackup(a, secret)
          validateArchive(await decodeBackup(content, secret), book)
          download(stamp + '-r' + a.rev + '.money', content)
          localStorage.setItem(setting, date(Date.now()) + ' · 已加密 · r' + a.rev)
          u.render()
          return
        }
        return previewBook(a, same)
      },
      saveFile ? '下载加密副本' : '预览恢复',
    )
  const retry = async (e) => {
    e.target.disabled = true
    e.target.textContent = '备份中…'
    await u.refreshBackup(true)
  }
  const cloud =
    backup?.enabled === false
      ? '<p class="muted">此环境未启用云端备份。</p>'
      : '<section class="panel"><div class="spread"><h2>自动备份</h2>' +
        '<strong>' +
        (backup?.error
          ? '备份待核对'
          : !backup
            ? '正在读取…'
            : latest?.rev === u.rev
              ? '已备份 · r' + latest.rev
              : '待备份 · r' + u.rev) +
        '</strong></div>' +
        '<p class="muted">' +
        (backup?.error
          ? '暂时无法完成备份，请重试。无需重复记账。'
          : latest
            ? date(latest.stamp) + ' · ' + list.length + ' 个版本'
            : '每次保存后加密备份账本、变更历史和关联附件。') +
        '</p>' +
        '<div class="row">' +
        (latest
          ? button('查看恢复版本', () => pick(false), 'primary') + button('下载加密副本', () => pick(true))
          : '') +
        button('立即备份', retry, latest ? '' : 'primary') +
        '</div></section>'
  const restore = () =>
    modal(
      '读取备份',
      `<div class="fields">${file('完整备份文件', 'source', '.money,.json')}
 <label>密钥文件（仅加密备份需要）<input type="file" name="key" accept=".key"></label></div>`,
      async (v) => {
        const raw = await binary(v.source)
        const a = v.source.name.endsWith('.money')
          ? await decodeBackup(raw, await binary(v.key))
          : JSON.parse(text(raw))
        return previewBook(a)
      },
      '预览恢复',
    )
  const txcsv = () =>
    csv(stamp + '-postings.csv', [
      ['分录编号', '日期', '摘要', '现金流类型', '科目', '币种', '借方', '贷方'],
      ...db.tx.flatMap((t) =>
        t.lines.map((l) => {
          const a = lookup(db, l.account),
            n = cents(l.amount)
          return [
            t.id,
            t.date,
            t.memo,
            t.flow,
            a.name,
            a.currency,
            n > 0 ? decimal(n) : '',
            n < 0 ? decimal(-n) : '',
          ]
        }),
      ),
    ])
  const template = () => csv('money-import.csv', [['日期', '金额', '账户', '分类', '类型', '摘要', '币种']])
  const attachment = async (f) => {
    try {
      download(f.name, await (await stream(u)('file/' + f.id)).blob())
    } catch (e) {
      u.toast(e.message)
    }
  }
  return (
    cloud +
    `<section class="panel"><div class="spread"><h2>离线备份</h2><span class="muted">版本 1 · ${esc(book === 'demo' ? '演示账本' : '个人账本')}</span></div>
 <p>最近请求下载　${esc(localStorage.getItem(setting) || '此浏览器暂无记录')}</p>
 <p class="muted">云端副本随本站保存。建议另存加密文件，与密钥分开保管。密钥丢失后无法解密离线文件。</p>
 <div class="row">${button('加密备份', () => exportBook(true), 'primary')}${button('生成新密钥', () => download('money-' + new Date().getTime() + '.key', newKey()))}${button('导出 JSON', () => exportBook(false))}${button('恢复备份', restore)}</div></section>
 ${db.settings.find((x) => x.id === 'moze' && x.full) ? '<p><a href="' + u.base + 'snapshot/' + db.settings.find((x) => x.id === 'moze').baseRevision + '">下载迁移前的账本备份</a></p>' : ''}
 <details class="panel settingGroup"><summary>导入与导出</summary>
 <div class="row">${button('导入 CSV', () => migration(u), 'primary')}${button('下载导入模板', template)}${button('导出分录 CSV', txcsv)}${button('投资导入模板', () => csv('trades.csv', [tradeColumns]))}${button('导入投资流水', () => tradeImport(u))}</div></details>
 <details class="panel settingGroup"><summary>附件 · ${db.files.length}</summary>${table(
   ['文件', '大小', '操作'],
   db.files.map((f) => [esc(f.name), Math.ceil(f.size / 1024) + ' KB', button('下载', () => attachment(f))]),
 )}</details>
 <details class="panel settingGroup"><summary>近期保存记录</summary>${table(
   ['版本', '时间', '修改摘要'],
   u.logs
     .slice(0, 100)
     .map((l) => ['r' + esc(l.rev), esc(new Date(l.stamp).toLocaleString('zh-CN')), esc(l.summary)]),
 )}</details>`
  )
}

import { recordTrade } from './investments.js'
const tradeColumns = ['日期', '交易类型', '证券代码', '资产类别', '数量', '单价', '手续费', '金额']
const tradeNames = { 买入: 'buy', 卖出: 'sell', 分红: 'dividend', 利息: 'interest', 费用: 'fee' }
export function importTrades(db, account, source, id) {
  const next = structuredClone(db)
  const key = (t) =>
    JSON.stringify([
      t.account,
      t.date,
      t.kind,
      t.symbol,
      t.type,
      ...[t.qty, t.price, t.fee, t.amount].map((n) =>
        String(n || '0')
          .replace(/(\.\d*?)0+$/, '$1')
          .replace(/\.$/, ''),
      ),
    ])
  const seen = new Set(db.trades.map(key)),
    preview = []
  const { header, rows } = parseCsv(source)
  const indexes = tradeColumns.map((col) => header.indexOf(col))
  ensure(
    indexes.every((n) => n >= 0),
    '请按投资模板填写所有列。可调整列顺序。',
  )
  for (const row of rows) {
    const [date, kind, symbol, type, qty, price, fee, amount] = indexes.map((n) => row[n])
    ensure(
      Object.hasOwn(tradeNames, kind) && ['股票', 'ETF', '基金', '债券', '其他'].includes(type),
      '请核对交易类型和资产类别。',
    )
    const t = { id: id(), account, date, kind: tradeNames[kind], symbol: symbol.toUpperCase(), type }
    if (['买入', '卖出'].includes(kind)) Object.assign(t, { qty, price, fee: fee || '0' })
    else t.amount = amount
    const duplicate = seen.has(key(t))
    if (!duplicate) {
      recordTrade(next, t, id)
      seen.add(key(t))
    }
    preview.push([date, kind, symbol, type, qty, price, fee, amount, duplicate ? '疑似重复，跳过' : '待入账'])
  }
  check(next)
  return { next, preview, count: next.trades.length - db.trades.length }
}
function tradeImport(u) {
  const { db, modal, field, table, esc } = u
  const brokers = db.accounts.filter((a) => isBroker(db, a) && !a.archived)
  if (!brokers.length) throw Error('请先新建证券账户')
  modal(
    '导入投资流水',
    '<p>按账户分别导入。日期使用 YYYY-MM-DD。同日按原文件顺序处理。交易类型填写买入、卖出、分红、利息或费用。资产类别填写股票、ETF、基金、债券或其他。</p><p>买卖填写数量、单价、手续费。其余只填正数金额，费用也填正数。入金和出金另作内部转账。</p><div class="fields">' +
      field('账户及币种', 'account', '', 'select', [
        ['', '请选择投资账户'],
        ...brokers.map((a) => [a.id, a.name + ' · ' + a.currency]),
      ]) +
      '<input required type="file" name="source" accept=".csv"></div>',
    async (v) => {
      ensure(v.account, '请选择投资账户。')
      const { next, count, preview } = importTrades(db, v.account, await v.source.text(), u.id)
      const a = lookup(db, v.account)
      modal(
        '确认导入 ' + count + ' 笔投资流水',
        '<p>' +
          esc(a.name) +
          ' · 现金余额 ' +
          u.money(nativeBalance(db, a.id), a.currency) +
          ' → ' +
          u.money(nativeBalance(next, a.id), a.currency) +
          '</p>' +
          table(
            [...tradeColumns, '结果'],
            preview.map((r) => r.map(esc)),
          ) +
          '<small>相同成交会被视为重复。确有多次相同成交时，请逐笔补录。</small>',
        count ? () => u.save((d) => Object.assign(d, next)) : null,
        '确认入账',
      )
      return false
    },
    '核对流水',
  )
}

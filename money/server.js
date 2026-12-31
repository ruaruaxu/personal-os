// In-memory stand-in for the private site's server. Edits reset on reload.
import { blank, merge, check } from './model.js'
let rev = 0, data = blank()
const logs = [], files = new Map()
// With keepEdits on in shared/config.js, the ledger stays in this browser. Attachments do not.
const shelf = globalThis.personalOS?.keepEdits ? 'personalos.money' : ''
if (shelf) try { ({ rev, data } = JSON.parse(localStorage.getItem(shelf)) || { rev, data }) } catch {}
const reply = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } })
async function serve(url, init = {}) {
  const [part, key] = url.pathname.slice(url.pathname.indexOf('/api/') + 5).replace(/^demo\//, '').split('/')
  if (part === 'timeline') return reply({ marker: '-01-01', origin: 2000, stages: demoCalendar.terms().map(({ name, a, b }) => ({ name, a, b })) })
  if (part === 'backups') return reply({ enabled: false, items: [] })
  if (part === 'audit') return reply({ audit: [], logs, rev })
  if (part === 'file') {
    if (init.method === 'PUT') { files.set(key, init.body); return reply({ ok: true }) }
    return files.has(key) ? new Response(files.get(key)) : reply({}, 404)
  }
  if (part !== 'state') return reply({}, 404)
  if (init.method !== 'POST') return reply({ version: 1, data, rev, logs })
  const { rev: base, diff } = JSON.parse(init.body)
  if (base !== undefined && base !== rev) return reply({ error: '其他窗口已保存新版本，请导出当前草稿再刷新。' }, 409)
  try {
    const next = merge(data, diff)
    check(next)
    data = next
    const summary = [...new Set(diff.map(x => x[0]))].join(' · ') + ' × ' + diff.length
    logs.unshift({ rev: ++rev, stamp: new Date().toISOString(), summary })
    if (shelf) localStorage.setItem(shelf, JSON.stringify({ rev, data }))
    return reply({ rev, summary, backup: null })
  } catch (e) { return reply({ error: e.message }, 400) }
}
const network = window.fetch.bind(window)
window.fetch = (input, init) => {
  const url = new URL(input, location.href)
  if (url.origin !== location.origin || !url.pathname.includes('/api/')) return network(input, init)
  // agent/server.mjs keeps the data in files instead.
  return globalThis.personalOS?.server ? network('api/' + url.pathname.split('/api/')[1] + url.search, init) : serve(url, init)
}

// Runs the sample servers from both apps in Node and keeps their data in files under my-data/.
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
const root = new URL('../', import.meta.url), folder = new URL('my-data/', root), origin = 'http://local'
mkdirSync(folder, { recursive: true })
const at = (key) => new URL(key + '.json', folder)
const localStorage = {
  getItem: (key) => existsSync(at(key)) ? readFileSync(at(key), 'utf8') : null,
  // Write beside the file and swap, so a crash never leaves half a ledger.
  setItem: (key, value) => { const next = new URL(key + '.new', folder); writeFileSync(next, value); renameSync(next, at(key)) },
}
const lang = process.argv.includes('--zh') ? 'zh' : 'en'
const none = async () => new Response('{}', { status: 404 })

// The apps are written for a browser. These are the few browser parts their servers touch.
Object.assign(globalThis, { window: globalThis, localStorage, location: new URL(origin + '/?lang=' + lang), personalOS: { keepEdits: true }, fetch: none })
const element = { style: {}, append() {}, setAttribute() {} }
const page = { ...globalThis, URLSearchParams, URL, Response, structuredClone, localStorage: { getItem() {}, setItem() {} }, navigator: { language: lang }, addEventListener() {}, alert() {}, confirm() {},
  document: { documentElement: {}, head: element, body: null, createElement: () => element, querySelector() {} }, MutationObserver: class { observe() {} } }
page.window = page.globalThis = page
page.location = location
vm.createContext(page)
for (const file of ['en', 'i18n']) vm.runInContext(readFileSync(new URL('shared/' + file + '.js', root), 'utf8'), page)
globalThis.i18n = page.i18n
for (const file of ['shared/terms.js', 'time/demo.js']) vm.runInThisContext(readFileSync(new URL(file, root), 'utf8'), { filename: fileURLToPath(new URL(file, root)) })
const timeServer = window.fetch
window.fetch = none
await import('../money/server.js')
const moneyServer = window.fetch
window.fetch = none

const ask = async (server, path, init) => server(origin + '/api/' + path, init)
export async function time(path, init) {
  if (!path.startsWith('personal/daily-summary')) return ask(timeServer, path, init)
  // Time shows a few totals from Money. Take them from the saved ledger.
  const { summary } = await import('../money/summary.js'), query = new URL(origin + '/' + path).searchParams
  return Response.json(summary(query.get('date'), query.get('currency') || 'USD', (await (await money('demo/state')).json()).data))
}
export const money = (path, init) => ask(moneyServer, path.replace(/^(personal|demo)\//, 'demo/'), init)
// The tool file was written for a hosted ledger with accounts. Here the computer's owner is the only user.
export const isOwner = () => true
export const api = async (request) => {
  const url = new URL(request.url)
  return money(url.pathname.slice(5), request.method === 'GET' ? undefined : { method: request.method, body: await request.text() })
}

// Start with the sample so there is something to look at. --empty starts with a bare list of accounts.
const { blank, changes } = await import('../money/model.js')
if (!(await (await money('demo/state')).json()).rev) {
  const { demo, chartOfAccounts } = await import('../money/demo.js')
  const now = new Date(), today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
  const start = process.argv.includes('--empty') ? chartOfAccounts({ personal: true }) : demo(today)
  // The page translates names as it draws. An assistant reads the file, so names are translated there too.
  for (const list of [start.accounts, start.assets, start.policies]) for (const x of list) if (x.name) x.name = i18n.t(x.name)
  const saved = await money('demo/state', { method: 'POST', body: JSON.stringify({ rev: 0, diff: changes(blank(), start) }) })
  if (!saved.ok) throw Error((await saved.json()).error)
  if (process.argv.includes('--empty')) {
    const { revision, data } = await (await time('workspace')).json()
    await time('workspace', { method: 'PUT', body: JSON.stringify({ revision, data: { ...data, items: {} } }) })
  }
}

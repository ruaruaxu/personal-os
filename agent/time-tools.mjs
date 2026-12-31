// Lets an assistant read the timeline, and change it only after a preview and a clear yes.
import { time } from './store.mjs'
const day = /^\d{4}-\d\d-\d\d$/
const change = {
  type: 'object', additionalProperties: false, description: 'Only the fields to set. Dates are YYYY-MM-DD.',
  properties: { title: { type: 'string' }, start: { type: 'string' }, end: { type: 'string' }, project: { type: 'string', description: 'Exact project name from time_items' },
    priority: { enum: ['high', 'medium', 'low'] }, deadline: { type: 'boolean', description: 'true when the end date is a deadline' }, countdown: { type: 'boolean' }, done: { type: 'boolean' }, notes: { type: 'string' } },
}
const target = { key: { type: 'string', description: 'Exact key from time_items. Leave out to add an item.' }, change }
export const timeTools = [
  { name: 'time_items', annotations: { readOnlyHint: true },
    description: 'Read plans, deadlines and projects from the timeline. Returns the key needed to change an item. Repeating items show their first date and how they repeat.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' }, text: { type: 'string' }, include_done: { type: 'boolean' } } } },
  { name: 'time_prepare_item', annotations: { readOnlyHint: true },
    description: 'Preview adding or changing one timeline item. Show the before and after in chat and wait for explicit confirmation. Never saves.',
    inputSchema: { type: 'object', additionalProperties: false, properties: target, required: ['change'] } },
  { name: 'time_save_item_confirmed', annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    description: 'Save one timeline item ONLY after the user explicitly confirms the exact preview in chat. Use the unchanged key, change and version from time_prepare_item. Cannot delete.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { ...target, version: { type: 'string' }, confirmed: { type: 'boolean', enum: [true] } }, required: ['change', 'version', 'confirmed'] } },
]
async function load() {
  const [state, plan] = await Promise.all([time('workspace').then((r) => r.json()), time('plan').then((r) => r.json())])
  const names = new Map(Object.entries(plan.sheets[0].rows[3]).map(([id, cell]) => [id, cell.v]))
  for (const [id, header] of Object.entries(state.data.projectHeaders || {})) if (header?.title) names.set(id, header.title)
  return { ...state, names }
}
const show = (x, names) => ({ title: x.title, start: x.start, end: x.end, project: names.get(x.pid) || '', priority: x.priority, deadline: !!x.ddl, countdown: !!x.countdown, done: !!x.done, notes: x.description || '', ...(x.repeat ? { repeat: x.repeat } : {}) })
export async function timeTool(name, args = {}) {
  const { revision, data, names } = await load()
  if (name === 'time_items') {
    const text = (args.text || '').trim().toLowerCase()
    const items = Object.entries(data.items).filter(([, x]) => x && (args.include_done || !x.done) && (!args.from || x.repeat || x.end >= args.from) && (!args.to || x.start <= args.to))
      .map(([key, x]) => ({ key, ...show(x, names) })).filter((x) => !text || (x.title + ' ' + x.project + ' ' + x.notes).toLowerCase().includes(text)).sort((a, b) => a.start.localeCompare(b.start))
    return { projects: [...new Set(names.values())].filter(Boolean), count: items.length, items: items.slice(0, 200) }
  }
  const { key, change: next } = args
  if (!next || !Object.keys(next).length || Object.keys(next).some((k) => !Object.hasOwn(change.properties, k))) throw Error('Say what to change, using only the listed fields.')
  const old = key ? data.items[key] : null
  if (key && !old) throw Error('No item has that key. Read the timeline again.')
  const item = structuredClone(old || { pid: '', title: '', start: '', end: '', priority: 'low', done: false, countdown: false, ddl: false })
  if ('project' in next) {
    const id = [...names].find(([, n]) => n === next.project)?.[0]
    if (!id) throw Error('No project has that name. Use one from time_items.')
    item.pid = id
  }
  for (const [from, to] of [['title', 'title'], ['start', 'start'], ['end', 'end'], ['priority', 'priority'], ['deadline', 'ddl'], ['countdown', 'countdown'], ['done', 'done'], ['notes', 'description']]) if (from in next) item[to] = next[from]
  if (!item.end) item.end = item.start
  if (!old && !item.pid) throw Error('Choose a project for the new item.')
  if (!item.title?.trim() || ![item.start, item.end].every((d) => day.test(d) && Number.isFinite(Date.parse(d))) || item.start > item.end) throw Error('Check the title and dates. The end cannot come before the start.')
  if (name === 'time_prepare_item') return { key, before: old ? show(old, names) : null, after: show(item, names), version: revision, status: 'Not saved. Show this to the user and wait for a clear yes.' }
  if (args.confirmed !== true) throw Error('Ask the user to confirm the preview first.')
  if (args.version !== revision) throw Error('The timeline has changed since the preview. Preview it again.')
  let id = key
  if (!id) for (let n = 0; !id; n++) if (!('new' + n in data.items)) id = 'new' + n
  const saved = await time('workspace', { method: 'PUT', body: JSON.stringify({ revision, data: { ...data, items: { ...data.items, [id]: item } } }) })
  const now = await load()
  if (!saved.ok || JSON.stringify(now.data.items[id]) !== JSON.stringify(item)) throw Error('Could not confirm the save. Read the timeline before trying again.')
  return { key: id, item: show(item, names), status: 'Saved and read back.' }
}

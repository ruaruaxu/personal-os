// Personal OS on your own computer, with a door for an assistant.
//   node agent/server.mjs [--empty] [--zh]
// Only this computer can reach it. Data stays in my-data/, which Git ignores.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { time, money } from './store.mjs'
import { mcp } from './money-tools.mjs'
import { timeTools, timeTool } from './time-tools.mjs'
const port = +process.env.PORT || 8787, root = new URL('../', import.meta.url)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }
const json = (data, status = 200) => Response.json(data, { status })
async function assistant(request) {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  const text = await request.text(), { id, method, params } = JSON.parse(text)
  const result = (value) => json({ jsonrpc: '2.0', id, result: value })
  if (id === undefined) return new Response(null, { status: 202 })
  if (method === 'initialize') return result({ protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'personal-os', version: '1' },
    instructions: 'Read freely. Before saving anything, show the exact preview and wait for the user to agree to it.' })
  if (method === 'ping') return result({})
  if (method === 'tools/call' && params.name.startsWith('time_')) {
    let value, isError = false
    try { value = await timeTool(params.name, params.arguments) } catch (e) { value = e.message; isError = true }
    return result({ content: [{ type: 'text', text: JSON.stringify(value) }], isError })
  }
  const answer = await mcp(new Request(request.url, { method: 'POST', body: text }), {})
  if (method !== 'tools/list') return answer
  return result({ tools: [...(await answer.json()).result.tools, ...timeTools] })
}
async function respond(request) {
  const { pathname, search } = new URL(request.url)
  if (pathname === '/mcp') return assistant(request)
  const init = request.method === 'GET' ? undefined : { method: request.method, body: await request.text() }
  if (pathname.startsWith('/time/api/')) return time(pathname.slice(10) + search, init)
  if (pathname.startsWith('/money/api/')) return money(pathname.slice(11) + search, init)
  const path = decodeURIComponent(pathname.endsWith('/') ? pathname + 'index.html' : pathname).slice(1)
  if (path.startsWith('my-data') || path.split('/').some((x) => x.startsWith('.') || x.includes('\\'))) return json({}, 404)
  try {
    let body = await readFile(new URL(path, root))
    if (path === 'shared/config.js') body += '\nglobalThis.personalOS.server = true\n'
    return new Response(body, { headers: { 'content-type': (types[extname(path)] || 'application/octet-stream') + ';charset=utf-8', 'cache-control': 'no-store' } })
  } catch { return json({}, 404) }
}
createServer(async (req, res) => {
  const hosts = ['127.0.0.1:' + port, 'localhost:' + port], from = req.headers.origin
  // Refuse other websites, including ones that point their own name at this computer.
  if (!hosts.includes(req.headers.host) || from && !hosts.some((h) => from === 'http://' + h)) { res.writeHead(403); return res.end() }
  try {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const answer = await respond(new Request('http://' + req.headers.host + req.url, { method: req.method, headers: { 'content-type': req.headers['content-type'] || '' }, body: chunks.length ? Buffer.concat(chunks) : undefined }))
    res.writeHead(answer.status, Object.fromEntries(answer.headers))
    res.end(Buffer.from(await answer.arrayBuffer()))
  } catch (e) { console.error(e); res.writeHead(500); res.end() }
}).on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? 'Port ' + port + ' is busy. Set PORT to another number.' : e.message); process.exit(1) }).listen(port, '127.0.0.1', () => console.log('Personal OS   http://127.0.0.1:' + port + '\nAssistant     http://127.0.0.1:' + port + '/mcp'))

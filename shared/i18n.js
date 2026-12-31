// Chinese is the source language. In English, text is translated as it reaches the page.
;(() => {
  let saved
  try { saved = localStorage.getItem('lang') } catch {}
  const asked = new URLSearchParams(location.search).get('lang')
  const lang = ['en', 'zh'].includes(asked) ? asked : saved || (/^zh/i.test(navigator.language) ? 'zh' : 'en')
  if (asked) try { localStorage.setItem('lang', lang) } catch {}
  const english = lang === 'en'
  document.documentElement.lang = english ? 'en' : 'zh-CN'
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const words = globalThis.englishText || {}, cjk = /[\u3400-\u9fff]/, cache = new Map(), finished = new Set()
  const value = /[-−+]?(?:(?:CNY |USD )?[$¥])?\d[\d,.:/-]*%?|••••/g
  // Compound labels built from another label.
  const rules = [
    [/^(\d{4})年(\d+)月(\d+)日 ?(.*)$/, (_, y, m, d, w) => months[m - 1] + ' ' + d + ', ' + y + (w ? ' ' + t(w) : '')],
    [/^(\d+)月(\d+)日(.*)$/, (_, m, d, x) => months[m - 1] + ' ' + d + t(x)], [/^(\d+) 月 (\d+) 日$/, (_, m, d) => months[m - 1] + ' ' + d], [/^(\d+)月$/, (_, m) => months[m - 1]],
    [/^(\d{4})年$/, '$1'], [/^(\d+) 天$/, '$1d'], [/^(\d+)年$/, '$1 yr'],
    [/^编辑项目 (.+)$/, (_, x) => 'Edit ' + t(x)], [/^(.+) 更多操作$/, (_, x) => 'More for ' + t(x)], [/^(.+) 阶段目标$/, (_, x) => t(x) + ' goals'], [/^编辑层级 (.+)$/, (_, x) => 'Edit ' + t(x)],
    [/^(完成|置顶|选择|取消完成|显示|对比|切换|展开|收起|只看|完成待办|完成阅读|待办内容|阅读内容) ?(.+)$/, (_, v, x) => ({ 完成: 'Finish', 置顶: 'Pin', 选择: 'Select', 取消完成: 'Reopen', 显示: 'Show', 对比: 'vs.', 切换: 'Toggle', 展开: 'Expand', 收起: 'Collapse', 只看: 'Only', 完成待办: 'Finish to-do', 完成阅读: 'Finish reading', 待办内容: 'To-do', 阅读内容: 'Reading' })[v] + ' ' + t(x)],
    [/^(.+)列宽$/, (_, x) => t(x) + ' column width'], [/^(.+)管理$/, (_, x) => 'Manage ' + t(x)], [/^(.+) (计入净资产|未计入净资产)$/, (_, x, y) => t(x) + ' ' + t(y).toLowerCase()],
    [/^(.+?) 起始余额$/, (_, x) => t(x) + ' starting balance'], [/^截止 (.+)$/, 'due $1'], [/^至 (.+)$/, 'through $1'], [/^火灭了：(.+)$/, (_, x) => 'Fire out: ' + t(x)],
    [/^(\d[\d-]*) 至 (\d[\d-]*)(.*)$/, (_, a, b, x) => a + ' to ' + b + t(x)], [/^(\S+) 入住至 (\S+) 退房$/, 'Stay $1 to $2'], [/^入住至 (.+) 退房$/, 'Stay until $1'], [/^(\S+) (去程|返程)$/, (_, d, x) => d + ' ' + t(x)], [/^(.+?) (\d[\d-]*) 至 (\d[\d-]*) ?(.*)$/, (_, x, a, b, y) => t(x) + ' ' + a + ' to ' + b + (y ? ' ' + t(y) : '')], [/^删除 (#[^ ]+) 将解除 (\d+) 条日程记录的关联，并删除该标签的描述和链接。$/, 'Deleting $1 unlinks $2 events and removes its description and links.'], [/^(完成阅读|完成待办|待办内容|阅读内容)(\d+)$/, (_, v, n) => ({ 完成阅读: 'Finish reading ', 完成待办: 'Finish to-do ', 待办内容: 'To-do ', 阅读内容: 'Reading ' })[v] + n], [/^较(.+?) ([-+−]?[$¥\d•].*)$/, (_, x, v) => ({ 前日: 'since yesterday ', 起点: 'since start ', 上期: 'since last period ', 上月末: 'since last month ', 期初: 'since opening ' })[x] + v], [/^(\S+) 到期$/, 'Expires $1'], [/^随便刷 · (.+)$/, (_, x) => 'Swipe Away · ' + t(x)],
  ]
  const marks = { '，': ', ', '。': '. ', '；': '; ', '：': ': ', '、': ', ', '（': ' (', '）': ')', '「': '“', '」': '”', '！': '! ', '？': '? ' }
  const longest = Object.keys(words).filter(k => k.length > 1 && !k.includes('#')).sort((a, b) => b.length - a.length)
  function find(s) {
    if (words[s] !== undefined) return words[s]
    const held = [], key = s.replace(value, x => { held.push(x); return '#' })
    if (held.length && words[key] !== undefined) return words[key].replace(/#/g, () => held.shift() ?? '')
    for (const [test, out] of rules) if (test.test(s)) { const r = s.replace(test, out); if (r !== s && !cjk.test(r)) return r }
  }
  function t(raw) {
    const s = String(raw)
    // A leftover Chinese word must not send its own translation round again.
    if (!cjk.test(s) || finished.has(s)) return s
    if (cache.has(s)) return cache.get(s)
    const [, before, core, after] = s.match(/^(\s*)([\s\S]*?)(\s*)$/)
    let out = find(core)
    if (out === undefined) {
      // Punctuation left over from a joined sentence.
      const edge = core.match(/^([\s·，。、；：（）]*)([\s\S]*?)([\s·，、；：（）]*)$/)
      if (edge[2] && edge[2] !== core) { const inner = find(edge[2]), mark = x => x.replace(/[，。、；：（）]/g, c => marks[c]); if (inner !== undefined) out = mark(edge[1]) + inner + mark(edge[3]) }
    }
    if (out === undefined) {
      const lines = core.split(/(?<=[。])\s*(?=\S)/)
      if (lines.length > 1) out = lines.map(t).join(' ')
    }
    if (out === undefined) {
      // Translate piece by piece around separators, then word by word.
      const parts = core.split(/(\n|\s*[·|>←]\s*|\s{2,}|　+|[（）()：:。；，]|\+(?![$¥\d•])\s*|[＋‹›↗×▾▴↓↑✓☑☐📍⚙#]\s*|^\s*[–-]\s*)/)
      if (parts.length > 1) out = parts.map((p, i) => i % 2 ? marks[p] ?? p : cjk.test(p) ? t(p) : p).join('')
      else {
        out = core
        for (const k of longest) if (out.includes(k)) { out = out.split(k).join(' ' + words[k] + ' '); if (!cjk.test(out)) break }
        for (const c of new Set(out.match(/[\u3400-\u9fff]/g) || [])) if (words[c]) out = out.split(c).join(' ' + words[c] + ' ')
        // A whole phrase in one language reads better than a mix.
        out = cjk.test(out) ? core : out.replace(/ {2,}/g, ' ').trim()
      }
      out = out.replace(/ ([,.;:)])/g, '$1').replace(/([,;:]) {2,}/g, '$1 ').replace(/\. +$/, '.')
    }
    out = before + out + after
    if (cache.size > 6000) { cache.clear(); finished.clear() }
    cache.set(s, out)
    if (cjk.test(out)) finished.add(out)
    return out
  }
  // Sample data is translated before an app reads it, so edit forms match the page.
  const deep = x => typeof x === 'string' ? tagged(x) : Array.isArray(x) ? x.map(deep) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k.startsWith('tag:') ? 'tag:' + one(k.slice(4)) : k, deep(v)])) : x
  const one = s => { const m = s.match(/^([^\u3400-\u9fff]*)(.*)$/s); return m[1] + t(m[2]).replace(/\s+/g, '') }
  const tagged = s => s.split('\n').map(l => l.split(/(#[^\s#]+)/).map((p, i) => i % 2 ? '#' + one(p.slice(1)) : t(p)).join('')).join('\n')
  const i18n = globalThis.i18n = { lang, t: english ? t : String, data: english ? deep : x => x,
    toggle() { try { localStorage.setItem('lang', english ? 'zh' : 'en') } catch {} const u = new URL(location); u.searchParams.delete('lang'); u.hash === location.hash && u.href === location.href ? location.reload() : location.replace(u) } }
  const attributes = ['title', 'aria-label', 'placeholder', 'alt', 'aria-valuetext', 'data-full', 'data-short', 'data-col', 'label']
  // Writing an unchanged value would wake the observer again.
  const put = (el, a) => { const v = el.getAttribute(a); if (v && cjk.test(v)) { const w = t(v); if (w !== v) el.setAttribute(a, w) } }
  // One Chinese character can need a different English word depending on where it sits.
  const places = [['.yearWater small', { 年: '' }], ['.cal .days small, #repeatDays label', { 日: 'S' }], ['.trendDates', { 剩余: 'Rest' }], ['option', { 日: 'Day', 周: 'Week', 月: 'Month', 年: 'Year' }]]
  const inPlace = node => { for (const [where, map] of places) { const w = map[node.data.trim()]; if (w !== undefined && node.parentElement?.closest(where)) return w } return t(node.data) }
  function visit(node) {
    if (node.nodeType === 3) {
      if (cjk.test(node.data) && !/^(SCRIPT|STYLE|TEXTAREA)$/.test(node.parentNode?.nodeName) && !node.parentElement?.closest('[lang="zh-CN"]:not(html),[contenteditable]')) { const w = inPlace(node); if (w !== node.data) node.data = w }
      return
    }
    if (node.nodeType !== 1 || /^(SCRIPT|STYLE)$/.test(node.nodeName)) return
    for (const a of attributes) put(node, a)
    for (const child of node.childNodes) visit(child)
  }
  if (english) {
    new MutationObserver(list => { for (const m of list) if (m.type === 'childList') m.addedNodes.forEach(visit); else if (m.type === 'characterData') visit(m.target); else put(m.target, m.attributeName) })
      .observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: attributes })
    for (const name of ['alert', 'confirm']) { const real = window[name].bind(window); window[name] = text => real(t(text)) }
  }
  // The switch sits beside each app's own controls and returns after every redraw.
  const style = document.createElement('style')
  style.textContent = '.langSwitch{flex:none;min-width:34px;height:30px;padding:0 8px;border:1px solid #c9dbfa;border-radius:8px;background:#fff;color:#1c4fb8;font:600 13px/1 "Helvetica Neue",Lato,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;cursor:pointer}.langSwitch:hover{background:#edf3fc}#topBar .langSwitch{order:5;z-index:2}@media(max-width:820px){#app>.phoneTools .langSwitch,#topBar .langSwitch{width:36px;min-width:36px;height:30px;min-height:30px;padding:0;margin:0 2px;border:1px solid #c9dbfa;border-radius:9px;background:#fff;color:#1c4fb8;font-size:13px}#app>.phoneTools strong small{display:none!important}#app>.phoneTools strong{overflow:hidden;text-overflow:ellipsis}#app>.phoneTools button.scope{padding:0 10px}#topBar .wrap.row{flex-wrap:nowrap}#topBar #historyTools{display:none}}.langSwitch.front{position:absolute;right:0;top:44px;height:36px;padding:0 14px;border-radius:10px;font-size:15px}' +
    (english ? '@media(max-width:820px){#app .main .phoneCompare>summary{font-size:12.5px;letter-spacing:-.2px}}#app .main .cal .timebar select:not([aria-label="Jump to stage"]){min-width:86px}.dayMode #topBar .wrap.row:before{content:"Today"!important}.main .hiddenAmounts :is(.trendPlot,.cashGraph)::after{content:"Chart hidden"!important}@media(max-width:760px){.main .fixedList .assetRow .itemCost:before{content:"Cost"!important}.main .fixedList .assetRow .assetValue:before{content:"Value"!important}.main .worthTrend .trendHeader::after{content:"Tap for amounts, tap again for entries. Swipe to pan."!important}}#topBar #nav button,.rail .moneyNav button,.rail .moneySpecial button{padding-inline:9px!important}.main .accountGroup .bankStart small,.main .accountGroup .bankDelta small,.main .accountGroup .bankValue small{white-space:nowrap}' : '')
  // Settings from config.js: the name in the corner and the main color.
  const own = globalThis.personalOS || {}
  if (own.color) style.textContent += ':root{--blue:' + own.color + '!important;--timeline-blue:' + own.color + '!important}'
  style.textContent += '.ownName{font:750 19px/1 "Helvetica Neue",Lato,"Segoe UI",sans-serif;letter-spacing:-.6px;white-space:nowrap;color:var(--blue,#245edb)}header .ownName{font-size:26px}#topBar .ownName{font-size:19px}'
  // A custom color turns every blue to its hue. Strong blues also take its depth, so white text stays readable.
  const hsl = hex => { const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2; return [d ? (max === r ? (g - b) / d + 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 % 360 : 0, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l] }
  const recolor = css => css.replace(/#([\da-f]{6})([\da-f]{2})?(?![\da-f])/gi, (all, hex, alpha) => { const [h, s, l] = hsl(hex); return h < 200 || h > 234 || s < .3 ? all : 'hsl(' + hue + ' ' + Math.round(s * vivid * 100) + '% ' + (depth(l) * 100).toFixed(1) + '%' + (alpha ? ' / ' + (parseInt(alpha, 16) / 255).toFixed(2) : '') + ')' })
  let hue = 0, vivid = 1, ratio = 1
  const depth = l => { const own = Math.min(l * ratio, .6), mix = Math.min(1, Math.max(0, (l - .62) / .2)); return own * (1 - mix) + l * mix }
  function tint() {
    if (!/^#[\da-f]{6}$/i.test(own.color || '')) return
    const [h, s, l] = hsl(own.color.slice(1)); hue = Math.round(h); ratio = l / .5; vivid = Math.min(1, s / .72)
    for (const sheet of document.querySelectorAll('style')) if (sheet !== style) sheet.textContent = recolor(sheet.textContent)
    for (const link of document.querySelectorAll('link[rel=stylesheet]')) fetch(link.href).then(r => r.text()).then(css => { const copy = document.createElement('style'); copy.textContent = recolor(css); link.replaceWith(copy) })
  }
  function rename() {
    if (!own.name || own.name === 'WenruiOS') return
    for (const mark of document.querySelectorAll('svg.mark,#topBar .brand svg')) {
      const text = document.createElement('span')
      text.className = 'ownName'; text.textContent = own.name
      mark.replaceWith(text)
    }
    if (/Wenrui ?OS/.test(document.title)) document.title = document.title.replace(/Wenrui ?OS/, own.name)
  }
  document.head.append(style)
  function place() {
    const spot = document.querySelector('#topBar #textPrivacy') || document.querySelector('.phoneTools .balanceEye,.phoneTools .settingsButton') || document.querySelector('.railInner footer .save') || document.querySelector('header .wrap[data-front]')
    if (!spot || document.querySelector('.langSwitch')?.isConnected && (spot.parentNode.contains(document.querySelector('.langSwitch')) || spot.contains(document.querySelector('.langSwitch')))) return
    document.querySelectorAll('.langSwitch').forEach(x => x.remove())
    const b = document.createElement('button')
    b.type = 'button'; b.className = 'langSwitch'; b.textContent = english ? '中' : 'EN'
    b.setAttribute('aria-label', english ? 'Switch to Chinese' : '切换到英文'); b.title = b.getAttribute('aria-label')
    b.lang = 'zh-CN'; b.onclick = i18n.toggle
    if (spot.matches('[data-front]')) { b.classList.add('front'); spot.append(b) } else spot.before(b)
  }
  const ready = () => { if (english) { visit(document.head); visit(document.body) } const redraw = () => { rename(); place() }; tint(); redraw(); new MutationObserver(redraw).observe(document.body, { childList: true, subtree: true }) }
  document.body ? ready() : addEventListener('DOMContentLoaded', ready)
})()

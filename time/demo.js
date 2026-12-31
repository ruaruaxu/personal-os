// Every plan, person and trip here is invented. Edits stay in this tab and reset on reload.
;(() => {
  const { terms, local, plus, monday } = demoCalendar
  const today = local(), week = monday(today), at = n => plus(today, n)
  // A weekday counted from this Monday: on(1, 2) is Wednesday of next week.
  const on = (w, d) => plus(week, w * 7 + d)

  const rows = { 1: {}, 2: { G: '学业', H: '课内课程', I: '研究', L: '职业', AB: '爱好', AF: '日常' }, 3: {
    G: '学位', H: '课程', I: '读懂地球', J: '野火与房子', K: '给城市降温', L: '作品集', W: '会议', AB: '钢琴', AC: '网球', AD: '滑雪', AE: '乐队', AF: '日常' }, 4: {} }
  for (const n of [2, 3]) for (const k in rows[n]) rows[n][k] = { v: rows[n][k] }
  let row = 5
  const calendar = terms(today).map(t => {
    const header = row++, weeks = [], teaching = t.name.includes('学期')
    for (let a = t.a, n = 1; a <= t.b; a = plus(a, 7), n++) {
      rows[row] = { C: { v: teaching && n === 16 ? 'RRR' : teaching && n === 17 ? 'Finals' : String(n) } }
      weeks.push([row++, a, plus(a, 6), false])
    }
    return { name: t.name, year: t.year, header, weeks }
  })
  const plan = { type: 'personal-os-2026', source: 'demo', terms: calendar, sheets: [{ title: 'Demo', hidden: false, id: 'demo', rows, images: [], merges: [], hiddenCols: [], hiddenRows: [] }] }

  const items = {}
  let id = 0
  const add = (pid, title, start, end = start, x = {}) => { items['new' + id++] = { pid, title, start, end, priority: 'low', done: false, countdown: false, ddl: false, ...x } }
  const ddl = (priority, x = {}) => ({ ddl: true, countdown: true, priority, ...x })
  const weekly = day => ({ repeat: { mode: 'week', unit: 'week', step: 1, days: [day] } })
  add('G', '写研究计划', on(-1, 0), on(1, 4), { priority: 'medium' })
  add('G', '把研究讲给妈妈听', on(2, 6), on(2, 6))
  add('H', '统计作业三', on(0, 1), on(1, 0), ddl('medium'))
  add('H', '期末项目', on(2, 0), on(4, 4))
  add('I', '画一张看得懂的图', on(-1, 2), on(1, 3), ddl('high'))
  add('I', '给教程写开头', on(1, 4), on(2, 4))
  add('I', '投稿', on(3, 3), on(3, 3), ddl('high'))
  add('J', '再看一千张街景', on(0, 0), on(0, 6), { priority: 'medium' })
  add('J', '重跑模型', on(1, 0), on(2, 6))
  add('J', '开放数据集', on(5, 0), on(5, 4), ddl('low'))
  add('K', '量一量屋顶有多白', on(1, 0), on(4, 6))
  add('L', '重画作品集封面', on(-1, 0), on(0, 4), { priority: 'medium' })
  add('L', '冲洗新拍的胶片', on(1, 5), on(1, 5))
  add('L', '作品集上线', on(2, 4), on(2, 4), ddl('high'))
  add('W', '准备报告', on(3, 0), on(5, 2), ddl('medium'))
  add('AB', '钢琴课', on(0, 2), on(0, 2), weekly(2))
  add('AB', '肖邦《a 小调圆舞曲》不看谱', on(0, 0), on(2, 6))
  add('AB', '开始学《亚麻色头发的少女》', on(3, 0), on(6, 6))
  add('AC', '网球', on(0, 5), on(0, 5), weekly(5))
  add('AC', '发球进区率过六成', on(2, 0), on(2, 0), ddl('low'))
  add('AD', '太浩湖，第一条黑道', on(1, 5), on(1, 6), { priority: 'medium' })
  add('AD', '给雪板打蜡', on(1, 3), on(1, 3))
  add('AE', '找一个鼓手', on(1, 1), on(4, 0))
  add('AE', '排练第一首歌', on(4, 6), on(4, 6), ddl('low'))
  add('AF', '火锅局', on(0, 6), on(0, 6), { priority: 'medium' })
  add('AF', '重看《一一》', on(1, 6), on(1, 6))
  add('AF', '给家里打电话', on(0, 6), on(0, 6), weekly(6))
  const trip = on(7, 0)
  const place = (name, lat, lon, x) => ({ name, lat, lon, transport: '', hotel: '', checkIn: '', checkOut: '', outbound: '', inbound: '', ...x })
  add('', '回成都吃辣', trip, plus(trip, 6), { priority: 'none', place: place('成都', 30.5728, 104.0668, { transport: '靠窗的位子', hotel: '楼下就是火锅店', checkIn: trip, checkOut: plus(trip, 6), outbound: trip, inbound: plus(trip, 6) }) })
  add('', '海边拍日落', on(0, 5), on(0, 5), { priority: 'none' })

  const head = (title, priority, description) => ({ title, priority, description })
  const current = calendar.find(t => t.weeks[0][1] <= today && today <= t.weeks.at(-1)[2])
  const workspace = {
    tags: {}, rows: [], items, trips: [],
    notes: { pinned: {
      body: '雾是低处的云。\n\n电影让我们多活三辈子，网球再多活一辈子。',
      todos: [{ text: '把《a 小调圆舞曲》录下来', done: false }, { text: '换一根网球拍线', done: true }, { text: '问问谁会打鼓', done: false }],
      reading: [{ text: '《看不见的城市》', done: true }, { text: 'The Death and Life of Great American Cities', done: false }],
      routine: { periods: ['09:00–12:00', '14:00–17:00', '20:00–21:30'], goals: '上午写作，下午跑模型，晚上练琴。\n每周至少打一次网球，下雪就去山上。' },
    } },
    groupTitles: { 'work/主业': '工作', 'work/主业/课内课程': '学业' },
    placements: {}, order: {}, archived: {}, deletedProjects: {},
    goals: { [current.header + '-I']: '投出去，不留遗憾', [current.header + '-L']: '让人想看第二遍', [current.header + '-AB']: '不看谱弹完肖邦', [current.header + '-AC']: '反手不再靠运气', [current.header + '-AD']: '滑下第一条黑道', [current.header + '-AE']: '凑齐四个人' },
    projectHeaders: {
      G: head('学位', 'medium', '#PhD\n环境规划'), H: head('课程', 'low', '统计'),
      I: head('读懂地球', 'high', '让卫星影像开口说话\n#论文'), J: head('野火与房子', 'medium', '从街景看风险\n#论文'), K: head('给城市降温', 'low', '屋顶、墙和树\n#论文'),
      L: head('作品集', 'high', '建筑和照片\n#设计'), W: head('会议', 'low', '#在路上'),
      AB: head('钢琴', 'medium', '#🎹练琴'), AC: head('网球', 'medium', '#🎾上场'), AD: head('滑雪', 'low', '#🎿上山'), AE: head('乐队', 'low', '缺一个鼓手\n#🎸排练'), AF: head('日常', 'low', '#🌶️无辣不欢'),
    },
    projectPages: { AB: { notes: '', links: [] }, 'tag:🎹练琴': { notes: '二十二岁开始学，不算晚。', links: [] }, 'tag:🎾上场': { notes: '打不过就多跑两步。', links: [] } },
    documents: [
      { title: '这一年想做成的事', kind: 'text', rows: [], body: '## 工作\n- [x] 做一张自己满意的图\n- [ ] 把研究讲给不做研究的人听\n\n## 生活\n- [ ] 不看谱弹完《a 小调圆舞曲》\n- [ ] 滑下第一条黑道\n- [ ] 组一支乐队，哪怕只演一首歌\n\n先把少数几件事做好，再谈其他。' },
      { title: '练琴清单', kind: 'table', body: '从能弹的，到想弹的', rows: [['曲子', '状态', '下一步'], ['肖邦《a 小调圆舞曲》', '能弹', '不看谱'], ['德彪西《亚麻色头发的少女》', '想弹', '先练第一页'], ['李斯特《爱之梦》', '总有一天', '先别急']] },
      { title: '人生电影', kind: 'table', body: '每年看一百多部，这几部最常想起', rows: [['电影', '为什么'], ['《一一》', '把没看到的背面拍给我们看'], ['《指环王》', '再小的人也能走到最后'], ['《白日梦想家》', '合上电脑，出门去']] },
    ],
  }

  const event = (key, title, start, end = start, x = {}) => ({ key, title, start, end, notes: '', etag: 'demo', ...x })
  const google = { rolling: [], groups: {}, links: {}, lists: [], linked: true, configured: true, editable: false, calendarEditable: false, calendarThrough: at(400), updated: Date.now(), items: [
    event('gc:seminar', '和朋友双打', at(0)), event('gt:book', '还图书馆的书', at(1), at(1), { deadline: null }),
    event('gc:friend', '老同学来湾区', at(4), at(6)), event('gt:tax', '交报销单', at(8), at(8), { deadline: at(8) }) ] }

  google.items = globalThis.i18n?.data(google.items) || google.items

  // In-memory stand-in for the private site's server.
  const store = { workspace: { n: 1, data: globalThis.i18n?.data(workspace) || workspace, old: [] }, views: { n: 1, data: { zoom: 'fit', 'column.@notes': 176, ['goal.' + current.header]: true }, old: [] } }
  const revision = s => 'r' + s.n
  const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
  const keep = s => { const r = revision(s); if (!s.old.some(x => x.revision === r)) s.old.unshift({ revision: r, at: new Date().toISOString(), data: structuredClone(s.data) }); const { data, ...info } = s.old[0]; return info }
  // With keepEdits on in shared/config.js, plans stay in this browser.
  const shelf = globalThis.personalOS?.keepEdits ? 'personalos.time' : ''
  if (shelf) try { for (const [kind, data] of Object.entries(JSON.parse(localStorage.getItem(shelf)) || {})) store[kind].data = data } catch {}
  const save = (s, data) => {
    s.data = data; s.n++;
    if (shelf) localStorage.setItem(shelf, JSON.stringify({ workspace: store.workspace.data, views: store.views.data })); return reply({ revision: revision(s), backup: keep(s) }) }
  async function serve(url, init) {
    const path = url.pathname.slice(url.pathname.indexOf('/api/') + 5), body = init?.body ? JSON.parse(init.body) : null
    if (path === 'plan') return reply(plan)
    if (path === 'holidays') return reply({ items: [], missing: [] })
    if (path === 'google/status' || path === 'google/sync') return reply(google)
    if (path === 'personal/daily-summary') {
      const { summary } = await import('../money/summary.js')
      return reply(summary(url.searchParams.get('date'), url.searchParams.get('currency') || 'USD'))
    }
    const [, backups, kind, target] = path.match(/^(backups\/)?(workspace|views)(?:\/(\w+))?$/) || []
    const s = store[kind]
    if (!s) return reply({ error: 'demo' }, 403)
    if (!backups) return body ? body.revision === revision(s) ? save(s, body.data) : reply({}, 409) : reply({ revision: revision(s), data: s.data, backup: keep(s) })
    if (!target) return reply({ revision: revision(s), backup: keep(s), versions: s.old.map(({ data, ...x }) => x) })
    const selected = s.old.find(x => x.revision === target)
    return body ? save(s, structuredClone(selected.data)) : reply({ revision: revision(s), current: s.data, selected })
  }
  const network = window.fetch.bind(window)
  window.fetch = (input, init) => {
    const url = new URL(input, location.href)
    if (url.origin !== location.origin || !url.pathname.includes('/api/')) return network(input, init)
    // agent/server.mjs keeps the data in files instead.
    return globalThis.personalOS?.server ? network('api/' + url.pathname.split('/api/')[1] + url.search, init) : serve(url, init)
  }
})()

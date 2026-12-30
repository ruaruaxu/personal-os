// Every plan, person and trip here is invented. Edits stay in this tab and reset on reload.
;(() => {
  const { terms, local, plus, monday } = demoCalendar
  const today = local(), week = monday(today), at = n => plus(today, n)
  // A weekday counted from this Monday: on(1, 2) is Wednesday of next week.
  const on = (w, d) => plus(week, w * 7 + d)

  const rows = { 1: {}, 2: { G: '学业', H: '课内课程', I: '研究', L: '职业', AB: '兴趣', AE: '日常' }, 3: {
    G: '学位', H: '课程', I: '海雾预报', J: '树荫地图', K: '潮汐档案', L: '实习', W: '会议', AB: '陶艺', AC: '攀岩', AD: '旅行', AE: '家务' }, 4: {} }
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
  add('G', '资格考试提纲', on(-1, 0), on(1, 4), { priority: 'medium' })
  add('G', '提交委员会名单', on(2, 2), on(2, 2), ddl('medium'))
  add('G', '导师例会', on(0, 3), on(0, 3), weekly(3))
  add('H', '统计学习 · 作业三', on(0, 1), on(1, 0), ddl('medium'))
  add('H', '期末项目选题', on(2, 0), on(3, 4))
  add('H', '期末项目报告', on(4, 0), on(6, 4), { priority: 'medium' })
  add('I', '改完引言和图 2', on(-1, 2), on(1, 3), ddl('high'))
  add('I', '合作者审阅', on(1, 4), on(2, 4))
  add('I', '投稿', on(3, 3), on(3, 3), ddl('high'))
  add('J', '补采西区样本', on(0, 0), on(0, 6), { priority: 'medium' })
  add('J', '重跑树荫模型', on(1, 0), on(2, 6))
  add('J', '开放数据集 v1', on(5, 0), on(5, 4), ddl('low'))
  add('K', '整理 1960 年代手稿', on(1, 0), on(4, 6))
  add('L', '更新简历和作品集', on(-1, 0), on(0, 4), { priority: 'medium' })
  add('L', '模拟面试', on(1, 5), on(1, 5))
  add('L', '实习申请截止', on(2, 4), on(2, 4), ddl('high'))
  add('W', '会议摘要', on(3, 0), on(4, 2), ddl('medium'))
  add('AB', '拉坯课', on(0, 5), on(0, 5), weekly(5))
  add('AB', '取回第一只碗', on(1, 5), on(1, 5))
  add('AC', '抱石馆', on(0, 1), on(0, 1), weekly(1))
  add('AD', '订京都机票', at(3), at(3), { priority: 'medium' })
  add('AE', '续租客保险', on(2, 0), on(2, 0))
  add('AE', '换自行车刹车皮', on(0, 6), on(0, 6))
  const trip = on(7, 0)
  const place = (name, lat, lon, x) => ({ name, lat, lon, transport: '', hotel: '', checkIn: '', checkOut: '', outbound: '', inbound: '', ...x })
  add('', '京都赏樱', trip, plus(trip, 6), { priority: 'none', place: place('京都', 35.0116, 135.7681, { transport: '直飞大阪，转 Haruka', hotel: '鸭川边的町屋', checkIn: trip, checkOut: plus(trip, 6), outbound: trip, inbound: plus(trip, 6) }) })
  add('', '看日出跑步', on(0, 6), on(0, 6), { priority: 'none' })

  const head = (title, priority, description) => ({ title, priority, description })
  const current = calendar.find(t => t.weeks[0][1] <= today && today <= t.weeks.at(-1)[2])
  const workspace = {
    tags: {}, rows: [], items, trips: [],
    notes: { pinned: {
      body: '雾是低处的云。\n这句话可以当海雾那篇的开头。',
      todos: [{ text: '给图 2 换一套色盲友好配色', done: true }, { text: '问陶艺老师釉色配方', done: false }, { text: '整理书架最下面一层', done: false }],
      reading: [{ text: 'The Visual Display of Quantitative Information', done: false }, { text: '《看不见的城市》', done: true }],
      routine: { periods: ['09:00–12:00', '14:00–17:00', '19:30–21:00'], goals: '上午写作，下午跑实验，晚上留给阅读。\n每周留一个完全空白的下午。' },
    } },
    groupTitles: { 'work/主业': '工作', 'work/主业/课内课程': '学业' },
    placements: {}, order: {}, archived: {}, deletedProjects: {},
    goals: { [current.header + '-I']: '投出第一篇一作', [current.header + '-G']: '资格考试提纲定稿', [current.header + '-L']: '拿到三个面试', [current.header + '-AB']: '做一套能用的碗' },
    projectHeaders: {
      G: head('学位', 'medium', '资格考试准备中\n#PhD'), H: head('课程', 'low', '统计学习\n#课程'),
      I: head('海雾预报', 'high', '在写 / 一作\n#论文'), J: head('树荫地图', 'medium', '在做 / 一作\n#论文 #开放数据'), K: head('潮汐档案', 'low', '合作\n#论文'),
      L: head('暑期实习', 'high', '#求职'), W: head('会议', 'low', '#会议'),
      AB: head('陶艺', 'low', '#周末'), AC: head('攀岩', 'low', '#周末'), AD: head('旅行', 'low', '#在路上'), AE: head('日常', 'low', ''),
    },
    projectPages: { I: { notes: '', links: [{ name: '论文草稿', url: 'https://example.com/draft' }] }, 'tag:论文': { notes: '一年最多两篇，写到自己愿意再读一遍。', links: [] } },
    documents: [
      { title: '这一年想做成的事', kind: 'text', rows: [], body: '## 研究\n- [x] 建好海雾数据集\n- [ ] 投出第一篇一作\n\n## 生活\n- [ ] 做一套能用的碗\n- [ ] 爬完一条 V4\n\n先把少数几件事做好，再谈其他。' },
      { title: '论文投稿进度', kind: 'table', body: '每两周更新一次', rows: [['题目', '状态', '下一步'], ['海雾预报', '写作中', '改完图 2'], ['树荫地图', '实验中', '补采西区样本'], ['潮汐档案', '数据整理', '统一站点编号']] },
      { title: '京都七日', kind: 'table', body: '按步行距离排', rows: [['日期', '上午', '下午'], ['第一天', '鸭川散步', '出町柳'], ['第二天', '哲学之道', '南禅寺'], ['第三天', '伏见稻荷', '空白']] },
    ],
  }

  const event = (key, title, start, end = start, x = {}) => ({ key, title, start, end, notes: '', etag: 'demo', ...x })
  const google = { rolling: [], groups: {}, links: {}, lists: [], linked: true, configured: true, editable: false, calendarEditable: false, calendarThrough: at(400), updated: Date.now(), items: [
    event('gc:seminar', '系里午餐会', at(0)), event('gt:book', '还图书馆的书', at(1), at(1), { deadline: null }),
    event('gc:friend', '老朋友来访', at(4), at(6)), event('gt:tax', '交报销单', at(8), at(8), { deadline: at(8) }) ] }

  // In-memory stand-in for the private site's server.
  const store = { workspace: { n: 1, data: workspace, old: [] }, views: { n: 1, data: { zoom: 'fit', ['goal.' + current.header]: true }, old: [] } }
  const revision = s => 'r' + s.n
  const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
  const keep = s => { const r = revision(s); if (!s.old.some(x => x.revision === r)) s.old.unshift({ revision: r, at: new Date().toISOString(), data: structuredClone(s.data) }); const { data, ...info } = s.old[0]; return info }
  const save = (s, data) => { s.data = data; s.n++; return reply({ revision: revision(s), backup: keep(s) }) }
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
    return url.origin === location.origin && url.pathname.includes('/api/') ? serve(url, init) : network(input, init)
  }
})()

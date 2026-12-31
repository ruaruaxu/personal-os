import {wallet} from './wallet.js'
import {riskButton,riskList} from './risk.js'
import { maskBalances } from './privacy.js'
import { syncChecks } from './cards.js'
import { blank, changes, check, syncPurchases } from './model.js'
import { report, balanceReport, dailyWorth, convert } from './ledger.js'
import { demo, chartOfAccounts } from './demo.js'
import { accountForecast, addMonths, wealth, planning, forecastCard, cashDays, nextCash, fundsView, fixedSummary, assetBadge } from './wealth.js'
import { quick } from './quick.js'
import { accounts, fixedAssetIds } from './accounts.js'
import { investments, portfolio, activeBroker, resetInvestmentSpan } from './investments.js'
import { reports } from './reports.js'
import { books, ledgerScope, openAccountLedger, resetLedgerSort, editor, detail, insights, mobileRows, templatesPanel, loanLabels } from './books.js'
import { exchange, csv, download } from './exchange.js'
const $ = (q) => document.querySelector(q),
  app = $('#app'),
  dialog = $('#dialog')
const today = new Intl.DateTimeFormat('sv-SE').format(new Date())
const day = (s, n) => new Date(Date.parse(s) + 86400000 * n).toISOString().slice(0, 10)
const id = () => crypto.randomUUID(),
  esc = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x],
    )
const pages = {
  overview: '财务总览',
  tx: '交易流水',
  accounts: '账户管理',
  investments: '投资组合',
  assets: '固定资产',
  insurance: '保险管理',
  retirement: '养老测算',
  household: '家庭资产',
  budget: '预算目标',
  exchange: '设置与备份',
  wallet:'储值卡与权益', receivables:'应收应付款', payables:'应收应付款',
}
const icons = [
  'M20 8V6H5a2 2 0 0 1 0-4h13v4M3 4v14a3 3 0 0 0 3 3h15V7H5M21 11h-5a2.5 2.5 0 1 0 0 5h5M16 13.5h.1',
  'M3 7h18l-4-4 M21 17H3l4 4',
  'M4 5h15v3H4a2 2 0 0 1 0-4l12-2 M2 6v13a2 2 0 0 0 2 2h17V8 M21 12h-6v5h6',
  'M3 20V4 M3 20h18 M6 15l5-6 4 3 6-8 M16 4h5v5',
  'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10',
  'M12 2l9 4v5q0 7-9 11-9-4-9-11V6z M8 12l3 3 5-6',
  'M2 18h20 M5 18a7 7 0 0 1 14 0 M12 3v4 M3 7l3 3 M18 10l3-3 M6 22h12',
  'M2 21a7 7 0 0 1 14 0 M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M16 4q6 3 0 7 M17 15q5 1 5 6',
  'M21 12a9 9 0 1 1-9-9v9z M16 2v6h6q-1-5-6-6',
  'M10 2h4l.6 2.5 2 .9 2.3-1.3 2.9 4.8-2.1 1.7v2.8l2.1 1.7-2.9 4.8-2.3-1.3-2 .9L14 22h-4l-.6-2.5-2-.9-2.3 1.3-2.9-4.8 2.1-1.7v-2.8L2.2 8.9l2.9-4.8 2.3 1.3 2-.9z M15.4 12a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 0 1 6.8 0',
  'M3 5a9 3 0 1 0 18 0 9 3 0 1 0-18 0 M3 5v14a9 3 0 1 0 18 0V5 M3 12a9 3 0 1 0 18 0',
  'M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2z M9 8h6 M9 13h6',
  'M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2z M9 8h6 M9 13h6',
]
const icon = (k) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  icons[Object.keys(pages).indexOf(k)] +
  '"/></svg>'
const book = 'demo',
  base = '/api/' + book + '/'
let db = blank(),
  backup,
  saved = blank(),
  rev = 0,
  logs = [],
  sending = false,
  failure = '',
  conflict = false,
  planCurrency = '',
  hideBalances = false,
  undo = [],
  redo = [],
  timer,
  callbacks = [],
  pendingFiles = [],
  page = location.hash.startsWith('#draft=') ? 'tx' : location.hash.slice(1) || 'overview',
  currentBalance = true,
  period = 'month',
  from = today.slice(0, 8) + '01',
  to = today,
  currency = 'USD',
  member = 'me'
function toast(msg) {
  clearTimeout(timer)
  $('#toast').textContent = msg
  timer = setTimeout(() => ($('#toast').textContent = ''), 3800)
}
function button(label, fn, cls = '', pressed) {
  return (
    '<button type="button" class="' +
    cls +
    (pressed === undefined ? '' : '" aria-pressed="' + pressed) +
    '" data-cb="' +
    (callbacks.push(fn) - 1) +
    '">' +
    esc(label) +
    '</button>'
  )
}
function field(label, name, value = '', type = 'text', options = []) {
  const attr = ' name="' + esc(name) + '"'
  return (
    '<label>' +
    esc(label) +
    (type === 'select'
      ? '<select' +
        attr +
        '>' +
        options
          .map(
            ([a, b]) =>
              '<option value="' +
              esc(a) +
              '" ' +
              (String(a) === String(value) ? 'selected' : '') +
              '>' +
              esc(b) +
              '</option>',
          )
          .join('') +
        '</select>'
      : type === 'textarea'
        ? '<textarea' + attr + '>' + esc(value) + '</textarea>'
        : '<input type="' +
          type +
          '"' +
          attr +
          ' value="' +
          esc(value) +
          '" ' +
          (type === 'number' ? 'step="any"' : '') +
          '>') +
    '</label>'
  )
}
function attachment(label, name, prev = '') {
  return (
    '<label>' +
    esc(label) +
    (prev ? ' · 已关联' : '') +
    '<input type="file" data-file="' +
    esc(name) +
    '" data-prev="' +
    esc(prev) +
    '" accept="image/png,image/jpeg,application/pdf"></label>'
  )
}
async function upload(key, bytes) {
  const response = await fetch(base + 'file/' + key, { method: 'PUT', body: bytes })
  if (!response.ok) throw Error('附件保存失败，请重试')
}
function onBackdrop(event) {
  if (event.target !== dialog) return false
  const { left, top, right, bottom } = dialog.getBoundingClientRect()
  return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom
}
function modal(title, body, submit, label = '保存', dismissOutside = !submit) {
  let outside = false, dirty = false
  const dismiss = () => {
    if (dialog.querySelector('[type="submit"][data-busy]')) return
    if (!dirty || confirm('有尚未保存的修改，确定放弃并关闭吗？')) dialog.close()
  }
  dialog.oninput = event => {
    if (submit && event.target.type !== 'search' && !compactNav.matches) dirty = true
  }
  dialog.oncancel = event => {
    event.preventDefault()
    const more = dialog.querySelector('.txMore[open]')
    if (!more) return dismiss()
    more.open = false
    more.querySelector('summary').focus()
  }
  dialog.onpointerdown = (event) => { outside = (!compactNav.matches || dismissOutside) && onBackdrop(event) }
  dialog.onclick = (event) => {
    if (submit && !compactNav.matches && event.target.closest('[data-add],[data-move],[data-remove],.pickChips button,.tagChoices button,.newCategoryApply,.categoryChoice,#split,.line .remove')) dirty = true
    if (!event.target.closest('.txMore')) dialog.querySelector('.txMore[open]')?.removeAttribute('open')
    if (outside && onBackdrop(event)) dismiss()
    outside = false
  }
  dialog.innerHTML =
    '<form><header class="spread"><h2>' +
    esc(title) +
    '</h2><button type="button" class="x" aria-label="关闭">×</button></header>' +
    body +
    '<p class="error" role="alert"></p>' +
    (submit
      ? '<div class="row foot"><button type="button" class="cancel">取消</button><button type="submit" class="primary">' +
        esc(label) +
        '</button></div>'
      : '') +
    '</form>'
  const form = dialog.querySelector('form')
  const profile = form.querySelector(':scope > .accountProfile')
  if (profile) {
    const heading = form.querySelector('header h2')
    heading.replaceWith(profile)
    profile.querySelector('.bankBadge, .itemBadge, .cardArt').after(heading)
  }
  if (submit && form.querySelector('.accountTabs,[data-account-leave]')) {
    form.addEventListener('click', event => {
      if (!event.target.closest('.accountTabs button,[data-account-leave]')) return
      if (form.querySelector('[type="submit"][data-busy]') ||
          (dirty && !confirm('有尚未保存的修改，确定放弃并切换吗？'))) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    }, true)
  }
  form.querySelectorAll('.x,.cancel').forEach((b) => (b.onclick = dismiss))
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (!submit) return
    const values = Object.fromEntries(new FormData(form))
    const b = form.querySelector('[type=submit]')
    b.disabled = true
    b.dataset.busy = '1'
    try {
      for (let input of form.querySelectorAll('[data-file]')) {
        const file = input.files[0]
        values[input.dataset.file] = input.dataset.prev
        if (file) {
          if (file.size > 8388608 || !['image/png', 'image/jpeg', 'application/pdf'].includes(file.type))
            throw Error('仅支持 8 MB 以内的 PNG、JPEG 或 PDF')
          const key = id()
          await upload(key, file)
          pendingFiles.push({ id: key, name: file.name, size: file.size, type: file.type })
          values[input.dataset.file] = key
        }
      }
      if ((await submit(values, form, e.submitter)) !== false && form.isConnected) dialog.close()
    } catch (err) {
      const error = form.querySelector('.error')
      error.textContent = err.message
      error.scrollIntoView({block:'nearest'})
    } finally {
      b.disabled = false
      delete b.dataset.busy
      pendingFiles = []
    }
  }
  dialog.scrollTop = 0
  if (!dialog.open) dialog.showModal()
}
function table(head, rows, sorted) {
  const stack = ['insurance', 'investments', 'assets'].includes(page) && head.length >= 4
  return (
    '<div class="scroll"><table><thead><tr>' +
    head.map((s,i) => '<th'+(sorted?.index===i?' aria-sort="'+sorted.order+'"':'')+'>' + s + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows
      .map(
        (r) =>
          '<tr>' +
          r
            .map(
              (x, i) => (stack ? '<td data-col="' + esc(head[i] || '') + '">' : '<td>') + (x ?? '') + '</td>',
            )
            .join('') +
          '</tr>',
      )
      .join('') +
    '</tbody></table>' +
    (rows.length ? '' : '<p class="muted">没有符合条件的记录</p>') +
    '</div>'
  )
}
function money(n, c = currency) {
  return Number.isFinite(Number(n))
    ? new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: c === 'CNY' ? 'CNY' : 'USD',
        currencyDisplay: 'narrowSymbol',
      }).format(n)
    : '—'
}
const plots = []
const pct = n => (n * 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + '%'
const signedMoney = (n, c) => (compactNav.matches && n > 0 ? '+' : '') + money(n || 0, c)
const amountTone = n => n < 0 ? 'owed' : n > 0 ? 'creditBalance' : ''
function relative(base, value) {
  const delta = Math.round(value * 100) - Math.round(base * 100)
  if (base === 0) return '基数为零'
  if (base < 0) {
    if (value >= 0) return '缺口缩小 100%'
    return !delta ? '缺口持平' : '缺口' + (delta > 0 ? '缩小 ' : '扩大 ') + pct(Math.abs(delta / (base * 100)))
  }
  return (compactNav.matches && delta > 0 ? '+' : '') + pct(delta / (base * 100))
}
function changeText(base, value, c) {
  return signedMoney((Math.round(value * 100) - Math.round(base * 100)) / 100, c) + ' · ' + relative(base, value)
}
function axisDates(points) {
  const first = points[0].date, end = points.at(-1).date
  const span = (Date.parse(end) - Date.parse(first)) / 86400000
  const dates = [first]
  if (span<4) {
    for(let i=1;i<span;i++) dates.push(day(first,i))
  } else if (span >= 4 && span < 80) {
    for (let i = 1; i < 4; i++) dates.push(day(first, Math.round(span * i / 4)))
  } else if (span >= 80) {
    const step = span > 550 ? Math.ceil(span / 365 / 4) * 12 : span > 210 ? 3 : 1
    for (let date = monthMove(first.slice(0, 8) + '01', 1); date < end; date = monthMove(date, 1)) {
      if ((Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1) % step === 0) dates.push(date)
    }
  }
  if (end !== first) dates.push(end)
  const pos = d => span ? (Date.parse(d) - Date.parse(first)) / (86400000 * span) : 0.5
  const cross = first.slice(0, 4) !== end.slice(0, 4)
  return [...new Set(dates)].map((d) => {
    const x = pos(d), edge = d === first || d === end
    if (!edge && (x < .19 || x > .81)) return ''
    const label = span<4 ? d : span > 550 ? d.slice(0, 4) : span > 210 ? (edge && cross ? d.slice(0, 7) : Number(d.slice(5, 7)) + '月') :
      d.slice(5)
    return '<span style="left:' + x*100 + '%;transform:translateX(-' + (edge ? x*100 : 50) + '%)">' + esc(label) + '</span>'
  }).join('')
}
const fundSeries = [
  ['usd','expectedUsd','美元账户','#137f82'],
  ['cny','expectedCny','人民币账户','#9460c1'],
  ['value','expected','合计','#205cd1']
]
// One day has no line segment. Mark the non-total balances at their actual height.
function singleDayMarks(points,y,series) {
  if (points.length!==1) return ''
  const p=points[0]
  return series.filter(([key])=>key!=='value' && p[key]!=null).map(([key,color])=>
    '<i class="endDot singlePoint '+key+'" style="left:'+p.x+'%;top:'+y(p[key])+'%;background:'+color+'"></i>').join('')
}
// Break the line wherever a conversion is missing.
function timeLine(data, y, key, ink, after) {
  let actual='', forecast='', prev=''
  for(const p of data) {
    if(p[key]==null) { prev=''; continue }
    const point=p.x+','+y(p[key])
    if(p.date>today) {
      forecast+=prev ? (forecast ? '' : ' M'+prev)+(after?' H'+p.x+' V'+y(p[key]):' L'+point) : ' M'+point
    } else {
      actual+=(prev?' L':' M')+point
      if(after && p.date===today && p[after]!=null) forecast=' M'+point+' V'+y(p[after])
    }
    prev=point
  }
  const stroke=(path,dash)=>path?'<path class="trendStroke '+key+'" stroke="'+ink+'"'+
    (dash?' stroke-dasharray="6 5"':'')+' d="'+path.trim()+'"/>':''
  return stroke(actual,false)+stroke(forecast,true)
}
function chart(points, c = currency, opts = {}) {
  if (!points.length) return '<p class="muted">暂无数据</p>'
  const { worth, investment, label = '预计余额' } = opts
  const values = opts.dual ? [0, ...points.flatMap(p=>[p.value,p.usd,p.cny,p.expected,p.expectedUsd,p.expectedCny]).filter(v=>v!=null)]
    : points.flatMap(p => p.compare == null ? [p.value] : [p.value, p.compare])
  let hi = Math.max(...values), lo = Math.min(...values)
  if (investment || lo === hi) { hi = Math.max(0, hi); lo = Math.min(0, lo) }
  const raw = (hi - lo || 1) / 4
  const unit = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(investment ? 0.0001 : 0.01, [1, 2, 2.5, 5, 10].find(n => n * unit >= raw) * unit)
  const bottom = Math.floor(lo / step), top = Math.ceil(hi / step) || (bottom ? 0 : 1)
  const start = Date.parse(points[0].date), span = Date.parse(points.at(-1).date) - start
  const y = v => 100 * (top - v / step) / (top - bottom)
  const xy = points.map(p => ({ ...p, x: span ? 100 * (Date.parse(p.date) - start) / span : 50, y: y(p.value ?? p.usd ?? p.cny) }))
  const id = plots.push({ points: xy, c, label, ...opts }) - 1
  const ticks = Array.from({ length: top - bottom + 1 }, (_, i) => {
    const n = top - i, v = step * n
    const label = investment ? pct(v) : v.toLocaleString('en-US', { maximumFractionDigits: 2 })
    return '<span class="' + (n ? '' : 'baseline') + '" style="top:' + y(v) + '%"><small>' + label + '</small></span>'
  }).join('')
  const path = xy.map(p => p.x + ',' + p.y).join(' L')
  let drawing, flags='', legend=''
  if (opts.dual) {
    const now=xy.find(p=>p.date===today)
    drawing=fundSeries.map(([key,after,,ink])=>timeLine(xy,y,key,ink,after)).join('')
    if(now) flags='<div class="todayFlag" style="left:'+now.x+'%"><b>今天</b></div>'
    flags+=singleDayMarks(xy,y,fundSeries.map(([key,,,color])=>[key,color]))
    legend='<div class="fundLegend">'+[fundSeries[2],fundSeries[0],fundSeries[1]].map(([,,name,color])=>
      '<span><i style="background:'+color+'"></i>'+name+'</span>').join('')+
      '<span>显示币种 '+c+'</span><span class="fundKey">'+(points[0].date>today?'预测余额':points.at(-1).date>today?'实线为实际　虚线为预测':'实际余额')+'</span></div>'
  } else {
    drawing='<path d="M' + path + ' V100 H' + xy[0].x + ' Z" fill="url(#wash' + id + ')"/>' +
      timeLine(xy,y,'compare','#b47f39') + timeLine(xy,y,'value','#2865d9')
    if(xy.at(-1).date>today)
      legend='<small class="muted">虚线为预测</small>'
  }
  return legend+'<div class="trendFrame"><div class="trendPlot" data-plot="' + id +
    '" role="slider" tabindex="0" aria-label="' + esc(label) + '" aria-valuemin="0" aria-valuemax="' +
    (points.length-1) + '" aria-valuenow="' + (points.length-1) + '">' + ticks +
    '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs>' +
    '<linearGradient id="wash' + id + '" x2="0" y2="1"><stop stop-color="#316fe3" stop-opacity=".18"/>' +
    '<stop offset="1" stop-color="#316fe3" stop-opacity=".01"/></linearGradient></defs>' +
    drawing + '</svg>' + flags +
    (xy.at(-1).value==null?'':'<i class="endDot" style="left:' + xy.at(-1).x + '%;top:' + xy.at(-1).y + '%"></i>') +
    '<div class="trendDates">' + axisDates(points) + '</div></div></div>'
}
function groupedTrend(days,unit,stages) {
  if(unit==='day') return days
  const periods=[]
  for(const p of days) {
    const stage=unit==='stage' && stages.find(s=>s.a<=p.date && p.date<=s.b)
    const key=unit==='year'?p.date.slice(0,4):unit==='month'?p.date.slice(0,7):unit==='week'?beginning(p.date):stage?.a
    let m=periods.at(-1)
    if (!m || m.key!==key || (m.date<=today && p.date>today)) {
      m={key, from:p.date, title:unit==='stage'?(stage?.name || '未划分阶段'):'', income:0,expense:0}
      periods.push(m)
    }
    m.date=p.date
    m.assets=p.assets
    m.liabilities=p.liabilities
    m.value=p.value
    m.income=(Math.round(m.income*100)+Math.round(p.income*100))/100
    m.expense=(Math.round(m.expense*100)+Math.round(p.expense*100))/100
  }
  return periods
}
const flowBars=[['income','收入','var(--income)'],['expense','支出','var(--expense)']]
const balanceLines=[['assets','资产','var(--income)'],['debt','负债','var(--expense)'],['value','净资产','#365dce']]
const allTrendKeys=[...flowBars,...balanceLines].map(([key])=>key)
let visibleSeries=new Set(allTrendKeys)
const ledgerKeys=new Set(['income','expense','value'])
const compactNav = matchMedia('(max-width: 820px)')
let ledgerWindow,ledgerFocus,ledgerFolded=compactNav.matches
function resetLedgerWindow(){
  ledgerWindow=ledgerFocus=null
}
function ledgerChart(u,match,matchPast){
  const units={day:30,week:12,month:12,year:5,stage:6}
  const unit=units[period]?period:period==='all'?'year':'day'
  const asOf=to
  const start=units[period]?recentStart('recent-'+unit+'-'+units[unit],asOf)||from:from
  const end=asOf===today && period!=='custom'?trendForecastEnd(unit):asOf
  const base={start,end}
  const range={...base,...ledgerWindow,asOf,ledger:true,base}
  range.projected=range.end>today
  const collapse=button(ledgerFolded?'展开':'收起',()=>{ledgerFolded=!ledgerFolded;render()},'link')
  const title='<section class="panel ledgerTrend"><div class="spread"><h2>收支趋势</h2>'
  const focus=ledgerFocus?'<div class="flowFocus">'+button('查看 '+ledgerFocus.from+' 至 '+ledgerFocus.to+' 的流水　×',()=>{ledgerFocus=null;render()},'txTag')+'</div>':''
  if(ledgerFolded&&!ledgerFocus) return title+collapse+'</div></section>'
  // Only the virtual forecast rows need separate read-only detail.
  function history(first,last){
    const data=last>today?accountForecast(db,today,last,member,includeBudget):db
    const tx=new Map(data.tx.map(t=>[t.id,t]))
    const accounts=new Map(data.accounts.map(a=>[a.id,a]))
    const days=new Map()
    for(let date=first;date<=last;date=day(date,1)) days.set(date,{date,income:0,expense:0,plans:[]})
    for(const {id,amounts} of report(data,{from:first,to:last,currency,member}).journal){
      const t=tx.get(id)
      if(t.settlement||id.startsWith('opening-')||!match(t,accounts)) continue
      const p=days.get(t.date)
      let inc=0,out=0
      t.lines.forEach((l,i)=>{
        const type=accounts.get(l.account).type
        if(type==='income') inc-=amounts[i]
        if(type==='expense') out+=amounts[i]
      })
      p.income+=inc
      p.expense+=out
      if(t.projected && (inc||out)) p.plans.push([t.memo,inc-out])
    }
    for(const t of u.past){
      const p=days.get(t.date)
      if(!p||t.currency!==currency||!matchPast(t))continue
      if(['收入','返现','奖励'].includes(t.type))p.income+=t.amount
      if(['支出','退款','利息','手续费'].includes(t.type))p.expense-=t.amount
    }
    return [...days.values()]
  }
  range.history=history
  range.group=days=>groupedTrend(days,unit,timeline.stages).map(p=>({...p,value:Math.round((p.income-p.expense)*100)/100}))
  const rows=history(range.start,range.end)
  let forecast=''
  if(ledgerFocus && ledgerFocus.to>today){
    const scope=ledgerFocus.from>=range.start && ledgerFocus.to<=range.end?rows:history(ledgerFocus.from,ledgerFocus.to)
    forecast=scope.filter(p=>p.date>=ledgerFocus.from&&p.date<=ledgerFocus.to).flatMap(p=>p.plans.map(([memo,n])=>
      '<div class="planned"><span>'+esc(memo)+'</span><small>'+p.date+' · 预计　'+money(n)+'</small></div>')).join('')
  }
  const tools='<div class="zoomTools"><button data-zoom="out" aria-label="缩小趋势">−</button><button data-zoom="in" aria-label="放大趋势">+</button><button data-zoom="reset">重置</button></div>'
  return title+(ledgerFolded?'':'<small class="chartPeriod">'+range.start+' 至 '+range.end+'</small>'+tools)+collapse+'</div>'+
    (ledgerFolded?'':combinedTrend(range.group(rows),currency,0,unit,range)+
      '<small class="muted">'+(range.projected?'浅色柱和虚线为预计。':'')+(compactNav.matches?'点按查看金额，再点同一期看明细。左右滑动平移。':'点击查看该期流水，左右拖动平移，上下拖动缩放。')+'</small>')+'</section>'+focus+forecast
}
function combinedTrend(points,c,previous,unit,range,index=plots.length) {
  if (!points.length) return '<p>暂无数据</p>'
  // Both axes share tick positions and zero, with independent currency increments.
  function bounds(items) {
    const values=series.flatMap(p=>items.map(([key])=>amount(p,key)))
    return {up:Math.max(0,...values),down:-Math.min(0,...values)}
  }
  function step({up,down},above=top) {
    const raw=Math.max(up/(above||1),down/(4-above||1),.01)
    const unit=10**Math.floor(Math.log10(raw))
    return [1,2,2.5,5,10].find(v=>v*unit>=raw)*unit
  }
  const enabled=range.ledger?ledgerKeys:visibleSeries
  const linesAvailable=range.ledger?[['value','结余','#2756dc']]:balanceLines
  const active=linesAvailable.filter(([key])=>enabled.has(key))
  const flows=flowBars.filter(([key])=>enabled.has(key))
  const net=enabled.has('value')
  const series=points.map(p=>({...p,debt:-p.liabilities || 0}))
  const amount=(p,key)=>key==='expense' && range.ledger ? -p.expense : p[key]
  const keys=[...enabled]
  const left=bounds(active), right=bounds(flows)
  const up=Math.max(left.up,right.up), down=Math.max(left.down,right.down)
  // Give each side of zero the share of the plot its values need.
  const cost=n=>range.ledger?step({up,down},n):step(left,n)*step(right,n)
  const top=!down?4:!up?0:[2,3,1].reduce((best,n)=>cost(n)<cost(best)?n:best)
  const balanceStep=range.ledger?step({up,down}):step(left), flowStep=range.ledger?balanceStep:step(right)
  const zero=top*25
  const y=v=>zero-25*v/balanceStep
  const side=(n,cls)=>'<small class="'+cls+'">'+n.toLocaleString('en-US',{maximumFractionDigits:2})+'</small>'
  const ticks=Array.from({length:5},(_,i)=>{
    const n=top-i
    return '<span class="'+(n?'':'baseline')+'" style="top:'+i*25+'%">'+
      (range.ledger||left.up||left.down?side(n*balanceStep,'balanceScale'):'')+(!range.ledger&&(right.up||right.down)?side(n*flowStep,'flowScale'):'')+'</span>'
  }).join('')
  const slot=100/points.length, width=Math.min(4,slot*.31)
  const xy=series.map((p,i)=>({...p,x:(i+.5)*slot,y:net?y(p.value):50}))
  const barAt=(p,k,i)=>({x:p.x+(flows.length===1?0:i?.56:-.56)*width,y:zero-25*amount(p,k)/flowStep})
  plots[index]={points:xy,c,worth:true,combined:true,unit,previous,member,range,label:'期末净资产',
    active,flows,barAt,width,zero,y,visibleSeries:enabled}
  const bars=xy.map((p,dateIndex)=>flows.map(([k],i)=>{
    const {x,y}=barAt(p,k,i), base=zero
    return '<rect data-bar="'+k+'" data-index="'+dateIndex+'" x="'+(x-width/2)+'" y="'+Math.min(base,y)+'" width="'+width+'" height="'+Math.abs(base-y)+'" fill="var(--'+k+')" opacity="'+(range.projected && p.date>today?'.34':'.78')+'"/>'
  }).join('')).join('')
  const fills=active.map(([key,,color])=>{
    if (key==='value' || xy.length<2) return ''
    const heights=xy.map(p=>y(p[key]))
    const high=Math.min(zero,...heights), low=Math.max(zero,...heights)
    if (high===low) return ''
    const id='balanceShade'+index+key
    const stop=(offset,opacity)=>'<stop offset="'+offset+'" stop-color="'+color+'" stop-opacity="'+opacity+'"/>'
    const gradient='<defs><linearGradient id="'+id+'" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="'+high+'" y2="'+low+'">'+
      stop(0,high===zero?0:.12)+stop((zero-high)/(low-high),0)+stop(1,low===zero?0:.12)+'</linearGradient></defs>'
    const area=(rows,opacity)=>rows.length<2?'':'<path class="balanceArea '+key+'" fill="url(#'+id+')" opacity="'+opacity+
      '" d="M'+rows[0].x+','+zero+rows.map(p=>' L'+p.x+','+y(p[key])).join('')+' L'+rows.at(-1).x+','+zero+' Z"/>'
    const future=xy.findIndex(p=>p.date>today)
    return gradient+(future<0?area(xy,1):area(xy.slice(0,future),1)+area(xy.slice(Math.max(0,future-1)),.45))
  }).join('')
  const lines=active.map(([key,,color])=>timeLine(xy,y,key,color)).join('')
  const toggles=items=>items.map(([key,text,color])=>'<button type="button" data-series="'+key+'" aria-pressed="'+enabled.has(key)+
    '" title="切换'+text+'" style="--line-color:'+color+'"><i></i>'+text+'</button>').join('')
  const now=range.projected && xy.find(p=>p.date===today)
  const divider=now ? '<i class="projectToday" style="left:'+now.x+'%"><b>今天</b></i>' : ''
  const compare=range.compare
  let guide=''
  if (compare && compare>=range.start && compare<=range.end) {
    const i=xy.findIndex(p=>p.date>=compare), p=xy[i]
    const prior=i?xy[i-1].date:day(range.start,-1)
    const fraction=(Date.parse(p.date)-Date.parse(compare))/(Date.parse(p.date)-Date.parse(prior))
    const x=p.x-fraction*(i?p.x-xy[i-1].x:p.x)
    const label=(compare.slice(0,4)===range.asOf?.slice(0,4)?compare.slice(5):compare).replaceAll('-','/')
    guide='<i class="compareGuide" style="left:'+x+'%"><b>对比 '+label+'</b></i>'
  }
  const markers=singleDayMarks(xy,y,active.map(([key,,color])=>[key,color]))
  const content=keys.length?ticks+'<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">'+fills+bars+
    lines+'</svg>'+divider+guide+markers+
    (net?'<i class="endDot netEnd" style="left:'+xy.at(-1).x+'%;top:'+xy.at(-1).y+'%"></i>':''):
    '<div class="emptyTrend" role="status">点击上方图例，恢复显示</div>'
  return '<div class="comboWrap"><div class="comboLegend">'+
    '<div class="lineChoices" role="group" aria-label="'+(range.ledger?'结余折线':'左轴余额折线')+'">'+toggles(linesAvailable)+'</div>'+
    '<div class="lineChoices flowChoices" role="group" aria-label="收支柱形">'+toggles(flowBars)+'</div></div>'+
    '<div class="trendFrame"><div class="trendPlot comboPlot'+(range.projected?' projected':'')+'" role="slider" tabindex="0" aria-label="'+(range.ledger?'收支与结余':'净资产与收支')+'" aria-valuemin="0" aria-valuemax="'+(xy.length-1)+'" aria-valuenow="'+(xy.length-1)+'" data-plot="'+index+'">'+
    content+'<div class="trendDates"></div></div></div></div>'
}
function labelTrend(el) {
  const {points,unit,range}=plots[el.dataset.plot]
  const axis=el.querySelector('.trendDates'), width=axis.clientWidth
  if (!width) return
  const slot=width/points.length, cross=range.start.slice(0,4)!==range.end.slice(0,4)
  const probe=document.createElement('span')
  axis.replaceChildren(probe)
  const pen=document.createElement('canvas').getContext('2d')
  pen.font=getComputedStyle(probe).font
  const measure=text=>Math.ceil(pen.measureText(text).width)
  const long=slot>=measure(today)+10
  const currentKey=range.ledger && points.find(q=>q.date===today)?.key
  const labels=points.map(p=>{
    const date=unit==='week'?p.from:p.date, year=date.slice(0,4)
    let text=long ? date : date.slice(5)
    if (unit==='month') text=Number(date.slice(5,7))+'月'
    if (unit==='year') text=year
    if (unit==='stage') text=p.title.length>8?p.title.slice(0,7)+'…':p.title
    if (p.date===today && range.projected && unit!=='day' && !range.ledger) text='今天'
    if(range.ledger && unit!=='day' && p.from>today && currentKey && p.key===currentKey) text='剩余'
    return {x:p.x,year,text}
  })
  const yearBelow=unit!=='year' && cross && (!long || unit==='month' || unit==='stage')
  const names=new Set(labels.map(p=>p.text))
  const widest=Math.max(...Array.from(names,measure),yearBelow?measure(today.slice(0,4)):0)
  const last=labels.length-1, step=Math.ceil((widest+7)/slot)
  const intervals=Math.max(1,Math.floor(last/step))
  const visible=last<=intervals?labels:Array.from({length:intervals+1},(_,i)=>labels[Math.round(last*i/intervals)])
  axis.innerHTML=visible.map((p,i)=>'<span style="left:'+p.x+'%">'+esc(p.text)+
    (yearBelow && p.year!==visible[i-1]?.year?'<em>'+p.year+'</em>':'')+'</span>').join('')
}
function pointRows(plot, i) {
  const {points, c, investment, benchmark, label, worth, previous, cash} = plot
  const p = points[i], prev = i ? points[i-1].value : previous
  if(plot.range?.ledger) return [['结余',p.value,'value'],['收入',p.income,'income'],['支出',-p.expense||0,'expense']]
    .filter(([,n,k])=>ledgerKeys.has(k)).map(([label,n,k])=>[label,money(n,c),n,k])
  if (investment) return [['持仓市值',money(p.amount,c)], ['组合回报',pct(p.value)],
    ...(benchmark ? [[benchmark, p.compare == null ? '缺同期点位' : pct(p.compare)]] : [])]
  if (plot.dual) {
    const format=v=>v==null?'缺少汇率':money(v,c)
    const rows=[[p.forecast?'预计合计':'实际合计',format(p.value),p.value]]
    for(const [code,name] of [['USD','美元账户'],['CNY','人民币账户']]) {
      const converted=p[code.toLowerCase()]
      rows.push([name,money(p[code],code)+(code===c?'':' · '+format(converted)),p[code]])
    }
    if(p.expected!==undefined) rows.push(['今天计划后',format(p.expected),p.expected])
    if(prev!=null && p.value!=null) rows.push(['较前日',changeText(prev,p.value,c),p.value-prev])
    return rows
  }
  const net=!plot.combined || visibleSeries.has('value')
  const rows = net?[[plot.range?.projected && p.date>today?'预计净资产':p.forecast?'预计余额':label, money(p.value, c),p.value,'value']]:[]
  if (net && p.expected!=null && p.expected!==p.value) rows.push(['今天计划后',money(p.expected,c),p.expected])
  if (worth) {
    const debt=plot.combined?p.debt:p.liabilities
    if (!plot.combined || visibleSeries.has('assets')) rows.push(['资产',money(p.assets,c),p.assets,'assets'])
    if (!plot.combined || visibleSeries.has('debt')) rows.push(['负债',money(debt,c),debt,'debt'])
  }
  if (plot.combined) {
    const profit=(Math.round(p.income*100)-Math.round(p.expense*100))/100
    if (visibleSeries.has('income')) rows.push(['收入',money(p.income,c),p.income,'income'])
    if (visibleSeries.has('expense')) rows.push(['支出',money(-p.expense||0,c),-p.expense,'expense'])
    if (visibleSeries.has('income') && visibleSeries.has('expense')) rows.push(['结余',money(profit,c),profit])
  }
  if (net && prev != null) rows.push([p.from ? '较期初' : worth || cash ? '较前日' : '较上期',changeText(prev,p.value,c),p.value-prev])
  const base=plot.combined && previous!=null?previous:points[0].value
  if (net && (i || (worth && !plot.combined))) rows.push(['较起点',changeText(base,p.value,c),p.value-base])
  if (cash && p.low != null && p.low < p.value) rows.push(['当日最低',money(p.low,c),p.low])
  return rows
}
function rowList(rows,hit) {
  return rows.map(([name, value, amount,key]) => (hit && key===hit.key ?
    '<div class="pickedStat" style="--picked:'+hit.color+'"><span>' : '<div><span>') + esc(name) + '</span><b class="' +
    (compactNav.matches ? '' : amountTone(amount)) + '">' + esc(value) + '</b></div>').join('')
}
function openPoint(plot, index, hit) {
  const {points, c, worth, cash, member: owner} = plot
  const p = points[index]
  if(plot.range?.ledger){
    ledgerFocus={from:p.from||p.date,to:p.date}
    render()
    return
  }
  if (plot.range?.projected && p.date>today) return modal((p.from?p.from+' 至 ':'')+p.date+' · 预测','<div class="trendStats estimatedPoint">'+rowList(pointRows(plot,index),hit)+'</div>')
  let body = '<div class="trendStats">' + rowList(pointRows(plot,index),hit) + '</div>'
  if (worth) {
    const r = report(db, {from:p.from||p.date, to:p.date, currency:c, member:owner})
    const accountIds = new Set(db.accounts.filter(a => ['asset','liability'].includes(a.type) && !plot.range?.excludedAssets?.has(a.id)).map(a => a.id))
    const transactions = new Map(db.tx.filter(t => t.date >= (p.from||p.date) && t.date<=p.date).map(t => [t.id,t]))
    const entries = []
    let sum = 0
    for (const {id,amounts} of r.journal) {
      const t = transactions.get(id)
      const change = t.lines.reduce((v,l,i) => v + (accountIds.has(l.account) ? Math.round(amounts[i]*100) : 0),0)
      if (!change) continue
      sum += change
      entries.push(button((p.from?t.date.slice(5)+'　':'')+(t.memo || '交易') + '　' + signedMoney(change/100,c), () => detail(options(),id),'link trendEntry'))
    }
    const prev = index ? points[index-1].value : plot.previous
    const rest = prev == null ? 0 : Math.round((p.value - prev)*100) - sum
    if (rest) entries.push('<p>汇率变动及折算尾差　' + signedMoney(rest/100,c) + '</p>')
    body += '<h3>'+(p.from?'期间':'当日')+'净资产变动</h3>' + (entries.join('') || '<p>没有影响净资产的交易。</p>')
  } else if (cash) {
    body += '<div class="trendStats">' + (p.entries.length ? rowList(p.entries.map(r => [(plot.projection?(r.installment?'预计分期 · ':r.pending?'待确认 · ':r.plan||r.budget?'预计 · ':p.forecast?'已入账 · ':'实际 · '):'')+(r.plan?.name || r.posted),signedMoney(r.value/100,plot.dual?r.currency:c)])) : '当天没有收付安排。') + '</div>'
  }
  modal((p.title?p.title+' · ':'')+(p.from?p.from+' 至 ':'')+p.date + ' · ' + c,body)
}
function cashPlot(svg, {today,end,start,rows,x,y}) {
  let balance = start, cursor = 0
  const points = []
  for (let date = today; date <= end; date = day(date, 1)) {
    const entries = []
    let low = balance
    while (rows[cursor]?.date === date) {
      const r = rows[cursor++]
      entries.push(r)
      balance = r.balance
      low = Math.min(low, balance)
    }
    points.push({date, value:balance/100, low:low/100, entries, x:100*x(date)/560, y:100*y(balance)/136})
  }
  const id = plots.push({points,c:planCurrency || currency,cash:true,label:'预计余额'})-1
  return '<div class="trendPlot cashPlot" role="slider" tabindex="0" aria-label="预计余额" aria-valuemin="0" aria-valuemax="' +
    (points.length-1) + '" aria-valuenow="' + (points.length-1) + '" data-plot="' + id + '">' + svg + '</div>'
}
const tip = document.createElement('div')
tip.className = 'trendTip trendStats'
tip.hidden = true
tip.setAttribute('aria-hidden','true')
document.body.append(tip)
function hideTrend() {
  tip.hidden = true
  $('.trendPlot.tracking')?.classList.remove('tracking')
}
window.addEventListener('scroll', hideTrend, true)
window.addEventListener('resize', hideTrend)
document.addEventListener('pointerdown', e => { if (!e.target.closest('.trendPlot')) hideTrend() })
// Preview in the chart while dragging. Update all account reports when the gesture ends.
const trendSize=new ResizeObserver(entries=>{
  for(const {target} of entries) if(target.isConnected) labelTrend(target)
})
function openCashDay(points,c,index) {
  openPoint({points,c,cash:true,projection:true,dual:true},index)
}
function trendZoom(el, original, refresh, suppressClick) {
  const hero = el.closest('.hero,.ledgerTrend'), tools = hero.querySelector('.zoomTools')
  const dates = hero.querySelector('.chartPeriod')
  const range=original.range, base=range.base || chartWindow?.base || range
  const historyStart=range.first ?? firstHistoryDate()
  const earliest=[historyStart,range.start,base.start].sort()[0]
  const days=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000
  const latest=range.ledger?addMonths(today,36):trendEnd()
  const size=days(earliest,latest)+1
  let first=days(earliest,range.start), count=days(range.start,range.end)+1
  const cash=hero.querySelector('.cashWindow')
  let drag,history,cashHistory,preview=range
  const fit = (n,lo,hi) => Math.max(lo, Math.min(hi, Math.round(n)))
  const same=(a,b)=>a.start===b.start && a.end===b.end
  const zoomLimit=()=>range.ledger?days(earliest,[today,base.end,preview.end].sort().at(-1))+1:size
  function buttons() {
    if (!tools) return
    for (const b of tools.querySelectorAll('button')) {
      b.disabled = b.dataset.zoom==='reset' ? same(preview,base) : b.dataset.zoom==='in' ? count<=1 : count>=zoomLimit()
    }
  }
  function apply(next) {
    if (!el.isConnected || same(next,range)) return
    if(range.ledger) ledgerWindow=same(next,base)?null:{start:next.start,end:next.end}
    else setChartDates(next.start,next.end,base)
    render()
  }
  const commit=()=>apply(same(preview,base)?base:preview)
  function draw(offset, n) {
    const start = fit(offset,0,size-n)
    if (start === first && n === count) return
    first = start
    count = n
    hideTrend()
    if(range.ledger){
      if(!history) history=range.history(earliest,latest)
      const visible=history.slice(first,first+count)
      preview={...range,start:visible[0].date,end:visible.at(-1).date,projected:visible.at(-1).date>today}
      dates.textContent=preview.start+' 至 '+preview.end
      buttons()
      refresh(range.group(visible),0,preview)
      return
    }
    if (!history) {
      history=dailyWorth(db,day(earliest,-1),today,original.c,original.member,range.excludedAssets)
    }
    if (first+count>=history.length) {
      const horizon=day(earliest,Math.min(size-1,first+count*2-1))
      const next=day(history.at(-1).date,1)
      history.push(...scenarioPoints(dailyWorth(accountForecast(db,today,horizon,original.member,includeBudget),next,horizon,original.c,original.member,range.excludedAssets),range.scenario))
    }
    const visible=history.slice(first+1,first+count+1)
    preview={excludedAssets:range.excludedAssets,asOf:range.asOf,compare:range.compare,start:visible[0].date,end:visible.at(-1).date,projected:visible.at(-1).date>today,key:'custom'}
    if (dates) dates.textContent=preview.start+' 至 '+preview.end+''
    buttons()
    refresh(groupedTrend(visible,assetUnit(preview),timeline.stages),history[first].value,preview)
    if (cash && !wideForecast(preview)) {
      const ctx={db,includeBudget,today,to:range.asOf,openCashDay,money,currency:original.c,member:original.member}
      if (!cashHistory || cashHistory.length<first+count) {
        cashHistory=cashDays(ctx,earliest,day(earliest,Math.min(size,first+2*count)-1))
      }
      cash.innerHTML=nextCash(ctx,preview,cashHistory.slice(first,first+count))
    }
  }
  function zoom(start,n,factor) {
    const anchor=n===1?1:Math.max(0,Math.min(1,(days(earliest,range.asOf)-start)/(n-1)))
    const limit=zoomLimit()
    const next = factor<1 ? Math.max(1,Math.floor(n*factor)) : Math.min(limit,Math.ceil(n*factor))
    draw(Math.min(limit-next,start+(n-next)*anchor),next)
  }
  buttons()
  if (tools) tools.onclick = e => {
    const action = e.target.closest('[data-zoom]')?.dataset.zoom
    if (action === 'reset') return apply(base)
    if (action === 'in') zoom(first,count,.65)
    if (action === 'out') zoom(first,count,1.6)
    commit()
  }
  // The cash graph is rebuilt on every preview. Keep pointer capture on its stable parent.
  for (const surface of [el,cash].filter(Boolean)) {
    let cashClick=false
    surface.addEventListener('pointerdown', e => {
      if (e.button !== 0 || drag) return
      const graph=surface===cash?e.target.closest('.cashGraph'):el
      if (!graph) return
      cashClick=surface===cash
      drag = {surface,id:e.pointerId,x:e.clientX,y:e.clientY,first,count,width:graph.getBoundingClientRect().width,touch:e.pointerType==='touch'}
      surface.setPointerCapture(e.pointerId)
    },true)
    if (surface===cash) surface.addEventListener('click',e=>{
      if (cashClick && e.target===cash) cash.querySelector('.cashGraph').onclick(e)
      cashClick=false
    })
    surface.addEventListener('pointermove', e => {
      if (drag?.surface!==surface || drag.id !== e.pointerId) return
      e.stopImmediatePropagation()
      const dx=e.clientX-drag.x, dy=e.clientY-drag.y
      if (!drag.axis && Math.max(Math.abs(dx),Math.abs(dy))>5) {
        if(drag.touch && Math.abs(dy)>=Math.abs(dx)) return
        drag.axis=Math.abs(dx)>Math.abs(dy)?'x':'y'
        cashClick=false
        if (surface===el) suppressClick()
        hideTrend()
        surface.classList.add('zoomDrag')
      }
      if (drag.axis==='x') {
        const shift=Math.abs(dx)>5?Math.sign(dx)*Math.max(1,Math.round(Math.abs(dx)*drag.count/drag.width)):0
        draw(drag.first-shift,drag.count)
      }
      if (drag.axis==='y') zoom(drag.first,drag.count,2**(dy/100))
    },true)
    surface.onlostpointercapture = e => {
      if (drag?.surface!==surface || drag.id!==e.pointerId) return
      drag=null
      surface.classList.remove('zoomDrag')
      commit()
    }
  }
}
function bindPlots() {
  trendSize.disconnect()
  for (const el of document.querySelectorAll('.trendPlot')) {
    let plot = plots[el.dataset.plot], points = plot.points
    const visibleSeries=plot.visibleSeries
    let index = points.length - 1, origin, moved
    el.insertAdjacentHTML('beforeend','<i class="trendCursor"></i>')
    const describe = i => (points[i].title?points[i].title+'，':'')+(points[i].from?points[i].from+' 至 ':'')+points[i].date + '，' + pointRows(plot,i).map(row => row.slice(0,2).join(' ')).join('，')
    el.setAttribute('aria-valuetext', describe(index))
    let selected
    function show(i,hit) {
      if (plot.combined && !visibleSeries.size) return
      if (el.classList.contains('tracking') && index === i && selected===hit?.key) return
      selected=hit?.key
      hideTrend()
      index = i
      const p = points[i]
      const marker=hit||p
      el.style.setProperty('--x',marker.x+'%')
      el.style.setProperty('--y',marker.y+'%')
      el.classList.toggle('pickedSeries',!!hit && !hit.bar)
      if (plot.combined) {
        el.querySelector('.pickedBar')?.classList.remove('pickedBar')
        if (hit?.bar) el.querySelector('[data-bar="'+hit.key+'"][data-index="'+i+'"]').classList.add('pickedBar')
      }
      if (hit) el.style.setProperty('--picked',hit.color)
      el.classList.add('tracking')
      el.setAttribute('aria-valuenow',i)
      el.setAttribute('aria-valuetext',describe(i))
      tip.classList.toggle('estimatedPoint',(plot.combined || plot.dual) && p.date>today)
      tip.innerHTML = '<strong>'+(plot.range?.ledger && p.date>today?'预计 · ':'')+esc((p.title?p.title+' · ':'')+(p.from?p.from+' 至 ':'')+p.date)+' · '+plot.c+'</strong>'+rowList(pointRows(plot,i),hit)
      tip.hidden = false
      const rect = el.getBoundingClientRect(), x = rect.left + rect.width*marker.x/100, y = rect.top + rect.height*marker.y/100
      const w = tip.offsetWidth, h = tip.offsetHeight
      const left = x + w + 20 < innerWidth ? x + 14 : x - w - 14
      const above = y - h - 18
      const top = left < 8 ? (above > 8 ? above : y + 18) : y - h/2
      tip.style.left = Math.max(8,Math.min(innerWidth-w-8,left))+'px'
      tip.style.top = Math.max(8,Math.min(innerHeight-h-8,top))+'px'
    }
    function at(e) {
      const rect = el.getBoundingClientRect(), x = (e.clientX-rect.left)*100/rect.width
      return points.reduce((best,p,i)=> Math.abs(p.x-x) < Math.abs(points[best].x-x) ? i : best,0)
    }
    function pick(e) {
      const i=at(e)
      if (!plot.combined) return [i]
      const rect=el.getBoundingClientRect()
      // Compare rectangles and line segments in screen pixels, including adjacent dates.
      const x=e.clientX-rect.left, y=e.clientY-rect.top
      const sx=rect.width/100, sy=rect.height/100, zero=plot.zero*sy
      const radius=7, reach=Math.ceil(radius*points.length/rect.width)+1
      let best=radius, result=[i]
      for(let j=Math.max(0,i-reach);j<=Math.min(points.length-1,i+reach);j++){
        const p=points[j], q=points[j+1]
        for(const [k,[key,,color]] of plot.flows.entries()){
          const bar=plot.barAt(p,key,k)
          if(bar.y===plot.zero)continue
          const edge=bar.y*sy
          const dx=Math.max(0,Math.abs(x-bar.x*sx)-plot.width*sx/2)
          const dy=Math.max(0,Math.min(edge,zero)-y,y-Math.max(edge,zero))
          const distance=Math.hypot(dx,dy)
          if(distance===0)return [j,{key,color,bar:true,...bar}]
          if(distance<best){
            best=distance
            result=[j,{key,color,bar:true,...bar}]
          }
        }
        if(!q && points.length>1)continue
        for(const [key,,color] of plot.active){
          const ax=p.x*sx, ay=plot.y(p[key])*sy
          const dx=q?q.x*sx-ax:0, dy=q?plot.y(q[key])*sy-ay:0
          const t=q?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy))):0
          const distance=Math.hypot(x-ax-t*dx,y-ay-t*dy)
          if(distance<best){
            best=distance
            const index=t>.5?j+1:j, point=points[index]
            result=[index,{key,color,x:point.x,y:plot.y(point[key])}]
          }
        }
      }
      return result
    }
    if (plot.combined) {
      trendSize.observe(el)
      const refresh=(series,previous,range)=>{
        const tmp=document.createElement('template')
        tmp.innerHTML=combinedTrend(series,plot.c,previous,range.ledger?plot.unit:assetUnit(range),range,Number(el.dataset.plot))
        el.replaceChildren(...tmp.content.querySelector('.comboPlot').childNodes)
        el.insertAdjacentHTML('beforeend','<i class="trendCursor"></i>')
        plot = plots[el.dataset.plot]
        labelTrend(el)
        points = plot.points
        index = points.length-1
        el.setAttribute('aria-valuemax',index)
        el.setAttribute('aria-valuenow',index)
        el.setAttribute('aria-valuetext',describe(index))
      }
      for (const toggle of el.closest('.comboWrap').querySelectorAll('[data-series]')) {
        toggle.onclick=()=>{
          hideTrend()
          const key=toggle.dataset.series
          if (!visibleSeries.delete(key)) visibleSeries.add(key)
          toggle.setAttribute('aria-pressed',visibleSeries.has(key))
          refresh(points,plot.previous,plot.range)
        }
      }
      trendZoom(el,plot,refresh,()=>{moved=true})
    }
    let previewTap=false
    el.onpointerdown = e => {
      previewTap=e.pointerType==='touch' && (!el.classList.contains('tracking') || index!==pick(e)[0])
      origin = e.clientX
      moved = false
      if (e.pointerType === 'touch') el.setPointerCapture(e.pointerId)
      show(...pick(e))
    }
    el.onpointermove = e => {
      if (e.buttons && Math.abs(e.clientX-origin)>5) moved = true
      show(...pick(e))
    }
    el.onpointerleave = e => { if (e.pointerType !== 'touch') hideTrend() }
    el.onpointercancel = el.onblur = hideTrend
    el.onfocus = () => { if (el.matches(':focus-visible')) show(index) }
    el.onclick = e => {
      if ((plot.combined && !visibleSeries.size) || (moved && e.detail)) return
      if (previewTap && e.detail) return
      hideTrend()
      openPoint(plot, ...(e.detail ? pick(e) : [index]))
    }
    el.onkeydown = e => {
      const i = {ArrowLeft:index-1,ArrowDown:index-1,ArrowRight:index+1,ArrowUp:index+1,Home:0,End:points.length-1}[e.key]
      if (i != null) {
        e.preventDefault()
        show(Math.max(0, Math.min(points.length-1,i)))
      } else if (e.key === 'Enter' || (!plot.combined && e.key === ' ')) {
        e.preventDefault()
        hideTrend()
        if (!plot.combined || visibleSeries.size) openPoint(plot,index)
      }
    }
  }
}
const partyPage=k=>k==='wallet'||k==='receivables'||k==='payables'
function go(k,returnRange) {
  if(page==='tx' && k!=='tx' && partReturn){partReturn=undefined;openAccountLedger('')}
  if (k==='tx') resetLedgerSort()
  if (k==='accounts' && page!=='accounts') visibleSeries=new Set(allTrendKeys)
  view = ''
  selectedDay = calendarMonth = ''
  if (k === 'tx') {
    folded=compactNav.matches
    if(compactNav.matches) ledgerFolded=true
  }
  dialog.close()
  const backFromItems = (page==='assets'||partyPage(page)) && k==='accounts' || partyPage(k) && (page==='accounts'||partyPage(page))
  page = k
  resetInvestmentSpan()
  if(k==='accounts' && returnRange) {
    ({period,from,to,anchor,currentBalance,accountCycle,chartWindow}=returnRange)
  } else if(!backFromItems) restorePeriod(today)
  if(k==='tx') showToday()
  if (k === 'household') member = ''
  history.replaceState(null, '', '#' + k)
  render()
  pageScroller().scrollTo(0, 0)
}
function historyTools(desktop) {
  const action=(label,source,target,reverse)=>{
    if (!desktop && !source.length) return ''
    const disabled=!source.length || failure
    const control=button(desktop?'':label,()=>save(x=>Object.assign(x,source.at(-1)),{source,target}),'historyAction')
      .replace('<button','<button'+(disabled?' disabled':'')+' aria-label="'+label+'" title="'+label+' · 当前标签页，刷新后清空"')
    return desktop?control.replace('</button>','<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path '+(reverse?'transform="translate(24 0) scale(-1 1)"':'')+' d="M9 4 3 10l6 6M4 10h10a7 7 0 0 1 7 7v2"/></svg></button>'):control
  }
  return action('撤销',undo,redo,false)+action('重做',redo,undo,true)
}
function dateNotice() {
  if (to===today) return ''
  const back=()=>{
    if (accountHome()) {
      if (accountCycle==='custom') accountCycle=lastCycle
      cycleDate(today)
    } else setTime(sharedDate(today)===today?lastCycle:'month',today,false)
    render()
  }
  return '<div class="dateNotice '+(to<today?'past':'future')+'"><strong role="status">'+
    (to<today?'历史余额':'预计余额')+' · '+to+'</strong>'+button('回到今天',back,'resetToday')+'</div>'
}
function save(fn, history = true) {
  if (failure) throw Error(conflict ? '另一窗口已保存新版本，请导出未保存草稿后刷新核对。' : '上次修改尚未同步，请先重试或导出草稿')
  const next = structuredClone(db)
  fn(next)
  if (history === true) syncPurchases(next, today)
  if (history === true) syncChecks(next)
  next.files.push(...pendingFiles)
  check(next)
  if (history === true || history === 'assetPrice' || history === 'layout') {
    undo.push(db)
    if (undo.length > 25) undo.shift()
    redo = []
  }
  if (history?.source) {
    history.target.push(db)
    history.source.pop()
  }
  if (history === 'restore') {
    undo = []
    redo = []
  }
  db = next
  render()
  flush()
  return true
}
async function flush() {
  if (sending || failure) return
  const snapshot = db,
    diff = changes(saved, snapshot)
  if (!diff.length) {
    status()
    return
  }
  sending = true
  status()
  try {
    const r = await fetch(base + 'state', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rev, diff }),
    })
    const result = await r.json()
    if (!r.ok) {
      conflict = r.status === 409
      throw Error(result.error || '保存失败，请检查网络后重试')
    }
    rev = result.rev
    if (result.backup === false) {
      backup = { error: true }
      toast('账本已保存，自动备份待重试。请到设置与备份核对。')
    }
    if (page === 'exchange' || (backup?.error && result.backup)) refreshBackup()
    else if (result.backup) backup = null
    if (
      snapshot.settings.some((x) => x.id === 'moze' && x.full) &&
      !saved.settings.some((x) => x.id === 'moze' && x.full)
    ) {
      const verify = await (await fetch(base + 'state')).json()
      if (verify.rev !== rev || changes(snapshot, verify.data).length) throw Error('请刷新后核对完整流水')
      toast('已读回并逐条核对 · r' + rev)
    }
    const known = new Set(saved.tx.map((t) => t.id)), incomes = new Set(snapshot.accounts.filter((a) => a.type === 'income').map((a) => a.id))
    const added = snapshot.tx.filter((t) => !known.has(t.id))
    // One new entry is a person recording income. Many at once is an import.
    if (saved.tx.length && added.length === 1 && !added[0].reverses && added[0].lines.some((l) => +l.amount < 0 && incomes.has(l.account))) window.joy?.income()
    saved = snapshot
    logs.unshift({ rev, stamp: new Date().toISOString(), summary: result.summary })
  } catch (e) {
    failure = e.message
    render()
  } finally {
    sending = false
    status()
    if (!failure && db !== saved) flush()
  }
}
async function refreshBackup(write = false) {
  const expected = rev
  try {
    const r = await fetch(base + 'backups', { method: write ? 'POST' : 'GET', cache: 'no-store' })
    if (!r.ok) throw Error()
    const info = await r.json()
    if (rev !== expected) return
    backup = info
    if (write) toast(info.complete ? '已完成加密备份' : '备份未完成，请重试')
  } catch {
    backup = { error: true }
    if (write) toast('备份失败，请稍后重试。账本不受影响。')
  }
  if (page === 'exchange' && !view) render()
  else status()
}
function status() {
  const s = $('.save')
  if (s) {
    s.textContent = failure
      ? '未保存'
      : sending
        ? '保存中…'
        : backup?.error || backup?.complete === false
          ? '已保存 · 备份待核对'
          : '已保存'
    s.classList.toggle('busy', sending || !!failure)
  }
}
window.onbeforeunload = (e) => {
  if (sending || failure) {
    e.preventDefault()
    e.returnValue = ''
  }
}
let partReturn
function options() {
  return {
    page,
    desktop: true, // Shared full ledger UI. Width changes presentation only.
    compact: compactNav.matches,
    ledgerPeriod, period,
    backToParts:partReturn,
    openLedger:(id,kind,purchase)=>{
      partReturn=undefined
      if(kind==='分期' && page==='accounts'){
        const range={period,from,to,anchor,currentBalance,accountCycle,chartWindow}
        partReturn=()=>{
          go('accounts',range)
          const panel=document.querySelector('.installmentPanel')
          if(panel){
            panel.open=true
            for(const row of panel.querySelectorAll('.partCard'))row.open=row.dataset.card===id
            panel.scrollIntoView({block:'center'})
          }
        }
      }
      dialog.close()
      openAccountLedger(id,kind,purchase)
      folded=false
      showYear('')
    },
    currentBalance: page==='accounts' && currentBalance,
    greenIncome: greenIncome(), setTones,
    db,
    past: pastRows(db),
    loanLabel: loanLabels(db),
    planCurrency,
    setPlanCurrency: c => { planCurrency = c; render() },
    templatesPanel: () => templatesPanel(options()),
    upcoming,
    assetsToday: () => setTime('day',today),
    analysis: (k, v) => {
      if (k==='tx' && v==='plan') {
        page='accounts'
        view=''
        setSnapshot(day(today,30))
        history.replaceState(null,'','#plan')
        render()
        document.getElementById('fundPlans')?.scrollIntoView({block:'start'})
        return
      }
      page = k
      view = v
      selectedDay = calendarMonth = ''
      history.replaceState(null, '', '#' + (k === 'tx' && v ? v : k))
      render()
      pageScroller().scrollTo(0, 0)
    },
    from,
    to,
    currency,
    member,
    today,
    id,
    esc,
    money,
    button,
    modal,
    save,
    toast,
    render,
    go,
    chart, cashPlot, fixedSummary, assetBadge,
    table,
    field,
    attachment,
    csv,
    book,
    base,
    upload,
    logs,
    rev,
    backup,
    refreshBackup,
    detail: (key) => detail(options(), key),
    accountEntry(account,date,back) {
      editor(options(),{date,entryAccount:account})
      dialog.addEventListener('close',()=>{if (!dialog.open) back(db)}, {once:true})
    },
    edit: (x,cadence) => editor(options(), x, undefined,cadence),
    quickEntry: () => quick(options()),
  }
}

const assetScopeKey='money.excludeFixedAssets'
let excludeFixed=false
try { excludeFixed=localStorage.getItem(assetScopeKey)==='1' } catch {}
function assetScopeSwitch() {
  const choice=(label,value)=>button(label,()=>{
    if (value===excludeFixed) return
    excludeFixed=value
    try { localStorage.setItem(assetScopeKey,value?'1':'0') } catch { toast('本次切换仅在当前页面有效') }
    render()
  },'scopeChoice',excludeFixed===value)
  return '<span class="assetScope" role="group" aria-label="资产范围" title="只切换资产范围，保留全部负债。可用现金和收支不变。">'+
    choice('全部资产',false)+choice('不含固定资产',true)+'</span>'
}
const statisticsKey='money.statisticsUnit'
// Red for income is the Chinese market convention. Elsewhere green is.
const tonesKey='money.tones'
const greenIncome=()=>document.documentElement.dataset.tones==='green'
function setTones(green) {
  document.documentElement.dataset.tones=green?'green':'red'
  try { localStorage.setItem(tonesKey,green?'green':'red') } catch { toast('浏览器无法保存配色，本次浏览仍有效') }
  render()
}
try { if (localStorage.getItem(tonesKey)==='green') document.documentElement.dataset.tones='green' } catch {}
const statisticsUnits=['day','week','month','year','stage']
let accountCycle='month', lastCycle='month'
function rememberCycle(unit) {
  lastCycle=unit
  if (accountCycle!=='off') accountCycle=unit
  try { localStorage.setItem(statisticsKey,unit) } catch { toast('浏览器无法保存统计周期，本次浏览仍有效') }
}
function sharedDate(date) {
  if (lastCycle!=='stage' || cycleStart('stage',date)) return date
  return timeline.stages.filter(s=>s.b<date).at(-1)?.b || timeline.stages[0].a
}
function restorePeriod(date) {
  const end=sharedDate(date)
  if (accountHome()) {
    if (accountCycle!=='off') accountCycle=lastCycle
    cycleDate(end)
  } else setTime(lastCycle,end,false)
}
function cycleStart(unit,end) {
  return unit==='day'?end:unit==='week'?beginning(end):
    unit==='month'?monthStart(end):unit==='year'?end.slice(0,4)+'-01-01':
    timeline.stages.find(t=>t.a<=end && t.b>=end)?.a
}
function ledgerPeriod(limit,at,step) {
  const unit=lastCycle
  if (unit==='stage') {
    const stages=timeline.stages.filter(s=>s.a<=limit)
    const i=stages.findLastIndex(s=>s.a<=at)
    const stage=stages[i+step]
    if (!stage) return null
    return {from:stage.a,to:stage.b<limit?stage.b:limit,name:stage.name}
  }
  const first=cycleStart(unit,at)
  const move=n=>unit==='day'||unit==='week'?day(first,n*(unit==='day'?1:7)):monthMove(first,n*(unit==='year'?12:1))
  const from=move(step),end=day(move(step+1),-1)
  return from>limit?null:{from,to:end<limit?end:limit}
}
function cycleDate(end) {
  if (accountCycle==='off' || accountCycle==='custom') return setSnapshot(end)
  lastCycle=accountCycle
  const start=cycleStart(accountCycle,end)
  if (!start || day(start,-1)<firstHistoryDate()) return setSnapshot(end)
  selectDates(start,end)
}
let chartWindow
function trendForecastEnd(unit) {
  const limit=addMonths(today,36)
  if (unit==='day') return day(today,3)
  if (unit==='week') return day(beginning(today),27)
  if (unit==='month') return day(monthMove(today,4),-1)
  if (unit==='year') return limit
  const stages=timeline.stages
  const end=stages.filter(s=>s.a>today).slice(0,3).at(-1)?.b ||
    stages.find(s=>s.a<=today && today<=s.b)?.b || today
  return end>limit?limit:end
}
const firstHistoryDate = () => [...db.tx,...pastRows(db)].reduce((min,x)=>x.date<min?x.date:min,today)
const trendPresets = [
  ['recent-day-30','近 30 天'],['recent-month-3','近 3 个月'],['recent-month-12','近 1 年'],
  ['all','全部'],['custom','自定义日期']
]
function recentStart(key,end=today) {
  const [,unit,n]=key.split('-')
  const start = unit==='year' ? (Number(end.slice(0,4))+1-Number(n))+'-01-01' :
    unit==='month' ? monthMove(end,1-n) :
    unit==='week' ? day(beginning(end),7*(1-n)) : unit==='day' ? day(end,1-n) :
      timeline.stages.filter(s=>s.a<=end).slice(-Number(n))[0]?.a
  const first=firstHistoryDate()
  return start && start<first ? first : start
}
function setSnapshot(end) {
  currentBalance=true
  period=lastCycle
  from=cycleStart(period,end) || monthStart(end)
  anchor=to=end
  chartWindow=null
}
function setChartDates(start,end,base,key='custom') {
  const reset=start===base.start && end===base.end
  chartWindow=reset?null:{start,end,key,base}
}
function choosePoint(compare=false) {
  const max=addMonths(today,36), first=firstHistoryDate()
  const earlier=day(from,-1)
  const apply=date=>{
    if (!compare && accountCycle!=='custom') {cycleDate(date);return render()}
    const other=compare?to:earlier
    accountCycle=date===other?'off':'custom'
    if ((!compare && currentBalance) || other===date) setSnapshot(date)
    else {
      const [a,b]=[other,date].sort()
      selectDates(day(a,1),b)
    }
    render()
  }
  const choices=compare?[['上月末',day(monthStart(to),-1)],['30 天前',day(to,-30)],['上年末',day(to.slice(0,4)+'-01-01',-1)],['今天',today]]:
    [['今天',today],['上月末',day(monthStart(today),-1)],['30 天后',day(today,30)],['90 天后',day(today,90)],['180 天后',day(today,180)]]
  const min=compare?day(first,-1):first
  const quick=choices.filter(([,date])=>date>=min && (!compare || date!==to)).map(([label,date])=>button(label,()=>{
    dialog.close()
    apply(date)
  })).join('')
  const prior=day(cycleStart(lastCycle,to) || monthStart(to),-1)
  const selected=compare?(currentBalance?(prior<min?min:prior):earlier):to
  modal(compare?'对比日期':'查看日期','<div class="moreRanges">'+quick+'</div>'+
    field(compare?'与哪一天的余额对比':'截至','date',selected,'date').replace('<input','<input required min="'+min+'" max="'+max+'"')+
    (compare?'<small>按两个日期的日末余额比较，期间从较早日期的次日开始。</small>':''),
    v=>apply(v.date),'应用')
}
function customTrendDates(range) {
  const max=trendEnd()
  const input=(label,key,date)=>field(label,key,date,'date').replace('<input','<input required min="'+range.first+'" max="'+max+'"')
  const base=chartWindow?.base || range
  const shortcut=([key,text])=>button(text,()=>{
    dialog.close()
    setChartDates(key==='all'?range.first:recentStart(key,range.asOf),range.asOf,base,key)
    render()
  },key===range.key?'active':'')
  modal('趋势区间','<div class="moreRanges">'+trendPresets.filter(([key])=>key!=='custom').map(shortcut).join('')+
    '</div><div class="fields">'+input('开始','from',range.start)+input('结束','to',range.end)+
    '</div>',v=>{
    if (v.from>v.to) throw Error('开始日期不能晚于结束日期')
    setChartDates(v.from,v.to,base)
    render()
  },'应用')
}
const lookback={day:90}
const trendPeriods={day:30,week:12,month:12,year:5,stage:6}
function trendControls(unit,desktop,range) {
  const choices={day:[30,90,365]}
  if(desktop) {
    const dates=range.start+' 至 '+range.end
    const date=button(dates+'',()=>customTrendDates(range),'chartPeriod')
    return '<div class="trendUnits">'+date+'<div class="zoomTools" role="group" aria-label="图表范围">'+
      '<button type="button" disabled data-zoom="out" aria-label="缩小趋势" title="缩小">−</button>'+
      '<button type="button" disabled data-zoom="in" aria-label="放大趋势" title="放大">+</button>'+
      '<button type="button" disabled data-zoom="reset" aria-label="重置趋势" title="恢复完整范围">重置</button></div></div>'
  }
  const ranges=choices[unit].map(n=>button(n===365?'1 年':n+' '+({day:'天',week:'周',month:'个月',stage:'个阶段'}[unit]),()=>{
    lookback[unit]=n
    render()
  },n===lookback[unit]?'active':'',n===lookback[unit])).join('')
  return '<small class="muted">回看</small>'+ranges
}
function upcoming(end) {
  const deadlines = [
    ...db.policies
      .filter((a) => !member || a.owner === member || a.member === member)
      .flatMap((a) => [
        [a.due, a.name + ' · 缴费'],
        [a.renew, a.name + ' · 续保'],
        [a.end, a.name + ' · 到期'],
      ]),
    ...db.accounts
      .filter((a) => !a.archived && (!member || a.owner === member || a.shares?.[member]))
      .map((a) => [a.nextDue, a.name]),
    ...(compactNav.matches ? db.templates.filter(x => x.next).map(x => [x.next, x.memo]) : []),
    ...(!member || member === 'me'
      ? db.settings
          .filter((x) => x.id.startsWith('scheduled-'))
          .flatMap((x) => x.items)
          .filter(t=>!t.loanDue)
          .map((t) => [t.date, t.memo || t.sub || t.category])
      : []),
  ]
    .filter(([d]) => d && d >= today && (!end || d<=end))
    .sort(([a], [b]) => a.localeCompare(b))
  if (!compactNav.matches) return deadlines.length ?
    '<details class="scheduledNotes"><summary>仅提醒 · '+deadlines.length+' 条</summary><p>保单到期、账户还款日和导入提醒，未计入预测。</p>'+
    deadlines.map(([d,n])=>'<div class="spread item"><span>'+esc(n)+'</span><time>'+esc(d)+'</time></div>').join('')+'</details>' : ''
  return '<section class="panel dueItems"><h2>近期事项</h2>' +
    (compactNav.matches ? '' : '<p class="muted">到期提醒不会自动计入现金预测。</p>') +
    (deadlines
      .slice(0, 5)
      .map(([d, n]) => '<div class="spread item"><b>' + esc(n) + '</b><small>' + esc(d) + '</small></div>')
      .join('') || '<small>暂无待处理事项</small>') + '</section>'
}
function recentActivity(u) {
  const {to}=u
  const inScope = new Set(
    db.accounts.filter((a) => !member || a.owner === member || a.shares?.[member]).map((a) => a.id),
  )
  const recent = db.tx
    .filter(
      (t) =>
        !t.settlement &&
        !t.id.startsWith('opening-') &&
        t.date <= to &&
        t.lines.some((l) => inScope.has(l.account)),
    )
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6)
  return mobileRows({ ...u, chosenDay: true, recent: true }, recent)
}
function worthComponents(r,openingAdjustment) {
  return [
    ['期初余额录入',openingAdjustment],
    ['日常收支结余',r.otherIncome-r.otherExpense],
    ['已入账投资净收益',r.investmentIncome-r.investmentExpense],
    ['汇率变动及折算尾差',r.netFx],
    ['资产重估',r.revaluation],
    ['扣除固定资产净值变动',r.excludedChange||0],
    ['余额调整与其他变动',r.otherEquity]
  ].filter(([,v])=>Math.round(v*100)!==0)
}
let includeBudget=true
const outlookMonths=600
const trendEnd=()=>addMonths(today,outlookMonths)
const wideForecast=r=>r.end>addMonths(today,36)
function assetUnit(r) {
  if (r.end>today && r.end>addMonths(r.start,36)) return 'year'
  if (lastCycle==='stage' && !timeline.stages.some(s=>s.a<=r.end && s.b>=r.end))
    return r.end>addMonths(r.start,12)?'year':'month'
  return lastCycle
}
const outlookId=owner=>'trend-outlook:'+owner
function assumptions() {
  return db.settings.find(x=>x.id===outlookId(member)) || {}
}
function importOutlook() {
  const entries=[]
  for(const owner of ['',...db.members.map(m=>m.id)]) {
    const id=outlookId(owner)
    // A cleared cloud record also takes precedence over an older browser.
    if(db.settings.some(x=>x.id===id)) continue
    let old
    try { old=JSON.parse(localStorage.getItem(JSON.stringify(['money.trend',book,owner]))) }
    catch { continue }
    if(!old || (!old.monthly && !old.rate)) continue
    const {monthly,rate}=old
    if(typeof monthly!=='string' || typeof rate!=='string' ||
      !Number.isFinite(+monthly) || +monthly<0 || !Number.isFinite(+rate) || +rate< -100) continue
    entries.push({id,monthly,rate})
  }
  if(entries.length) save(d=>d.settings.push(...entries),false)
}
function incomeStart() {
  let last=today
  for(const p of db.settings) {
    if(!p.id.startsWith('cash-plan-') || (member && p.owner!==member) || p.amount<=0 || p.nature==='principal') continue
    if(p.repeat!=='once' && !p.end) return null
    const until=p.repeat==='once'?p.date:p.end
    if(until<=last) continue
    let date=p.date
    for(let i=1;date<=until; i++){
      if(date>last && !p.skip.includes(date)) last=date
      if(p.repeat==='once') break
      date=p.repeat==='month'?addMonths(p.date,i):day(p.date,7*i)
    }
  }
  return addMonths(monthStart(last),1)
}
function editOutlook() {
  const {monthly='',rate=''}=assumptions(), start=incomeStart()
  modal('资产趋势预测','<div class="fields">'+
    field('预计月收入 · USD','monthly',monthly,'number').replace('step="any"','min="0" step="0.01"')+
    field('投资年化收益率 · %','rate',rate,'number').replace('step="any"','min="-100" step="any"')+
    '</div><p class="muted">'+(start?'从 '+start.slice(0,7)+' 起，每月末计入预计收入。':'固定收入未设结束日期，暂不追加月收入。')+
    '投资按当前证券持仓市值逐月复利，不含现金。设置随账本和成员同步，仅用于「包含日常预测」。留空并应用可关闭。</p>',v=>{
      const item={id:outlookId(member),monthly:v.monthly,rate:v.rate}
      includeBudget=true
      save(d=>{
        const i=d.settings.findIndex(x=>x.id===item.id)
        if(i<0) d.settings.push(item)
        else d.settings[i]=item
      },'layout')
    },'应用')
}
function trendScenario() {
  if(!includeBudget) return null
  const {monthly,rate}=assumptions()
  if(!Number(monthly) && !Number(rate)) return null
  const start=Number(monthly)?incomeStart():null
  const pay=start?Math.round(convert(db,Number(monthly),'USD',currency,today)*100):0
  const capital=Number(rate)?portfolio(db,{from:today,to:today,currency,member})?.current:0
  return {start,pay,capital,rate:Number(rate)||0}
}
// Apply assumptions to chart points only. Compute from absolute dates so panning cannot restart compounding.
function scenarioPoints(rows,model) {
  if(!model) return rows
  const month=d=>Number(d.slice(0,4))*12+Number(d.slice(5,7))
  const {start,pay,capital,rate}=model
  return rows.map(p=>{
    if(p.date<=today) return p
    const closed=day(p.date,1).endsWith('-01')
    const payments=start?Math.max(0,month(p.date)-month(start)+Number(closed)):0
    const elapsed=month(p.date)-month(today)
    const periods=elapsed-Number(addMonths(today,elapsed)>p.date)
    const gain=capital?Math.round(capital*((1+rate/100)**(periods/12)-1)):0
    const extra=gain+payments*pay
    return {...p,assets:(Math.round(p.assets*100)+extra)/100,value:(Math.round(p.value*100)+extra)/100,
      income:(Math.round(p.income*100)+(payments && closed?pay:0))/100}
  })
}
let showBalanceReport=false
function overview(u) {
  const snapshot=u.currentBalance, end=u.to, projected=end>today
  const start=snapshot?(cycleStart(lastCycle,end)||monthStart(end)):u.from
  const defaultKey='recent-'+lastCycle+'-'+trendPeriods[lastCycle]
  const chartStart=chartWindow?.start || recentStart(defaultKey,end) || start
  const chartEnd=chartWindow?.end || (end===today?trendForecastEnd(lastCycle):end)
  const through=chartEnd>end?chartEnd:end
  const ledger=projected?accountForecast(db,today,end,member,includeBudget):db
  const excludedAssets=excludeFixed?fixedAssetIds(db):undefined
  const ctx={...u,excludedAssets,db:ledger,from:snapshot && projected?day(today,1):start,to:end,projected}
  const funds={...ctx,includeBudget,db,openCashDay,from:snapshot && projected?today:start,forecastEnd:end,
    planCash:code=>{
      planCurrency=code
      render()
      document.getElementById('fundPlans')?.scrollIntoView({block:'start'})
    }}
  let r, points=[]
  try {
    r=balanceReport(ledger,ctx)
    const before=day(start<chartStart?start:chartStart,-1)
    if (before<=today) points=dailyWorth(db,before,through>today?today:through,currency,member,excludedAssets)
    if (through>today) {
      const forecast=through===end?ledger:accountForecast(db,today,through,member,includeBudget)
      points.push(...dailyWorth(forecast,before>today?before:day(today,1),through,currency,member,excludedAssets))
    }
  } catch(err) {
    if (!err.message.includes('汇率')) throw err
    if (!projected) return accounts(ctx)
    return '<section class="panel">'+esc(err.message)+'，暂无法显示折合资产预测。'+
      button('选择日期',()=>choosePoint(),'link')+'</section>'+fundsView(funds)
  }
  const reportBase=day(start,-1), chartBase=day(chartStart,-1)
  const opening=points.find(p=>p.date===reportBase)
  const chartOpening=points.findIndex(p=>p.date===chartBase)
  const range={excludedAssets,first:firstHistoryDate(),start:chartStart,end:chartEnd,projected:chartEnd>today,asOf:end,compare:snapshot?null:reportBase,
    key:chartWindow?.key || (chartEnd===end?defaultKey:'custom')}
  const amount=n=>'<b class="'+amountTone(n)+'">'+money(n||0)+'</b>'
  const delta=(a,b)=>(Math.round(b*100)-Math.round(a*100))/100
  const total=(label,n)=>'<span>'+label+' '+amount(n)+'</span>'
  function showNetChange() {
    const parts=worthComponents(r,r.openingAdjustNet)
    const line=(label,n)=>'<div class="spread"><span>'+label+'</span><b class="'+amountTone(n)+'">'+
      (n>0?'+':'')+money(n||0)+'</b></div>'
    modal(projected?'预计净资产变动':'净资产变动',
      '<section class="netBreakdown"><div class="netDates">'+start+' 至 '+end+' · '+currency+'</div>'+
      '<div class="netBounds"><span>期初 '+money(opening.value)+'</span><span>'+(projected?'预计期末':'期末')+' '+money(r.net)+'</span></div>'+
      (parts.length?parts.map(([label,n])=>line(label,n)).join(''):'<p class="muted">本期没有净资产变动</p>')+
      line(projected?'预计变动合计':'变动合计',delta(opening.value,r.net))+'</section>')
  }
  const periodRow=(name,initial,closing,inspect)=>'<tr'+(name==='净资产'?' class="netRow"':'')+'><th scope="row">'+name+'</th><td>'+amount(initial)+
    '</td><td>'+(inspect && !u.hideBalances ?
      button(money(delta(initial,closing)),inspect,'netChangeAmount '+amountTone(delta(initial,closing)))
        .replace('<button','<button aria-haspopup="dialog" title="净资产变动＝期末净资产 − 期初净资产。点击查看收支结余、汇率和其他变动。"') :
      amount(delta(initial,closing)))+'</td><td>'+amount(closing)+'</td></tr>'
  const cash=forecastCard(funds)
  const datedHeading=(label,date,description)=>{
    const short=reportBase.slice(0,4)===end.slice(0,4)?date.slice(5):date
    return '<th scope="col" title="'+date+' · '+description+'">'+(date>today?'预计':'')+label+
      ' <time datetime="'+date+'">'+short+'</time></th>'
  }
  const canCompare=!projected && !u.hideBalances
  const more=snapshot && (canCompare || !member) ? button('⋯',event=>{
    const rect=event.target.getBoundingClientRect()
    const items=[]
    if(canCompare) items.push(['同比、环比与导出',()=>{
      showBalanceReport=true
      render()
      document.getElementById('balanceReport').scrollIntoView({block:'start'})
    }])
    if(!member) items.push(['家庭成员与份额',()=>go('household')])
    showActions(items,rect.left,rect.bottom)
  },'link balanceMore').replace('<button','<button aria-haspopup="menu" aria-label="资产报表更多操作"'):''
  const upcoming=(u.paymentAlerts||[]).filter(x=>x.preview || x.title.includes('现金缺')).sort((a,b)=>a.date.localeCompare(b.date))
  const alerts=(u.paymentAlerts||[]).filter(x=>x.level===2)
  const dueRow=x=>{
    const p=x.preview
    const date=x.date===today?'今天':x.date.slice(5).replace('-','/')
    return button('',x.action,'dueTouch'+(x.level===0?' urgent':'')).replace('</button>',()=>'<time>'+date+'</time><span>'+esc(p?.label||x.title)+'</span>'+(p?.deficit?'<small>'+esc(p.deficit.slice(3))+'</small>':'')+'<strong>'+esc(p?.amount||'')+'</strong>›</button>')
  }
  const payments=u.compact&&end===today?'<section class="dueDeck"><header>近期应还与缺口'+button('45 天提醒 ›',()=>$('.riskBadge').click(),'link')+'</header>'+
    (upcoming.length?upcoming.slice(0,3).map(dueRow).join(''):'<p>暂无已识别的到期付款或缺口</p>')+
    (upcoming.length>3||alerts.length?button([upcoming.length>3?'还有 '+(upcoming.length-3)+' 项':'',alerts.length?alerts.length+' 项待核实':''].filter(Boolean).join(' · ')+' ›',()=>$('.riskBadge').click(),'link'):'')+'</section>':''
  const phoneWorth=u.compact ? '<section class="phoneWorth">'+forecastCard({...funds,compactSummary:true})+'<div class="phoneNet"><span>'+(projected?'预计净资产':'净资产')+' · '+currency+'</span><strong>'+money(r.net)+'</strong></div>'+
      '<div class="phonePair">'+total('资产',r.assets)+total('负债',-r.liabilities)+'</div>'+
      '</section>'+payments : ''
  const figures=snapshot? u.compact ? phoneWorth :
    '<div class="netTitle">'+(projected?'预计净资产':'净资产')+'<small>截至 '+end+'</small>'+more+'</div>'+
    '<strong class="balanceNumber '+amountTone(r.net)+'">'+money(r.net)+'</strong>'+
    '<div class="row totals">'+total('资产',r.assets)+total('负债',-r.liabilities)+'</div>'+cash:
    (u.compact ? phoneWorth+'<details class="phoneCompare"><summary>资产变动 · '+reportBase.slice(5)+' 至 '+end.slice(5)+'<b class="'+amountTone(delta(opening.value,r.net))+'">'+money(delta(opening.value,r.net))+'</b></summary>' : '')+
    '<div class="periodFigures"><table><thead><tr><th scope="col"><h2>资产报表</h2></th>'+
    datedHeading('期初',reportBase,'统计开始前一天的日末余额')+
    '<th scope="col" title="'+start+' 至 '+end+' · 变动＝期末余额 − 期初余额">'+(projected?'预计变动':'变动')+'</th>'+
    datedHeading('期末',end,'所选截至日的余额')+'</tr></thead><tbody>'+
    periodRow('净资产',opening.value,r.net,showNetChange)+
    periodRow('资产',opening.assets,r.assets)+periodRow('负债',-opening.liabilities,-r.liabilities)+cash+'</tbody></table></div>'+(u.compact?'</details>':'')
  const controls='<div class="trendHeader"><h2>资产趋势</h2>'+trendControls(lastCycle,true,range)+
    '<div class="assetScope" role="group" aria-label="预测范围">'+['仅固定收支','包含日常预测'].map((label,i)=>button(label,()=>{includeBudget=!!i;render()},'scopeChoice',includeBudget===!!i)).join('')+'</div>'+button('预测设置',editOutlook,'link')+'</div>'
  range.scenario=trendScenario()
  const chartPoints=scenarioPoints(points.slice(chartOpening,points.findIndex(p=>p.date===chartEnd)+1),range.scenario)
  const unit=assetUnit(range)
  const chartBody=combinedTrend(groupedTrend(chartPoints.slice(1),unit,timeline.stages),currency,chartPoints[0].value,unit,range)
  const metric=(name,n)=>'<div class="metric"'+(name==='结余'?' title="结余＝收入 − 支出。账户间转账不计入收支，汇率折算和资产重估在净资产变动中单列。"':'')+'><span class="muted">'+name+'</span><strong class="'+amountTone(n)+'">'+money(n||0)+'</strong></div>'
  const currentStart=snapshot && !projected ? cycleStart(lastCycle,end) || monthStart(end) : ctx.from
  const flow=currentStart===ctx.from?r:report(ledger,{...ctx,from:currentStart})
  const cashRange=wideForecast(range)?{...range,start:recentStart(defaultKey,end)||start,end:end===today?trendForecastEnd(lastCycle):end}:range
  const outlook=u.hideBalances?'':'<div class="cashWindow">'+nextCash(funds,cashRange)+'</div>'
  const monthly='<section class="flowSummary"><div class="spread summaryHeader"><h2>'+
    (snapshot && projected?'明日至所选日收支':projected?'期间收支 · 含预计':!snapshot && accountCycle==='custom'?'期间收支':'本期收支')+'<small class="flowDates">'+currentStart.slice(5)+' 至 '+end.slice(5)+'</small>'+'</h2>'+
    button('收支明细 ›',()=>{
      selectDates(currentStart,end)
      if (!projected && currentStart===cycleStart(lastCycle,end) && (snapshot || accountCycle!=='custom')) period=lastCycle
      u.analysis('tx','profit')
    },'link')+'</div><div class="monthlyStats">'+metric('收入',flow.income)+metric('支出',-flow.expense)+
    metric('结余',flow.profit)+'</div></section>'
  return '<div class="home"><div class="overview homeTop'+(projected?' estimatedHome':'')+(start>day(today,1)?' estimatedOpening':'')+'"><section class="panel hero">'+
    '<div class="worthBody'+(snapshot?'':' rangeBody')+'"><div class="worthFigures">'+figures+outlook+monthly+'</div>'+
    '<div class="worthTrend">'+controls+chartBody+'</div></div></section>'+
    '</div></div>'+
    (showBalanceReport && canCompare?'<section id="balanceReport">'+
      button('收起报表',()=>{showBalanceReport=false;render()},'link noprint')+
      reports({...ctx,from:currentStart},'balance')+'</section>':'')+
    accounts({...ctx,from:currentStart,accountReport:r})+(projected?fundsView(funds):'')
}

function bars(to) {
  let data = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(to)
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() + i - 5)
    let first = d.toISOString().slice(0, 10)
    d.setUTCMonth(d.getUTCMonth() + 1)
    return [
      first.slice(0, 7),
      report(db, { member, currency, from: first, to: i === 5 ? to : day(d.toISOString().slice(0, 10), -1) }),
    ]
  })
  const values = data.flatMap(([, r]) => [r.income, r.expense])
  const hi = Math.max(0, ...values), lo = Math.min(0, ...values)
  const raw = (hi - lo || 3) / 3
  const unit = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * unit >= raw) * unit
  const top = Math.ceil(hi / step) || (lo ? 0 : 3), bottom = Math.floor(lo / step)
  const scale = 100 / ((top - bottom) * step)
  const baseline = -bottom * step * scale
  const ticks = Array.from({ length: top - bottom + 1 }, (_, i) => {
    const n = top - i
    return '<span class="' + (n === 0 ? 'zero' : '') + '" style="top:' + (i * 100 / (top - bottom)) +
      '%"><small>' + (n * step).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '</small></span>'
  }).join('')
  return (
    '<div class="incomePlot"><div class="monthGrid" aria-hidden="true">' + ticks + '</div>' +
    '<div class="monthBars">' +
    data
      .map(([month, r], i) => {
        const label = month.slice(0, 4) + ' 年 ' + Number(month.slice(5)) + ' 月'
        const bars = ['income', 'expense']
          .map(
            (k) =>
              '<i style="background:var(--' + k + ');bottom:' + (baseline + Math.min(0, r[k]) * scale) +
              '%;height:' + Math.abs(r[k]) * scale + '%"></i>',
          )
          .join('')
        const stats = [
          ['收入', r.income, 'moneyIn'],
          ['支出', r.expense, 'moneyOut'],
          ['结余', r.profit, ''],
        ]
        return (
          '<button type="button" class="monthBar" data-month="' + month + '" aria-label="' +
          label +
          '，' +
          stats.map(([k, v]) => k + money(v)).join('，') + (r.income>0 ? '，结余率 '+pct(r.profit/r.income) : '') +
          '" aria-expanded="false"><span class="pair">' +
          bars +
          '</span><small>' +
          month.slice(5) +
          '月</small>' +
          '<span class="monthTip" style="--anchor:' + ((i + 0.5) * 100 / 6) + '%" role="tooltip"><b>' +
          label +
          ' · ' +
          currency +
          '</b>' +
          stats
            .map(([k, v, tone]) => '<span>' + k + '<b class="' + tone + '">' + money(v) + '</b></span>')
            .join('') +
          (r.income > 0 ? '<span>结余率<b>'+pct(r.profit/r.income)+'</b></span>' : '') +
          '</span></button>'
        )
      })
      .join('') +
    '</div></div>'
  )
}
let barDragged = false
document.addEventListener('pointerdown', () => { barDragged = false })
document.addEventListener('pointermove', e => {
  if (e.pointerType !== 'touch' || !e.target.closest('.monthBar')) return
  const bar = document.elementFromPoint(e.clientX,e.clientY)?.closest('.monthBar')
  if (bar && bar !== e.target.closest('.monthBar')) barDragged = true
  if (barDragged) showBar(bar)
})
function showBar(target) {
  const current = $('.monthBar[aria-expanded="true"]')
  if (current !== target) current?.setAttribute('aria-expanded', 'false')
  if (target) {
    target.classList.toggle('tipBelow', target.getBoundingClientRect().top < 180)
    target.setAttribute('aria-expanded', 'true')
  }
}
document.addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch') return
  const bar = e.target.closest('.monthBar')
  if (bar) showBar(bar)
})
document.addEventListener('pointerout', (e) => {
  if (e.pointerType !== 'touch' && e.target.closest('.monthBar') && !e.relatedTarget?.closest?.('.monthBar'))
    showBar(null)
})
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.monthBar')) showBar(null)
})
document.addEventListener('focusin', (e) => {
  if (e.target.closest('.monthBar') && e.target.matches(':focus-visible')) showBar(e.target)
})
document.addEventListener('focusout', (e) => {
  if (e.target.matches('.monthBar')) showBar(null)
})
let timeline,
  view = '',
  anchor = today,
  selectedDay = '',
  calendarMonth = '',
  folded = compactNav.matches
const assetPages = ['accounts', 'assets']
const monthStart = (d) => d.slice(0, 8) + '01'
const monthMove = (d, n) => {
  const x = new Date(monthStart(d))
  x.setUTCMonth(x.getUTCMonth() + n)
  return x.toISOString().slice(0, 10)
}
const beginning = (d) => day(d, -((new Date(d).getUTCDay() + 6) % 7))
const controls = {
  tx: [
    ['', '明细'],
    ['plan', '现金规划'],
    ['profit', '收支'],
    ['tags', '标签'],
    ['cash', '现金流'],
  ],
}
function accountHome() {return page==='accounts' && !view}
function firstSteps() {
  return '<section class="panel firstSteps"><div><h2>从第一个账户开始</h2><p>填一个账户的当前余额，净资产和现金预测就会出现。之后每次收支只需记一笔。</p></div><div class="row">'+
    button('＋ 新增账户',()=>accounts(options(),'new'),'primary')+button('导入已有账本',()=>go('exchange'))+
    button('先看演示账本',()=>{location.href='?book=demo'})+'</div></section>'
}
function selectDates(start,end) {
  resetLedgerWindow()
  chartWindow=null
  from=start
  to=anchor=end
  if(page==='accounts') { currentBalance=false }
  period='custom'
  selectedDay=calendarMonth=''
}
function setTime(mode, date, repaint=true) {
  resetLedgerWindow()
  const year = Number(date.slice(0, 4))
  let a = date,
    b = date
  if (mode === 'stage') {
    const t = timeline.stages.find((t) => t.a <= date && t.b >= date)
    if (!t) {
      toast('该日期没有对应阶段，请从阶段列表选择')
      render()
      return
    }
    a = t.a
    b = t.b
  } else if (mode === 'year') {
    a = year + '-01-01'
    b = year + '-12-31'
  } else if (mode === 'age') {
    const y = year - Number(date.slice(4) < timeline.marker)
    a = y + timeline.marker
    b = day(y + 1 + timeline.marker, -1)
  } else if (mode === 'quarter') {
    a = monthMove(date, -((Number(date.slice(5, 7)) - 1) % 3))
    b = day(monthMove(a, 3), -1)
  } else if (mode === 'month') {
    a = monthStart(date)
    b = day(monthMove(a, 1), -1)
  } else if (mode === 'week') {
    a = beginning(date)
    b = day(a, 6)
  } else if (mode === 'all') {
    if (accountHome() && !currentBalance) accountCycle='custom'
    a = firstHistoryDate()
    b = today
  }
  if (accountHome() && b>addMonths(today,36)) return toast('请选择三年内的预测日期')
  if (accountHome()) {
    const first=firstHistoryDate()
    if (b<first) {render();return toast('最早记录为 '+first)}
    if (a<first) a=first
    chartWindow=null
  }
  if (accountHome() && currentBalance) {
    setSnapshot(a<=today && b>today?today:b)
    return render()
  }
  if (page==='accounts') { currentBalance=false }
  if (page==='investments') resetInvestmentSpan()
  anchor = date
  period = mode
  from = a
  to = a <= today && b > today ? today : b
  selectedDay = ''
  calendarMonth = ''
  if (repaint) render()
}
function chooseUnit(unit,date) {
  if (statisticsUnits.includes(unit)) {
    rememberCycle(unit)
    if (accountHome()) {
      cycleDate(date)
      return render()
    }
  }
  setTime(unit,date)
}
function choose(mode) {
  if (mode==='now') return go('accounts')
  if (mode === 'stage' && !timeline.stages.length) {
    toast('暂时无法读取 Wenrui OS 阶段，请刷新重试')
    render()
    return
  }
  if (mode === 'custom') {
    modal(
      '自定义日期',
      '<div class="fields">' +
        field('开始', 'from', from, 'date') +
        field('结束', 'to', to, 'date') + '</div>',
      (x) => {
        if (!x.from || !x.to || x.from > x.to) throw Error('请核对日期')
        if (accountHome() && x.to>addMonths(today,36)) throw Error('请选择三年内的预测日期')
        if (page==='investments') resetInvestmentSpan()
        selectDates(x.from,x.to)
        render()
      },
    )
    render()
    return
  }
  if (mode === 'stage' && !timeline.stages.some((s) => s.a <= anchor && s.b >= anchor)) {
    modal(
      '选择阶段',
      field(
        '阶段',
        'stage',
        '',
        'select',
        timeline.stages.map((s) => [s.a, s.a.slice(0, 4) + ' · ' + s.name]),
      ),
      (v) => chooseUnit('stage', accountHome()?timeline.stages.find(s=>s.a===v.stage).b:v.stage),
    )
    render()
    return
  }
  chooseUnit(mode, anchor)
}
function pastRows(data) {
  const info = data.settings.find((x) => x.id === 'moze')
  if (info?.full) return data.settings.filter((g) => g.id.startsWith('zero-')).flatMap((g) => g.items)
  return info
    ? data.settings
        .filter((g) => g.id.startsWith('moze-history-'))
        .flatMap((g) => g.items)
        .filter((t) => t.date < info.start)
    : []
}
function showToday() {
  setTime('month',today,false)
  selectedDay=today
  folded=compactNav.matches
}
function restoreToday() {
  if(page==='tx' && !view) showToday()
  else restorePeriod(today)
  render()
}
function timebar(filter) {
  const t = timeline.stages.findIndex((t) => t.a===from)
  const y = Number(from.slice(0, 4))
  const label =
    period === 'age'
      ? y - timeline.origin + ' 岁'
      : period === 'year'
        ? y + ' 年'
        : period === 'month'
          ? from.slice(0, 7)
          : period === 'day'
            ? from
            : period === 'quarter'
              ? y + ' Q' + Math.ceil(+from.slice(5, 7) / 3)
              : period === 'all'
                ? '全部时间'
                : from + ' 至 ' + to
  const shift = (n) => {
    if (period === 'stage') {
      const item = timeline.stages[t + n]
      if (item) setTime(period, item.a)
      else toast('已到阶段边界')
      return
    }
    const units = { year: 12, age: 12, month: 1, quarter: 3 }
    let target =
      period === 'age'
        ? y + n + timeline.marker
        : units[period]
          ? monthMove(from, n * units[period])
          : day(from, n * (period === 'week' ? 7 : 1))
    setTime(period, target)
  }
  const jump = () =>
    modal('跳转日期', field('日期', 'date', anchor, 'date'), (v) => {
      if (!v.date) throw Error('请选择日期')
      setTime(['custom', 'all'].includes(period) ? 'day' : period, v.date)
    })
  const options = [
    ['stage', '阶段'],
    ['year', '年'],
    ['age', '岁'],
    ['quarter', '季'],
    ['month', '月'],
    ['week', '周'],
    ['day', '日'],
    ['all', '全部时间'],
    ['custom', '自定义日期'],
  ]
  const home = accountHome()
  if (home) {
    const date=button('截至 '+(to===today?'今天':to)+(to>today?' · 预计':'')+'',()=>choosePoint(),'snapshotDate')
    const baseline=day(from,-1)
    const short=baseline.slice(0,4)===to.slice(0,4)?baseline.slice(5).replace('-','/'):baseline.replaceAll('-','/')
    const relative=accountCycle==='custom'?'指定日':({day:'前一日',week:'上周末',month:'上月末',year:'上年末',stage:'阶段开始前'})[lastCycle]
    const intro=currentBalance?'从本期开始统计至 '+to:'以 '+baseline+' 日末余额为期初，统计 '+from+' 至 '+to
    const compare=currentBalance?button('＋ 对比',()=>choosePoint(true),'compareAdd'):
      '<span class="comparisonControl" title="'+intro+'">'+button('较'+relative+' '+short+'',()=>choosePoint(true),'compareStart')+
      button('×',()=>{accountCycle='off';setSnapshot(to);render()},'clearCompare').replace('<button','<button aria-label="取消对比" title="取消对比"')+'</span>'
    const cycles=[['day','按日统计'],['week','按周统计'],['month','按月统计'],['year','按年统计']]
    if (timeline.stages.length) cycles.push(['stage','按阶段统计'])
    const menu=filter('统计周期',lastCycle,cycles,choose).replace('<select','<select title="'+(currentBalance?'本期收支与现金变化 · '+(cycleStart(lastCycle,to)||monthStart(to))+' 至 '+to:intro)+'"')
    const filters=compare+assetScopeSwitch()
    const optionsPanel=compactNav.matches?'<details class="phoneFilters"><summary>'+(currentBalance?'对比与范围':'较 '+short)+(excludeFixed?' · 已筛选':'')+'</summary><div>'+filters+'</div></details>':filters
    return '<div class="timebar accountTime">'+date+menu+optionsPanel+'</div>'
  }
  const menu=filter('时间范围',period,options.filter(([k])=>
    k==='all'||k==='custom'||(statisticsUnits.includes(k) && (k!=='stage'||timeline.stages.length))),choose)
  const step = !['all', 'custom'].includes(period)
  return (
    '<div class="timebar">' +
    menu +
    (step ? button('‹', () => shift(-1), 'step') : '') +
    ((period === 'all') ? '' : period === 'stage'
      ? filter(
          '跳转阶段',
          from,
          timeline.stages.map((s) => [s.a, s.a.slice(0, 4) + ' · ' + s.name]),
          (v) => setTime('stage', v),
        )
      : button(period === 'week' && page === 'tx' && !view ? from + ' 至 ' + day(from, 6) : label, period === 'custom' ? () => choose('custom') : jump, 'datepick')) +
    (step ? button('›', () => shift(1), 'step') : '') +
    button('今天', () => restoreToday()) +
    '</div>'
  )
}
function sections() {
  if (assetPages.includes(page))
    return (
      '<div class="modes noprint">' +
      assetPages
        .map((k) => button(k === 'accounts' ? '账户总览' : pages[k], () => go(k), page === k ? 'chosen' : ''))
        .join('') +
      '</div>'
    )
  if ((page === 'tx' || page === 'budget')) {
    const active = page === 'budget' || view ? 'profit' : ''
    const tabs = [['','明细'],['profit','报表']]
    return '<nav class="modes noprint" aria-label="流水视图">' + tabs.map(([key,text]) =>
      button(text, () => options().analysis('tx',key),
        active === key ? 'chosen' : '',active === key)).join('') + '</nav>'
  }
  if (!controls[page]) return ''
  return (
    '<div class="modes noprint">' +
    controls[page]
      .map(([key, text]) =>
        button(
          text,
          () => {
            view = key
            if (page === 'tx') history.replaceState(null, '', key === 'plan' ? '#plan' : '#tx')
            selectedDay = ''
            calendarMonth = ''
            render()
          },
          view === key ? 'chosen' : '',
        ),
      )
      .join('') +
    '</div>'
  )
}
function calendar(u, filter) {
  const {accept,index}=u.desktop?ledgerScope(u):{accept:()=>true}
  if(index) u={...u,transactionIndex:index}
  const first = from
  const end = period === 'month' ? day(monthMove(first, 1), -1)
    : period === 'week' ? day(first, 6)
    : period === 'stage' ? timeline.stages.find(t => t.a === first)?.b || to : to
  const next = day(end, 1)
  const span = (Date.parse(next) - Date.parse(first)) / 86400000
  const byDate = new Map()
  const add = (date, income, expense, extra = false) => {
    let row = byDate.get(date) || { income: 0, expense: 0, n: 0, extra: false }
    row.n++
    row.income += income
    row.expense += expense
    row.extra ||= extra
    byDate.set(date, row)
  }
  const past = pastRows(db).filter((t) => accept(t) && t.date >= first && t.date < next && (!member || member === 'me'))
  for (const t of past) {
    const include = t.currency === currency
    add(
      t.date,
      include && ['收入', '返现', '奖励'].includes(t.type) ? t.amount : 0,
      include && ['支出', '退款', '利息', '手续费'].includes(t.type) ? -t.amount : 0,
      !include,
    )
  }
  const transactions = new Map(db.tx.map((t) => [t.id, t]))
  const types = new Map(db.accounts.map((a) => [a.id, a.type]))
  const periodReport = report(db, { ...u, from: first, to: end })
  for (const { id, amounts } of periodReport.journal) {
    const t = transactions.get(id)
    if (!accept(t) || (!u.desktop && t.settlement) || t.id.startsWith('opening-') || !amounts.some(Boolean)) continue
    let income = 0,
      expense = 0
    t.lines.forEach((l, i) => {
      if (types.get(l.account) === 'expense') expense += amounts[i]
      if (types.get(l.account) === 'income') income -= amounts[i]
    })
    add(t.date, income, expense)
  }
  if (!member || member === 'me')
    for (const g of db.settings.filter((g) => g.id.startsWith('scheduled-') || g.id === 'card-posting'))
      for (const t of g.items) if (accept(t) && t.date >= first && t.date < next) add(t.date, 0, 0, true)
  const years = period === 'all' ? '' : yearLinks(u,accept)
  const dates = (start, stop) => {
    let grid = '<div class="days">' +
      Array.from('一二三四五六日', d => '<small>' + d + '</small>').join('') +
      '<i></i>'.repeat((new Date(start).getUTCDay() + 6) % 7)
    for (let d = start; d <= stop; d = day(d, 1)) {
      const r = byDate.get(d)
      grid += '<button type="button" aria-label="' + d + '" class="' +
        (selectedDay === d ? 'picked' : d === today ? 'now' : '') +
        '" aria-pressed="' + (selectedDay === d) + '" data-cb="' +
        (callbacks.push(() => {
          ledgerFocus=null
          selectedDay = selectedDay === d ? '' : d
          render()
          const frame = $('.ledgerFrame')
          if (frame && frame.getBoundingClientRect().top < 0) frame.scrollIntoView({ block: 'start' })
          $('.days [aria-label="' + d + '"]')?.focus({ preventScroll: true })
        }) - 1) +
        '"><b>' + Number(d.slice(8)) + '</b>' +
        (r?.income ? '<span class="moneyIn">●</span>' : '') +
        (r?.expense ? '<span class="moneyOut">●</span>' : '') +
        (r && ((!r.income && !r.expense) || r.extra) ? '<span>•</span>' : '') +
        '</button>'
    }
    return grid + '</div>'
  }
  let body = ''
  if (span === 1) {
    body = '<div class="oneDay">' + first + ' · 星期' + '日一二三四五六'[new Date(first).getUTCDay()] + '</div>'
  } else if (period === 'week' || period === 'month') {
    body = dates(first, end)
  } else {
    const long = span > 62
    const active = new Map()
    for (const [date, row] of byDate) {
      const key = date.slice(0, 7)
      active.set(key, (active.get(key) || 0) + row.n)
    }
    const blocks = new Map()
    for (let m = monthStart(first); m <= end; m = monthMove(m, 1)) {
      const y = m.slice(0, 4), key = m.slice(0, 7)
      const start = m < first ? first : m, last = day(monthMove(m, 1), -1)
      const stop = last > end ? end : last
      const label = y + ' 年 ' + Number(m.slice(5, 7)) + ' 月'
      const open = calendarMonth === m
      const title = long ? button(label + '　' + (active.get(key) || 0) + ' 笔　' + (open ? '⌃' : '﹀'), () => {
        calendarMonth = open ? '' : m
        selectedDay = ''
        render()
      }, 'rangeMonth' + (open ? ' chosen' : '')).replace('<button ', '<button aria-expanded="' + open + '" ')
        : '<b class="rangeLabel">' + label + '</b>'
      blocks.set(y, (blocks.get(y) || '') + title + (!long || open ? dates(start, stop) : ''))
    }
    for (const [y, months] of blocks) {
      body += blocks.size > 2
        ? '<details class="calYear"' + (calendarMonth.startsWith(y) ? ' open' : '') + '><summary>' + y + ' 年</summary>' + months + '</details>'
        : months
    }
  }
  const calendarBody = '<div class="calContent' + (folded ? ' folded' : '') + '">' + body +
    (past.length && !db.settings.some((x) => x.full)
      ? '<small>早期明细按所选原币显示收支，不含待核记录。其他币种用圆点标记。</small>' : '') +
    '</div>'
  let html = '<div class="ledgerFrame"><aside class="ledgerAside"><section class="panel cal">' +
    timebar(filter) +
    (span > 1 && !['month', 'week', 'custom'].includes(period)
      ? '<div class="rangeBounds">' + first + ' 至 ' + end + ' · ' + span + ' 天</div>' : '')
  const scope = selectedDay ? { ...u, from: selectedDay, to: selectedDay } : { ...u, to: end }
  const totals = selectedDay
    ? [byDate.get(selectedDay)].filter(Boolean)
    : [...byDate.entries()].filter(([d]) => d >= from && d <= end).map(([, x]) => x)
  const net=totals.reduce((s,x)=>s+x.income-x.expense,0)
  html +=
    '<div class="calTools">' +
    (selectedDay
      ? button(
          (u.desktop && selectedDay===today?'今天 · ':'') + selectedDay + ' · 查看全期',
          () => {
            ledgerFocus=null
            selectedDay = ''
            render()
          },
          'link',
        )
      : '<span>' + (period === 'month' ? '当月收支' : span === 1 ? '当日收支' : '区间收支') + '</span>') +
    button(
      folded ? '展开日历 ﹀' : '收起日历 ︿',
      () => {
        folded = !folded
        render()
      },
      'foldCal',
    ) +
    '</div><div class="daySummary"><span>收入 <b class="moneyIn">' +
    money(totals.reduce((s, x) => s + x.income, 0)) +
    '</b></span><span>支出 <b class="moneyOut">' +
    (u.desktop ? signedMoney(-totals.reduce((s,x)=>s+x.expense,0)||0,currency) : money(totals.reduce((s,x)=>s+x.expense,0))) +
    '</b></span>' +
    (u.desktop?'<span class="dayNet">'+(selectedDay===today?'今日':selectedDay?'当日':'本期')+'结余<b class="'+(net<0?'moneyOut':net>0?'moneyIn':'')+'">'+money(net||0)+'</b></span>':'') +
    '</div>'
  return (
    html + calendarBody +
    (years ? '<details class="yearPicker"><summary>按年查看</summary>' + years + '</details>' : '') +
    '</section></aside><div class="ledgerBody">' +
    books({ ...scope, accountPicker:filter, ...(u.desktop?ledgerFocus:null), chosenDay: u.desktop && ledgerFocus?'':selectedDay, ledgerChart:u.desktop?ledgerChart:null }) +
    '</div></div>'
  )
}
function previousBudgets(u) {
  const rows = db.settings
    .filter((g) => g.id.startsWith('moze-budget-'))
    .flatMap((g) => g.items)
    .filter((x) => x.start <= to && x.end >= from && (!member || member === 'me'))
    .sort((a, b) => b.start.localeCompare(a.start))
  if (!rows.length) return ''
  return (
    (u.desktop?'<details class="panel previousBudgets"><summary>':'<section class="panel"><h2>') +
    '历史预算 · '+rows.length+(u.desktop?'</summary>':'</h2>') +
    table(
      ['期间', '分类', '项目', '原始限额'],
      rows.map((x) => [
        esc(x.start + ' 至 ' + x.end),
        esc(x.sub || x.category || '总预算'),
        esc(x.project === 'NO_PROJECT' ? '' : x.project),
        esc(x.currency + ' ' + x.amount) + (x.rollover ? ' · 滚存' : ''),
      ]),
    ) +
    (u.desktop?'</details>':'</section>')
  )
}
function showYear(year) {
  page = 'tx'
  view = ''
  history.replaceState(null, '', '#tx')
  setTime(year ? 'year' : 'all', year ? year + '-01-01' : today)
  pageScroller().scrollTo(0, 0)
}
function yearLinks(u,accept=()=>true) {
  const counts = new Map(),
    owners = new Set(
      db.accounts.filter((a) => !member || a.owner === member || a.shares?.[member]).map((a) => a.id),
    )
  for (const t of [...u.past, ...db.tx]) {
    if (!accept(t) || t.date > today || (!u.desktop && t.settlement) || t.id.startsWith('opening-')) continue
    if (t.lines ? !t.lines.some((l) => owners.has(l.account)) : member && member !== 'me') continue
    const year = t.date.slice(0, 4)
    counts.set(year, (counts.get(year) || 0) + 1)
  }
  if (counts.size < 2) return ''
  return (
    '<div class="years">' +
    button('全部流水', () => showYear(''), period === 'all' ? 'active' : '') +
    [...counts]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([y, n]) =>
        button(
          y + ' · ' + n + ' 笔',
          () => showYear(y),
          period === 'year' && from.startsWith(y) ? 'active' : '',
        ),
      )
      .join('') +
    '</div>'
  )
}
function content(u, info, filter) {
  const old = info && !info.full && from < info.start
  const hint = old
    ? '<p class="muted">早期明细与消费分类按原币查看。完整分录从 ' +
      esc(info.start) +
      ' 开始，往来款仅含此后变动。</p>'
    : ''
  if (view === 'plan') return planning(u)
  if (u.desktop && page==='tx' && view==='cash')
    return hint+'<div class="mrToolbar">'+button('‹ 收支总览',()=>u.analysis('tx','profit'),'link')+'<h2>现金流</h2></div>'+reports(u,'cash')
  if (u.desktop && (page==='budget' || (page==='tx' && ['profit','tags'].includes(view)))) {
    const kind=page==='budget'?'budget':view==='tags'?'tag':'category'
    return hint+insights(u,kind)+(kind==='budget'?wealth(u)+previousBudgets(u):
      kind==='category' && !(old && to<info.start)?'<details class="reportDetail"><summary>全部收支与同期比较</summary>'+
        reports(u,'profit')+'</details>':'')
  }
  if (view === 'tags') return insights(u, true)
  if (view === 'profit')
    return (
      insights(u) +
      (old && to < info.start
        ? hint
        : hint +
          '<details class="reportDetail"><summary>全部收支与同期比较</summary>' +
          reports(u, view) +
          '</details>')
    )
  if (page === 'tx' && !view) return hint + calendar(u, filter)
  if (old && to < info.start && ['overview', 'accounts', 'tx'].includes(page)) {
    return hint + books(u)
  }

  if (!u.desktop && view === 'worth') {
    const r = report(db, u)
    const base=r.openingNet
    const detailAmount=n=>money(n)
    const parts=worthComponents(r,0)
    const high = Math.max(1, ...parts.map(([, v]) => Math.abs(v)))
    return (
      hint +
      '<section class="panel family"><small>' +
      esc(from) +
      ' 至 ' +
      esc(to) +
      '</small><strong class="total">' +
      (r.netChange < 0 ? '减少 ' : r.netChange > 0 ? '增加 ' : '持平 ') + money(Math.abs(r.netChange)) +
      '</strong><div class="spread"><span>期初 ' +
      detailAmount(base) +
      '</span><span>期末 ' +
      detailAmount(r.net) +
      '</span></div><div class="distribution">' +
      parts
        .map(
          ([k, v]) =>
            '<div><div class="spread"><span>' +
            k +
            '</span><b class="' +
            (v < 0 ? 'out' : 'in') +
            '">' +
            (v > 0 ? '+' : '') +
            money(v) +
            '</b></div><div class="track"><i style="width:' +
            (Math.abs(v) * 100) / high +
            '%;background:' +
            (v < 0 ? 'var(--short)' : 'var(--surplus)') +
            '"></i></div></div>',
        )
        .join('') +
      '</div></section><details class="reportDetail"><summary>余额明细与同期比较</summary>' +
      reports(u, view) +
      '</details>'
    )
  }
  if (page === 'exchange' && view) {
    const back = button('‹ 返回设置', () => go('exchange'), 'link')
    return (
      back +
      (['income', 'expense', 'equity'].includes(view) ? accounts({ ...u, category: view }) : reports(u, view))
    )
  }
  if (view) return hint + reports(u, view)
  if(page==='wallet')return wallet(u,true)
  if (partyPage(page)) return u.desktop?accounts({...u,partyType:page==='receivables'?'应收款':'应付款'}):overview(u)
  if (page === 'accounts') return hint + overview(u)
  if (page === 'investments') return investments(u) + accounts({ ...u, selectedBroker: activeBroker() })
  if (page === 'exchange') {
    if (!backup) refreshBackup()
    return accounts(u) + exchange(u)
  }
  return wealth(u) + (page === 'budget' ? previousBudgets(u) : '')
}
window.addEventListener('scroll', () => document.documentElement.classList.toggle('hasScroll', scrollY > 0), {
  passive: true,
})
const scene = $('.bootBrand .scene')

const accountMenu = document.createElement('div')
accountMenu.className = 'accountMenu'
accountMenu.popover = 'auto'
accountMenu.setAttribute('role','menu')
document.body.append(accountMenu)
function openAccountMenu(row, x, y) {
  const entries = []
  if (row.matches('.bankLine')) {
    entries.push([row.dataset.actionLabel || '查看流水', row.querySelector('.bankMain,.debtTitle')])
    for (const b of row.querySelectorAll('.bankActions button')) entries.push([b.textContent,b])
  } else {
    const item = row.parentElement
    const fixed = item.matches('.fixedItem')
    entries.push([item.open ? '收起' : fixed ? '查看详情' : '展开账户', row])
    if (fixed) for (const b of item.querySelectorAll('.itemBody button')) {
      if (['编辑','记录估值','记录维护'].includes(b.textContent) && !entries.some(([name])=>name===b.textContent)) entries.push([b.textContent,b])
    }
  }
  showActions(entries.map(([name,target])=>[name,()=>target.click()]),x,y)
}
function showActions(entries,x,y) {
  accountMenu.replaceChildren()
  for (const [name, target] of entries) {
    const b = document.createElement('button')
    b.type = 'button'
    b.setAttribute('role','menuitem')
    b.textContent = name
    b.onclick = () => { accountMenu.hidePopover(); target() }
    accountMenu.append(b)
  }
  accountMenu.dataset.scroll = scrollY
  accountMenu.showPopover()
  accountMenu.style.left = Math.max(6,Math.min(x,innerWidth-accountMenu.offsetWidth-8))+'px'
  accountMenu.style.top = Math.max(6,Math.min(y,innerHeight-accountMenu.offsetHeight-8))+'px'
  accountMenu.firstChild.focus({preventScroll:true})
}
accountMenu.onkeydown = e => {
  if (!['ArrowUp','ArrowDown'].includes(e.key)) return
  e.preventDefault()
  const buttons = [...accountMenu.children]
  buttons[(buttons.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus()
}
document.addEventListener('contextmenu', e => {
  if (compactNav.matches || e.target.closest('.hiddenAmounts,.projectedAccounts') || !getSelection().isCollapsed || e.target.closest('input,select,textarea,[contenteditable],a')) return
  const row = e.target.closest('.bankLine, .bankCluster > summary, .fixedItem > summary')
  if (!row) return
  e.preventDefault()
  openAccountMenu(row,e.clientX,e.clientY)
})
document.addEventListener('click',e=>{
  const more = e.target.closest('.bankActions > summary')
  if (!more) return
  e.preventDefault()
  const box = more.getBoundingClientRect()
  openAccountMenu(more.closest('.bankLine'),box.left,box.bottom)
})
function highlightFlow(e) {
  const node=e.target.closest('[data-flow]')
  if (!node) return
  const flow=node.closest('.balanceFlow')
  const entering=e.type==='pointerover' || e.type==='focusin'
  if (!entering && e.relatedTarget?.closest?.('[data-flow]')?.dataset.flow===node.dataset.flow) return
  if (!entering && !node.classList.contains('lit')) return
  for (const el of flow.querySelectorAll('[data-flow]')) {
    el.classList.toggle('lit',entering && el.dataset.flow===node.dataset.flow)
  }
}
for (const type of ['pointerover','pointerout','focusin','focusout']) document.addEventListener(type,highlightFlow)
document.addEventListener('keydown',e=>{
  if (e.key!=='Escape') return
  const group=e.target.closest('.flowSide > .lit')
  if (!group) return
  group.querySelector('button').focus()
  group.closest('.balanceFlow').querySelectorAll('.lit').forEach(el=>el.classList.remove('lit'))
})
document.addEventListener('click', e=>{
  const segment = e.target.closest('.fxBar i')
  if (segment && !segment.closest('button')) segment.closest('.fxBar').parentElement.querySelector('.fxItem i.'+segment.className).closest('button').click()
  if (e.target.matches('.flowPage,.flowPage svg')) e.target.closest('[data-flow]').querySelector('button.link').click()
  const leaf=e.target.closest('path[data-leaf]')
  if (leaf) leaf.closest('.flowPage').querySelectorAll('.flowLeaf')[+leaf.dataset.leaf].click()
  const ribbon = e.target.closest('svg g[data-flow]')
  if (ribbon) ribbon.closest('.balanceFlow').querySelector('div[data-flow="'+ribbon.dataset.flow+'"] button').click()
})
function closeAccountMenu() {
  if (accountMenu.matches(':popover-open')) accountMenu.hidePopover()
}
window.addEventListener('resize',closeAccountMenu)
window.addEventListener('scroll',()=>{ if (Number(accountMenu.dataset.scroll)!==scrollY) closeAccountMenu() })
function positionAppMenu() {
  const head = $('.accountHeader .bar > .row'), rangeTime = $('.accountHeader .timebar')
  if (page==='investments') {
    const range=$('.filters .timebar')
    if(range) $('.bar > .row').append(range)
  }
  if (rangeTime) head.prepend(rangeTime)
  const menu = $('.osApps')
  if (!menu) return
  menu.open = false
  const settings = $('.settingsButton')
  if (compactNav.matches) {
    const bar=$('.main .bar')
    const title=bar.querySelector('.row')
    const strip=document.createElement('div')
    strip.className='phoneTools'
    const label=document.createElement('strong')
    label.textContent=partyPage(page)?pages[page]:page==='tx'?'交易':page==='accounts'?'账户':pages[page]
    if(title.querySelector('.badge')) label.insertAdjacentHTML('beforeend','<small>演示</small>')
    const drawer=$('.railInner footer')
    drawer.append(menu,$('.save'),$('.historyTools'))
    strip.append(title.querySelector('button.mobile'),label,...[$('.barActions .scope'),$('.balanceEye'),settings].filter(Boolean))
    // Outside the scrolling page, so nothing is fixed over the phone's status bar.
    $('#app').prepend(strip)
    const risk=$('.riskBadge')
    if(risk) bar.prepend(risk)
    const notice=$('.dateNotice')
    if(notice) bar.append(notice)
    if(page==='accounts') $('.pageFrame>.modes')?.remove()
  } else {
    const footer=$('.railInner footer')
    footer.append($('.save'),$('.balanceEye'),settings)
    const notice=$('.dateNotice')
    if(notice) $('.main .bar > .row').append(notice)
  }
}
compactNav.addEventListener('change', () => {
  if (!dialog.open)render()
  else dialog.addEventListener('close',render,{once:true})
})
let restoreAmounts
function toggleBalances() {
  hideTrend()
  showBar(null)
  closeAccountMenu()
  hideBalances=!hideBalances
  const risk=$('.riskBadge')
  if(risk)risk.classList.toggle('concealed',hideBalances)
  const eye=$('.balanceEye')
  eye.setAttribute('aria-pressed',String(hideBalances))
  eye.title=hideBalances?'显示页面金额':'隐藏页面金额'
  eye.setAttribute('aria-label',eye.title)
  if(hideBalances) restoreAmounts=maskBalances($('.main .pageBody'))
  else {
    restoreAmounts()
    restoreAmounts=undefined
  }
}
const pageScroller=()=>compactNav.matches ? $('.main') : window
function render() {
  const previousTop=$('.main')?.scrollTop || 0
  restoreAmounts?.()
  restoreAmounts=undefined
  closeAccountMenu()
  plots.length = 0
  hideTrend()
  if (!Object.hasOwn(pages, page) || page === 'overview') page = 'accounts'
  if (view==='worth') view=''
  if (!accountHome()) showBalanceReport=false
  if (!dialog.open) callbacks = []
  const u = options()
  const inlineSections = u.desktop && (page==='tx' || page==='budget')
  const nav = (k, label = pages[k]) =>
    (k === 'exchange'
      ? '<button title="设置与备份" aria-label="设置与备份" class="settingsButton '
      : '<button class="') +
    (page === k || (k==='tx' && inlineSections) || (k==='accounts' && (assetPages.includes(page)||partyPage(page))) ? 'active" aria-current="page' : '') +
    '" data-cb="' +
    (callbacks.push(() => go(k)) - 1) +
    '">' +
    icon(k) +
    (k === 'exchange' ? '<span>' + label + '</span>' : label) +
    '</button>'
  const filter = (name, value, opts, fn) =>
    '<select aria-label="' +
    name +
    '" data-change="' +
    (callbacks.push(fn) - 1) +
    '">' +
    opts
      .map(
        ([v, label]) =>
          '<option ' +
          (value === v ? 'selected' : '') +
          ' value="' +
          esc(v) +
          '">' +
          esc(label) +
          '</option>',
      )
      .join('') +
    '</select>'
  const showRange = !partyPage(page) && !(
    (!view && ['overview', 'exchange', 'tx', 'assets', 'insurance'].includes(page)) ||
    view === 'plan'
  )
  const b = book === 'demo'
  const imported = db.settings.find((x) => x.id === 'moze')
  let body
  try {
    if(u.compact && page==='accounts')u.paymentAlerts=riskList(u,includeBudget)
    body = (accountHome() && book==='personal' && !db.tx.length ? firstSteps() : '') + content(u, imported, filter)
  } catch (e) {
    console.error(e)
    body = '<p class="warning">' + esc(e.message) + '</p>' + button('查看账户和汇率', () => go('accounts'))
  }
  const collapsedGroups=new Map([...app.querySelectorAll('.accountColumns details.accountGroup')].map(el=>[el.dataset.sortId,el.open]))
  const expandedInstitutions=new Set([...app.querySelectorAll('.accountColumns [data-cluster][open]')].map(el=>el.dataset.cluster))
  app.innerHTML =
    '<nav class="rail" aria-label="主导航"><div class="railInner"><a class="logo" href="../" aria-label="WenruiOS · 返回首页" title="WenruiOS · 返回首页"><svg class="mark" xmlns="http://www.w3.org/2000/svg" width="112" height="26" viewBox="0 0 123 28" aria-hidden="true" fill="none" stroke="#172e52" stroke-width="3.55" stroke-linecap="round" stroke-linejoin="round"><path stroke="#245edb" d="M2.5 5.3 8.3 22 14 9.8 19.6 22 25.4 5.3"/><path stroke="#39aedc" d="M19.6 22 25.4 5.3"/><path d="M28.2 16.1h10.3c.1-3.8-2.1-6.1-5.4-6.1-3.2 0-5.6 2.6-5.6 6.1 0 3.9 2.5 6.3 6.1 6.3 1.8 0 3.2-.5 4.4-1.5M43.5 10.4V22m0-6.5c0-3.4 2-5.5 5-5.5 2.7 0 4.6 1.9 4.6 5v7M58.8 10.4V22m0-5.4c0-4.2 2-6.3 5.6-6.3M68.7 10.4v6.9c0 3.2 1.7 5.1 4.6 5.1 3 0 5-2.1 5-5.5m0-6.5V22M84.1 10.4V22"/><circle cx="84.1" cy="5" r="2.05" fill="#245edb" stroke="none"/><g stroke="#245edb"><ellipse cx="99" cy="13.7" rx="8.1" ry="8.8"/><path d="M120.2 7.1c-3.8-3.4-10-2.3-10 2 0 5.8 10.7 3.1 10.7 9 0 4.8-7.6 5.8-11.2 1.9"/></g></svg></a>' +
    '<div class="moneyNav">' +

    '<details class="osApps"><summary aria-label="Money · 切换应用" title="切换应用">' + (u.compact?'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">'+[0,1,2,3].map(i=>'<rect x="'+(2+i%2*9)+'" y="'+(2+Math.floor(i/2)*9)+'" width="6" height="6" rx="1"/>').join('')+'</svg><span>Apps</span>':icon('overview')+'<span>Money</span>') + '</summary><div><a class="appChoice" href="../time/"><span class="osAppLabel"><svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#245edb"/><g fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="16" cy="16" r="10.2"/><path d="M16 10.2V16l4 2.5"/></g></svg>Time</span></a><span class="appChoice" aria-current="true"><span class="osAppLabel"><svg width="20" height="20" viewBox="0 0 32 32" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="7" fill="#275ed0"/><path d="M7 13V10L21 6v7" fill="#8ee4e1"/><rect x="6" y="10" width="20" height="15" rx="3" fill="white"/><path d="M26 14h-5a3.5 3.5 0 0 0 0 7h5" fill="#275ed0"/><circle cx="21" cy="17.5" r="1.2" fill="white"/></svg>Money</span></span></div></details>' +
    '<div class="moneyTabs">' +
    nav('accounts', '账户') +
    nav('tx', u.desktop?'交易':'流水') +
    '</div></div><div class="moneySpecial">' +
    nav('investments', compactNav.matches ? '投资组合' : '投资') +
    nav('insurance', '保单') +
    (compactNav.matches ? nav('budget')+nav('receivables')+nav('assets')+nav('household')+nav('retirement') : '') +
    '</div>' +
    (u.desktop?'<div class="historyTools" role="group" aria-label="账本操作">'+historyTools(true)+'</div>'+riskButton(u,includeBudget,hideBalances,u.paymentAlerts)+dateNotice():'') +
    '<footer>' +
    nav('exchange') +
    (b
      ? '<small>虚构数据 · 刷新即复原</small>'
      : '') +
    '</footer></div></nav>' +
    '<main data-page="'+page+'" class="main' + (assetPages.includes(page) && !view ? ' accountHeader' : inlineSections ? ' ledgerHeader' : '') +
    '"><div class="spread bar"><div class="row">' +
    button('☰', () => $('.rail').classList.toggle('open'), 'mobile') +
    (u.desktop && partyPage(page) ? '' : '<h1>' +
    (view === 'worth'
      ? '净资产变化'
      : assetPages.includes(page) ? '资产与负债' : pages[page]) +
    '</h1>') +
    (inlineSections ? sections() : '') +
    (page==='assets'||partyPage(page) ? button('‹ 返回账户',()=>go('accounts'),'link backAccounts') : '') +
    (b ? '<span class="badge">演示账本</span>' : '') +
    '</div><div class="row barActions"><span class="save" role="status"></span>' +
    (u.desktop ?
      button('', toggleBalances, 'balanceEye',hideBalances)
        .replace('<button','<button aria-label="'+(hideBalances?'显示页面金额':'隐藏页面金额')+'" title="'+(hideBalances?'显示页面金额':'隐藏页面金额')+'"')
        .replace('</button>', '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="eyeSlash" d="M3 3L21 21"/></svg></button>') : '') +
    ((page !== 'exchange' || view) && page !== 'household'
      ? button(
          (db.members.find((m) => m.id === member)?.name || '家庭合计') + ' · ' + currency,
          () =>
            modal(
              '查看范围',
              '<div class="fields">' +
                field('成员', 'member', member, 'select', [
                  ['', '家庭合计'],
                  ...db.members.map((x) => [x.id, x.name]),
                ]) +
                field('显示币种', 'currency', currency, 'select', [
                  ['USD', 'USD'],
                  ['CNY', 'CNY'],
                ]) +
                '</div>' + (u.desktop?'<small>只影响折算和汇总，账户与交易保留实际币种。</small>':''),
              (v) => {
                member = v.member
                if (u.desktop && !planCurrency) planCurrency=currency
                currency = v.currency
                render()
              },
              '应用',
            ),
          'scope',
        )
      : '') +
    button(
          '＋ 记一笔',
          () =>
            editor(options(), {
              date: selectedDay || (period === 'day' ? from : today),
            }),
          'primary recordEntry',
        ) +
    '</div></div>' +
    '<div class="pageFrame">' +
    (inlineSections ? '' : sections()) +
    '<div class="pageBody">' +
    (failure
      ? '<section class="warning">未同步 · ' +
        esc(failure) +
        ' ' +
        (conflict ? '' : button('重试', () => {
          failure = ''
          render()
          flush()
        })) +
        button('导出未保存草稿', () => download('draft.json', JSON.stringify({ version: 1, data: db }))) +
        '</section>'
      : '') +
    (!showRange && (u.desktop || (!undo.length && !redo.length))
      ? ''
      : '<div class="spread filters"><div class="row">' +
        (showRange ? timebar(filter) : '') +
        (view === 'worth' ? button('‹ 返回账户', () => { view = ''; render() }, 'link') : '') +
        '</div><div class="row">' +
        (!u.desktop && page === 'budget' ? button('返回流水', () => go('tx')) : '') +
        (u.desktop?'':historyTools(false)) +
        '</div></div>') +
    body +
    '</div></div></main><div class="bottom mobile">' +
    nav('accounts', '账户') +
    nav('tx', '交易') +
    button(
      '记账',
      () =>
        editor(options(), {
          date: selectedDay || (period === 'day' ? from : today),
        }),
      'fab',
    ) +
    nav('investments', '投资') +
    nav('insurance', '保单') +
    '</div>'
  const dock = app.querySelector('.bottom.mobile')
  dock.setAttribute('role','navigation')
  dock.setAttribute('aria-label','主导航')
  for(const action of dock.querySelectorAll('button')){
    const label=action.textContent.trim()
    action.setAttribute('aria-label',label)
    action.title=label
    if(action.classList.contains('fab')) action.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 3v18M3 12h18"/></svg>'
    else action.replaceChildren(action.querySelector('svg'))
  }
  for(const el of app.querySelectorAll('.accountColumns details.accountGroup'))
    if(collapsedGroups.has(el.dataset.sortId))el.open=collapsedGroups.get(el.dataset.sortId)
  for(const el of app.querySelectorAll('.accountColumns [data-cluster]')) {
    if(expandedInstitutions.has(el.dataset.cluster)) el.open=true
  }
  $('.rail').prepend(scene)
  bindPlots()
  if (u.desktop && hideBalances) restoreAmounts=maskBalances($('.main .pageBody'))
  positionAppMenu()
  if(u.compact){
    const surface=pageScroller()
    surface.scrollTop=previousTop
    surface.addEventListener('scroll',closeAccountMenu,{passive:true})
  }
  status()
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  hideTrend()
  showBar(null)
  const menu = $('.osApps[open]')
  if (menu) {
    menu.open = false
    menu.querySelector('summary').focus()
  }
})
document.addEventListener('click', (e) => {
  const menu = $('.osApps[open]')
  if (menu && !e.target.closest('.osApps summary')) menu.open = false
  const bar = e.target.closest('.monthBar')
  if (bar) {
    if (e.pointerType === 'touch' && barDragged) return
    if (e.pointerType === 'touch' && bar.getAttribute('aria-expanded') !== 'true') return showBar(bar)
    page = 'tx'
    view = ''
    folded = false
    history.replaceState(null, '', '#tx')
    setTime('month', bar.dataset.month + '-01')
    pageScroller().scrollTo(0, 0)
    return
  }
  let el = e.target.closest('[data-cb]')
  if (
    !el &&
    !e.target.closest('input, label, button, a, select, textarea, summary') &&
    window.getSelection()?.isCollapsed
  ) {
    const row = e.target.closest(
      '.transactionRows tbody tr, .phoneEntry, .ledgerList .planned, .accountList tbody tr, .acctRow > .spread, .accountHistory tbody tr, .brokerRows > div',
    )
    el = row?.querySelector('button.link[data-cb]')
  }
  if (!el) {
    if (!e.target.closest('.rail')) $('.rail')?.classList.remove('open')
    return
  }
  try {
    callbacks[el.dataset.cb]?.(e)
  } catch (err) {
    if (dialog.open) dialog.querySelector('.error').textContent = err.message
    else toast(err.message)
  }
})
document.addEventListener('change', (e) => {
  if (e.target.dataset.change) callbacks[e.target.dataset.change](e.target.value)
})
async function init() {
  if (page && controls.tx.some(([key]) => key === page)) {
    view = page
    page = 'tx'
    selectedDay = ''
  }
  if (page==='tx' && view==='plan') {
    setSnapshot(day(today,30))
    view=''
    page='accounts'
  }
  if (page === 'history') page = 'tx'
  if (page === 'reports') {
    page = 'accounts'
    view = ''
  }
  timeline = { stages: [] }
  const time = fetch('/api/timeline')
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
  const r = await fetch(base + 'state')
  const data = await r.json()
  if (!r.ok) throw Error(data.error)
  rev = data.rev
  logs = data.logs
  saved = data.data
  db = saved
  if (!rev) {
    db = book === 'demo' ? demo(today) : chartOfAccounts({personal:true})
    check(db)
    flush()
  }
  if (!db.members.some((m) => m.id === member)) member = ''
  {
    if (!Object.hasOwn(pages,page) || page==='overview') page='accounts'
    let savedUnit
    try { savedUnit=localStorage.getItem(statisticsKey) } catch {}
    if (savedUnit==='stage') {
      timeline=(await time) || timeline
      if (!timeline.stages.length) toast('暂时没有可用阶段，本次按月统计')
    }
    if (statisticsUnits.includes(savedUnit) && (savedUnit!=='stage' || timeline.stages.length))
      accountCycle=lastCycle=savedUnit
    if (to===today) restorePeriod(today)
    if (page==='tx' && !view) showToday()
    if (rev && !compactNav.matches) importOutlook()
  }
  render()
  if (page !== 'exchange' && rev) refreshBackup()
  time.then((t) => {
    if (t) {
      timeline = t
      if (!dialog.open) render()
    }
  })
  if (location.hash.startsWith('#draft=')) {
    const text = decodeURIComponent(location.hash.slice(7))
    history.replaceState(null, '', '#tx')
    quick(options(), text)
  }
}
init().catch((e) => {
  app.innerHTML =
    '<div class="bootError" role="alert"><strong>无法打开账本</strong><p></p><button type="button" class="primary">重新加载</button></div>'
  app.querySelector('p').textContent = e.message
  app.querySelector('button').onclick = () => location.reload()
  console.error(e)
})

import { assetPicture } from './showcase.js'
import {statementHistory,loanCycles} from './cards.js'
import { accountLayout, availableForPlan, cashTree, currencyPrefix } from './accounts.js'
import { projectedLedger, usdCnyRate, convert, currencyConverter, shareCents, cents, decimal, report, dailyWorth, nativeBalance, isCash, categoryPath, dueAmount } from './ledger.js'
export { wealth, demoWealth, assetMetrics, projectRetirement, budgetResult, addMonths }
const DAY = 86400000,
  time = (d) => Date.parse(d + 'T00:00:00Z')
const days = (a, b) => Math.round((time(b) - time(a)) / DAY)
function addMonths(date, months) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, new Date(Date.UTC(y, m + months, 0)).getUTCDate())))
    .toISOString()
    .slice(0, 10)
}
// Monthly postings use the original purchase day, including after short months.
function monthlyDepreciation(x, end) {
  const months = (Number(end.slice(0,4))-Number(x.date.slice(0,4)))*12 +
    Number(end.slice(5,7))-Number(x.date.slice(5,7))
  let elapsed = addMonths(x.date,months)>end ? months-1 : months
  if (elapsed>=x.months) return x.cost-x.residual
  if (end===x.sold) {
    const start=addMonths(x.date,elapsed)
    elapsed+=days(start,end)/days(start,addMonths(x.date,elapsed+1))
  }
  return Math.round((x.cost-x.residual)*elapsed/x.months)
}
function assetMetrics(item, asOf, quotes = [], service = 0) {
  const sold = item.sold && item.sold <= asOf,
    end = sold ? item.sold : asOf
  const age = days(item.date, end)
  if (age < 0) return null
  const held = age + 1,
    cost = item.cost
  const basis = item.depreciationBase
  const depreciation = basis ? (end<basis.date ? 0 : monthlyDepreciation({...item,date:basis.date,cost:basis.amount},end))
    : item.autoDepreciate ? monthlyDepreciation(item,end) : item.depreciate
    ? Math.round(
        (cost - item.residual) * Math.min(1, age / days(item.date, addMonths(item.date, item.months))),
      )
    : 0
  const latest = quotes
    .filter((x) => x.date >= item.date && x.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date))
    .at(-1)
  const market = sold ? item.proceeds : (latest?.amount ?? null)
  const net = market == null ? null : cost - market
  return {
    held,
    sold,
    market,
    book: (basis && end>=basis.date ? basis.amount : cost) - depreciation,
    depreciation,
    daily: Math.round(cost / held),
    net: net == null ? null : Math.round(net / held),
    full: net == null ? null : Math.round((net + service) / held),
    perUse: item.uses && net != null ? Math.round((net + service) / item.uses) : null,
  }
}
function projectRetirement(plan, current) {
  const { age, retire, horizon, annual, employer, spend, pension } = plan
  const growth = 1 + plan.rate / 100,
    inflation = 1 + plan.inflation / 100
  const balances = [{ age, balance: current }]
  let balance = current
  for (let year = age; year < retire; year++) {
    balance = balance * growth + annual + employer
    balances.push({ age: year + 1, balance: Math.round(balance) })
  }
  const atRetirement = Math.round(balance)
  let needed = 0
  for (let year = retire; year < horizon; year++) {
    const draw = (spend - pension) * inflation ** (year - age)
    needed += Math.max(0, draw) / growth ** (year - retire + 1)
    balance = balance * growth - draw
    balances.push({ age: year + 1, balance: Math.round(balance) })
  }
  return {
    balances,
    atRetirement,
    needed: Math.round(needed),
    gap: Math.max(0, Math.round(needed) - atRetirement),
  }
}
function previous(date) {
  return new Date(time(date) - DAY).toISOString().slice(0, 10)
}
function periodStart(day,cycle) {
  return cycle==='week'?plusDays(day,-((new Date(time(day)).getUTCDay()+6)%7)):day.slice(0,7)+'-01'
}
function budgetPeriods(x,from,to) {
  const intersects=p=>p.start<=to && p.end>=from
  if (x.period==='daily' && x.cycle==='term') return x.terms.filter(intersects)
  if (x.period!=='daily' || x.cycle==='custom') {
    const end=['month','year'].includes(x.period)?previous(addMonths(x.start,x.period==='year'?12:1)):x.end
    return [{start:x.start,end}].filter(intersects)
  }
  const spans=[]
  let start=periodStart(x.start>from?x.start:from,x.cycle)
  while(start<=to) {
    const next=x.cycle==='week'?plusDays(start,7):addMonths(start,1)
    spans.push({start,end:previous(next)})
    start=next
  }
  return spans
}
function budgetResult(db, x, asOf=x.start, cache=new Map()) {
  const span=budgetPeriods(x,asOf,asOf)[0]
  const goal=x.period==='goal', entries=[]
  if (!span) return {start:asOf,end:asOf,goal,actual:0,entries}
  const {start,end}=span
  const key=JSON.stringify([x.currency,x.owner])
  if (!cache.has(key)) {
    const tx=new Map(db.tx.map(t=>[t.id,t]))
    const {journal}=report(db,{member:x.owner,currency:x.currency})
    cache.set(key,journal.map(({id,amounts})=>({t:tx.get(id),amounts})))
  }
  // Use the report's converted, ownership-adjusted postings for both totals and drill-down.
  const accounts=new Set(db.accounts.filter(a=>goal?['income','expense'].includes(a.type):
    a.type==='expense' && matchesBudget(db,x,a)).map(a=>a.id))
  let actual=0
  for (const {t,amounts} of cache.get(key)) {
    if (t.date<start || t.date>end || t.flow==='opening') continue
    if (x.period==='special' ? t.budgetId!==x.id : x.period==='daily' ? !!t.budgetId : x.project && t.project!==x.project) continue
    const amount=t.lines.reduce((n,line,i)=>accounts.has(line.account)?n+cents(amounts[i]):n,0)*(goal?-1:1)
    if (!amount) continue
    actual+=amount
    entries.push({t,amount})
  }
  return {start,end,goal,actual,entries}
}
// Spread whole cents. A partial projection includes only its elapsed days in each budget window.
export function budgetImpact(spans,date) {
  return spans.reduce((total,{start,end,amount})=>{
    if (date<start) return total
    if (date>=end) return total+amount
    const length=days(start,end)+1, elapsed=days(start,date)+1
    return total+Math.floor(amount/length)*elapsed+Math.min(elapsed,amount%length)
  },0)
}
const planPrefix = 'cash-plan-'
const periods = { once: '单次', week: '每周', month: '每月' }
const plusDays = (date, n) => new Date(time(date) + DAY * n).toISOString().slice(0, 10)
const planNature=p=>p.nature || (['信用卡还款','借款本金还款','贷款还本'].includes(p.name)?'principal':'operating')
function planRows(db,plans,today,end) {
  const used=new Set(), rows=[], accounts=new Map(db.accounts.map(a=>[a.id,a]))
  const recorded=db.tx.filter(t=>t.date>=today && t.date<=end)
  for(const p of plans) {
    const last=p.end && p.end<end?p.end:end
    for(let i=0,date=p.date;date<=last;i++) {
      if(date>=today && !p.skip.includes(date)) {
        const actual=recorded.find(t=>!used.has(t.id) && (t.source===p.id+':'+date ||
          (t.date===date && t.memo===p.name && t.lines.some(l=>{
            const a=accounts.get(l.account)
            return a.currency===p.currency && a.owner===p.owner && cents(l.amount)===p.amount &&
              (isCash(a) || (a.type==='liability' && planNature(p)==='operating'))
          }))))
        if(actual) used.add(actual.id)
        else rows.push({date,plan:p,value:p.amount})
      }
      if(p.repeat==='once') break
      date=p.repeat==='month'?addMonths(p.date,i+1):plusDays(p.date,7*(i+1))
    }
  }
  return rows
}
export function convertiblePlans(db,today,member,payable){
  const groups=new Map()
  for(const p of db.settings){
    if(!p.id.startsWith(planPrefix)||p.date<today||p.debt||p.bank||planNature(p)!=='operating'||
        (p.amount<0)!==payable||(member&&member!==p.owner)||(p.repeat!=='once'&&!p.end))continue
    const end=p.end||p.date
    const rows=planRows(db,[p],today,end)
    if(!rows.length||rows.length!==planRows({...db,tx:[]},[p],today,end).length)continue
    const key=JSON.stringify([p.owner,p.currency,p.name])
    if(!groups.has(key))groups.set(key,{name:p.name,owner:p.owner,currency:p.currency,ids:[],parts:[]})
    const group=groups.get(key)
    group.ids.push(p.id)
    group.parts.push(...rows.map(r=>({date:r.date,amount:Math.abs(r.value)})))
  }
  return [...groups.values()].map(g=>{
    g.parts.sort((a,b)=>a.date.localeCompare(b.date))
    return {...g,label:g.name+' · '+g.currency+' · '+g.parts.length+' 期 · '+g.parts[0].date}
  })
}
const livingId='monthly-living-usd'
function matchesBudget(db,x,a) {
  if (!x.categories && !x.category) return true
  return !!a && categoryPath(db.accounts,a).some(p=>x.categories?x.categories.has(p.id):p.id===x.category)
}
export function monthlyCategories(db,date) {
  return db.budgets.filter(x=>x.owner==='me' && x.currency==='USD' && x.period==='daily' &&
    x.cycle==='month' && x.category && x.start<=date)
}
function dailyBudgets(db,plans,today,end,member,currency) {
  const start=plusDays(today,1), cache=new Map(), totals=new Map()
  const config=currency==='USD' && (!member || member==='me') && db.settings.find(x=>x.id===livingId)
  const budgets=db.budgets.filter(x=>x.period==='daily' && x.currency===currency && (!member || x.owner===member))
  if(config) budgets.push({...config,period:'daily',cycle:'month',amount:config.expected})
  for(const item of budgets) {
    for(const span of budgetPeriods(item,start,end)) {
      const x=item.id===livingId?{...item,categories:new Set(monthlyCategories(db,span.end).map(b=>b.category))}:item
      if(config && x.owner===config.owner && x.id!==livingId && span.start>=config.start) continue
      const first=span.start<start?start:span.start
      const {actual}=budgetResult(db,x,span.start,cache)
      const scheduled=planRows(db,plans.filter(p=>p.owner===x.owner && p.amount<0 && planNature(p)==='operating' &&
        matchesBudget(db,x,db.accounts.find(a=>a.id===p.category))),today,span.end)
        .filter(r=>r.date>=span.start).reduce((s,r)=>s-r.value,0)
      const amount=Math.max(0,x.amount-actual-scheduled), n=days(first,span.end)+1
      for(let date=first;date<=end && date<=span.end;date=plusDays(date,1)) {
        const key=x.owner+':'+date
        if(!totals.has(key)) totals.set(key,{date,owner:x.owner,limits:new Map()})
        const {limits}=totals.get(key)
        const value=Math.floor(amount/n)+(days(first,date)<amount%n?1:0)
        limits.set(x.category||'',x.id===livingId?value:Math.max(value,limits.get(x.category||'')||0))
      }
    }
  }
  const rows=[]
  for(const {date,owner,limits} of totals.values()) {
    const value=limits.get('')??[...limits].reduce((s,[id,n])=>s+(categoryPath(db.accounts,db.accounts.find(a=>a.id===id)).some(a=>a.id!==id && limits.has(a.id))?0:n),0)
    if(value) rows.push({date,owner,value:-value,posted:'日常预算',budget:true})
  }
  return rows
}
// Build balanced entries on a disposable copy shared by the account report and trend.
export function accountForecast(db,today,end,member,includeBudget) {
  const result=projectedLedger(db,today,end)
  result.accounts=db.accounts.slice()
  const virtual=new Set()
  // Closing moves principal between liabilities. Only the interest changes net worth.
  for(const a of db.accounts){
    if(!a.loanPlan||a.archived||(member&&a.owner!==member))continue
    const plan=a.loanPlan
    for(const r of loanCycles(a)){
      if(r.date<=today||r.date>end)continue
      for(const key of ['principal','interest']){
        const source=r[key+'Id']
        if(db.tx.some(t=>t.source===source))continue
        const principal=key==='principal'
        const amount=principal?r.principal:r.total-r.principal
        if(amount<=0)continue
        const account=principal?plan.account:'estimate:interest:'+a.id
        if(!principal&&!virtual.has(account)){
          virtual.add(account)
          result.accounts.push({id:account,name:'预计贷款利息',type:'expense',currency:a.currency,owner:a.owner})
        }
        result.tx.push({id:'projection:'+source,date:r.date,projected:true,memo:a.name+(principal?' · 本金转入账单':' · 预计利息'),
          flow:principal?'financing':'operating',original:{event:plan.event,type:principal?'偿还':'利息',group:r.principalId},
          lines:[{account,amount:decimal(amount)},{account:a.id,amount:decimal(-amount)}]})
      }
    }
  }
  for(const currency of ['USD','CNY']) {
    const {rows}=cashEvents(db,today,end,member,currency,includeBudget)
    for(const row of rows) {
      if(!row.autoCard && !row.plan && !row.budget && !row.installment) continue
      const date=row.date===today?plusDays(today,1):row.date
      const p=row.plan, owner=p?.owner||row.owner
      const account=(type,name)=>{
        const id=['estimate',owner,currency,type].join(':')
        if(!virtual.has(id)) {
          virtual.add(id)
          result.accounts.push({id,name,type,currency,owner,kind:type==='asset'?'现金':'自定义'})
        }
        return id
      }
      let lines
      if(row.autoCard) lines=[{account:row.parts?.[0].account||account('asset','未指定账户的计划'),amount:decimal(row.value)},{account:row.autoCard,amount:decimal(-row.value)}]
      else if(row.installment) lines=db.templates.find(t=>t.id===row.installment).lines
      else {
        const debt=p && planNature(p)==='principal'
        const opposite=debt?(p.debt||account('liability','预计借还本金')):
          row.value>0?account('income','预计收入'):account('expense','预计支出')
        lines=[{account:account('asset','未指定账户的计划'),amount:decimal(row.value)},
          {account:opposite,amount:decimal(-row.value)}]
      }
      result.tx.push({id:'projection:'+currency+':'+result.tx.length,date,projected:true,memo:p?.name||row.posted,
        flow:row.autoCard || row.installment || (p && planNature(p)==='principal')?'financing':'operating',lines})
    }
  }
  return result
}
function cashEvents(db, today, end, member, currency, includeBudget=false) {
  const layout = accountLayout(db)
  const accounts = db.accounts.filter(
    (a) =>
      availableForPlan(a, layout) &&
      a.currency === currency &&
      (!member || a.owner === member || Number(a.shares?.[member])>0),
  )
  const plans = db.settings.filter(
    (p) => p.id.startsWith(planPrefix) && p.currency === currency && (!member || p.owner === member),
  )
  const rows=planRows(db,plans,today,end)
  rows.push(...settlementForecast(db,today,end,member,currency))
  if(includeBudget && end>today) rows.push(...dailyBudgets(db,plans,today,end,member,currency))
  const selected = new Map(accounts.map((a) => [a.id, a]))
  const settled = new Set(db.tx.filter(t => t.paidFor).map(t => t.paidFor))
  const unscheduled = []
  for(const t of db.templates || []) {
    if(!t.installmentOf || !t.next || t.next>end || t.excludeForecast) continue
    const payment=t.lines.find(l=>selected.has(l.account) && cents(l.amount)<0)
    if(!payment) continue
    const raw=cents(payment.amount)
    const row={date:t.next,installment:t.id,posted:t.memo,value:shareCents(selected.get(payment.account),member,raw),
      parts:[{account:payment.account,raw}]}
    if(t.next<today) unscheduled.push(row)
    else rows.push(row)
  }
  for (const t of db.tx) {
    if (!t.pending || t.date > today || settled.has(t.id)) continue
    const {account, expected} = t.pending
    if (!selected.has(account) || expected > end) continue
    const value = shareCents(selected.get(account), member, dueAmount(t))
    const entry = {date: expected, value, pending: t.id, posted: t.memo, parts:[{account,raw:dueAmount(t)}]}
    // Past-due and undated transactions require a new date, never an assumed payment today.
    if (expected && expected >= today) {
      rows.push(entry)
    } else unscheduled.push(entry)
  }
  for (const t of db.tx)
    if (t.date > today && t.date <= end) {
      let value = 0
      const posted = t.memo || '已记流水'
      const parts=[]
      // Keep both account movements even when a transfer leaves total cash unchanged.
      for (const l of t.lines) {
        if (!selected.has(l.account)) continue
        const change = shareCents(selected.get(l.account), member, cents(l.amount))
        parts.push({account:l.account,raw:cents(l.amount)})
        value += change
      }
      if (parts.length) rows.push({date:t.date, value, posted, transaction:t.id,parts})
    }
  for(const a of db.accounts) {
    const info=a.cardInfo
    if(a.archived || a.kind!=='信用卡' || a.currency!==currency || !a.owner ||
       (member && a.owner!==member) || (!a.statementDay && !info?.bills?.length)) continue
    const candidate=selected.get(info?.bank)
    const bank=candidate?.owner===a.owner ? candidate : null
    const history=statementHistory(db,a,end,today)
    const current=history.find(x=>x.date<=today)
    const review=current && current!==history[0] && statementHistory(db,a,today)[0]?.split?.review
    const bills=history.filter(x=>x===current || x.date>today).reverse()
    const offsets=rows.filter(x=>x.plan?.debt===a.id ||
      (x.installment && db.templates.find(t=>t.id===x.installment).lines.some(l=>l.account===a.id && cents(l.amount)>0)))
    for(const bill of bills) {
      if(!bill.due || bill.due<today || bill.due>end)continue
      const target=info?.auto==='minimum'?bill.minimum:bill.total
      if(target==null)continue
      const applied=bill.paid+bill.credits
      // Prior simulated payments are absent from the journal used to close later cycles.
      const planned=offsets.filter(x=>x.date<=bill.due && (bill.automatic || x.date>=bill.date))
        .reduce((s,x)=>s+Math.max(0,-x.value),0)
      const raw=-Math.max(0,Math.min(target,bill.total)-applied-planned)
      if(raw){
        const confirmed=!!(info?.auto && bank)
        const row={date:bill.due,autoCard:a.id,owner:a.owner,confirmed,estimate:!!(bill.automatic||bill.loanEstimate),
          posted:a.name+(confirmed?' · 预计自动还款':' · 预计应还')+(bank?'':' · 扣款账户待核实')+(review && bill.date>today?' · 入账日待核实':''),value:raw}
        if(bank) row.parts=[{account:bank.id,raw}]
        rows.push(row)
        offsets.push(row)
      }
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.value - b.value)
  return {accounts,plans,rows,unscheduled}
}
export function cashProjection(db, { today, end, member, currency, opening, includeBudget=false }) {
  const {accounts,plans,rows:scheduled,unscheduled}=cashEvents(db,today,end,member,currency,includeBudget)
  const cash = accounts.map((a) => ({
    id: a.id,
    name: a.name,
    value: shareCents(a, member, cents(nativeBalance(db, a.id, today))),
    entries: [],
  }))
  const available = cash.reduce((s, x) => s + x.value, 0)
  const start = opening ?? available
  const byAccount = new Map(cash.map((c,i) => [c.id,{entries:c.entries,a:accounts[i]}]))
  for (const row of scheduled) for (const {account,raw} of row.parts || []) {
    const {entries,a}=byAccount.get(account)
    const value=shareCents(a,member,raw)
    if(value) entries.push({...row,value})
  }
  const rows=scheduled.filter(row=>row.value)
  let balance = start,
    low = { date: today, balance },
    gap = start < 0 ? low : null
  for (const row of rows) {
    row.balance = balance += row.value
    if (balance < low.balance) low = row
    if (!gap && balance < 0) gap = row
  }
  return { start, available, cash, plans, rows, unscheduled, low, gap, balance }
}

function cashCurve(today, end, { start, rows, low, gap }, wrap = svg => svg) {
  const startX = 6,
    width = 548,
    max = Math.max(0, start, ...rows.map((r) => r.balance)),
    min = Math.min(0, low.balance)
  const x = (d) => startX + (width * days(today, d)) / Math.max(1, days(today, end))
  const y = (v) => 123 - (108 * (v - min)) / Math.max(max - min, 1)
  const path = 'M6 ' + y(start) + rows.map((r) => ' H' + x(r.date) + ' V' + y(r.balance)).join('') + ' H554'
  const zero = y(0)
  const ink = min >= 0 ? 'var(--cash)' : max <= 0 ? 'var(--short)' : 'url(#funds)'
  return wrap(
    '<svg preserveAspectRatio="none" role="img" aria-label="预计可用现金，红色表示缺口" viewBox="0 0 560 136"><defs>' +
    '<linearGradient id="funds" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="15" y2="123">' +
    '<stop offset="' +
    max / Math.max(max - min, 1) +
    '" stop-color="var(--cash)"/><stop offset="' +
    max / Math.max(max - min, 1) +
    '" stop-color="var(--short)"/></linearGradient></defs>' +
    '<path d="' +
    path +
    ' V' +
    zero +
    ' H6 Z" fill="' +
    ink +
    '" fill-opacity=".11"/><path d="M6 ' +
    zero +
    ' H554" class="forecastZero" stroke="#748aa6" stroke-width="1.3" stroke-dasharray="5 5"/>' +
    '<path d="' +
    path +
    '" stroke="' +
    ink +
    '" class="forecastStroke" stroke-width="3" fill="none" stroke-linejoin="round"/><circle cx="' +
    x(low.date) +
    '" cy="' +
    y(low.balance) +
    '" r="5" fill="' +
    (gap ? 'var(--short)' : 'var(--cash)') +
    '" stroke="white" stroke-width="2"/></svg>', {today,end,start,rows,x,y}
  )
}

// Reconstruct end-of-day balances from the same native accounts used for today's funds.
export function dailyFunds(db, today, end, member, currency, forecast) {
  const first=plusDays(today,-30)
  const layout=accountLayout(db)
  const ledger=new Map(db.accounts.filter(a=>availableForPlan(a,layout) && a.currency===currency &&
    (!member || a.owner===member || a.shares?.[member])).map(a=>[a.id,{a,amount:Math.round(nativeBalance(db,a.id,today)*100)}]))
  const history=new Map()
  for (const t of db.tx) {
    if (t.date<first || t.date>today) continue
    if (!history.has(t.date)) history.set(t.date,[])
    history.get(t.date).push(t)
  }
  let balance=forecast.start
  const points=[]
  for (let date=today;date>=first;date=plusDays(date,-1)) {
    const entries=[]
    points.unshift({date,value:balance/100,entries})
    for (const t of history.get(date)||[]) {
      let value=0
      for (const l of t.lines) {
        const rec=ledger.get(l.account)
        if (!rec) continue
        const before=shareCents(rec.a,member,rec.amount)
        rec.amount-=cents(l.amount)
        value+=before-shareCents(rec.a,member,rec.amount)
      }
      if (value) entries.push({posted:t.memo||'已记流水',value})
      balance-=value
    }
  }
  balance=forecast.start
  let cursor=0
  for (let date=today;date<=end;date=plusDays(date,1)) {
    const entries=[]
    let low=balance
    while (forecast.rows[cursor]?.date===date) {
      const row=forecast.rows[cursor++]
      entries.push(row)
      balance=row.balance
      low=Math.min(low,balance)
    }
    if (date===today) {
      points.at(-1).expected=balance/100
      points.at(-1).low=low/100
      points.at(-1).entries.push(...entries)
    } else points.push({date,value:balance/100,low:low/100,entries,forecast:true})
  }
  return points
}

const cashTone=n=>n>0?'creditBalance':n<0?'owed':''
const estimatedStart=u=>u.projected && !u.currentBalance && previous(u.from)>u.today
function cashAmount(u,n,code,estimated=false) {
  if (u.hideBalances) return '••••'
  return n==null?'缺少汇率':'<span class="cashAmount '+cashTone(n)+(estimated?' cashEstimate':'')+'">'+u.money(n/100,code)+'</span>'
}
function forecastStatus(row) {
  if (row.autoCard) return row.confirmed?'预计自动还款':'预计应还 · 自动还款待核实'
  if (row.budget) return '预计 · 日常预算'
  if (row.actual) return '实际收付'
  const basis=row.scheduledDate?'原定 '+row.scheduledDate+' · ':''
  if (row.installment) return basis+'分期还款 · 待确认'
  if (row.plan) return basis+'预计 · ' + periods[row.plan.repeat]
  if (row.pending) return basis+'待确认 · ' + (row.value > 0 ? '收款' : '付款')
  return '已入账 · 未来流水'
}

function forecastAccounts(u, forecast, currency, end) {
  const {button:b,money,modal,table,esc:e,from,projected,currentBalance:snapshot}=u
  const {cash,start,balance,unscheduled}=forecast
  const fmt = (value,estimated=projected) => cashAmount(u,value,currency,estimated)
  const single=snapshot && !projected
  const initial=snapshot?'今天实际':estimatedStart(u)?'预计期初':'期初'
  const closing=projected?'预计期末':single?'今天实际':'期末'
  const values=(name,before,after)=>single?[name,fmt(after)]:[name,fmt(before,estimatedStart(u)),fmt(after-before),fmt(after)]
  function accountRow({name,value,entries,closing:last}) {
    function details() {
      let running=value
      const lines=entries.map(r=>{
        running+=r.value
        const title=r.plan?.name || r.posted
        return [e(r.date),r.plan || r.installment || r.budget?e(title):b(title,()=>u.detail(r.pending||r.transaction),'link'),
          forecastStatus(r),fmt(r.value,!r.actual),fmt(running,!r.actual)]
      })
      modal(name+' · '+currency,
        '<p>'+from+' 至 '+end+'　'+initial+' '+fmt(value,estimatedStart(u))+'　'+closing+' '+fmt(last)+'</p>'+
        (lines.length?table(['日期','摘要','状态','变动','余额'],lines):'<p class="muted">所选期间暂无收付。</p>'))
    }
    return values(single?e(name):b(name,details,'link'),value,last)
  }
  const items=cash.map(accountRow)
  items.push(values('合计',start,balance))
  const open=()=>u.planCash(currency)
  return '<section class="panel forecastAccounts"><div class="spread"><h2>'+
    (currency==='USD'?'美元账户':'人民币账户')+'</h2>'+b('收付计划 ›',open,'link')+'</div>'+
    table(single?['可用现金账户',closing]:['可用现金账户',initial,projected?'预计变动':'变动',closing],items)+
    (cash.some(r=>!r.id)?'<small>未指定账户的计划仅计入现金合计，余额列为累计净变动。</small>':'')+
    (unscheduled.length?'<p class="loanNote">'+unscheduled.length+' 笔待收付已过预计日或日期未定，暂未计入预测。'+
      b('核对待收付 ›',open,'link')+'</p>':'')+'</section>'
}


function currencyPicker(u, currency) {
  return '<div class="row planCurrency" role="group" aria-label="实际币种"><small>实际币种</small>' +
    [['USD','美元账户'],['CNY','人民币账户']].map(([code,label])=>
      u.button(label,()=>u.setPlanCurrency(code),currency===code?'primary':'',currency===code)).join('') +
    '</div>'
}

// An account balance is converted at the reporting date before allocating the member's share.
// Plans without an account have no historical balance and remain separate from account postings.
function fundsWindow(u, withChart) {
  const {db,today,to:end,currency,member,currentBalance:snapshot,projected}=u
  const from=snapshot?(end<today?end:today):u.from
  const first=withChart && snapshot?plusDays(from,-29):from
  const rate=currencyConverter(db)
  const sum=(a,b)=>a==null || b==null?null:a+b
  function oneCurrency(code) {
    const {accounts,plans,unscheduled,rows:scheduled}=cashEvents(db,today,end,member,code,u.includeBudget)
    const cash=accounts.map(a=>({id:a.id,name:a.name,a,raw:0,entries:[]}))
    const unassigned={name:'未指定账户的计划',raw:0,entries:[]}
    const all=[...cash,unassigned]
    const byId=new Map(cash.map(row=>[row.id,row]))
    const share=(row,n)=>row.a?shareCents(row.a,member,n):n
    const native=row=>share(row,row.raw)
    const value=(row,date)=>{
      if (code===currency || !row.raw) return native(row)
      try {
        return share(row,cents(rate(row.raw/100,code,currency,date>today?today:date)))
      } catch(error) {
        if (!error.message.includes('USD/CNY 汇率')) throw error
        return null
      }
    }
    const daily=new Map()
    const add=event=>{
      if (!daily.has(event.date)) daily.set(event.date,[])
      daily.get(event.date).push(event)
    }
    for (const t of db.tx) {
      if (t.date>today || t.date>end) continue
      const parts=[]
      for (const line of t.lines) {
        const row=byId.get(line.account)
        if (!row) continue
        if (t.date<first) row.raw+=cents(line.amount)
        else parts.push({account:line.account,raw:cents(line.amount)})
      }
      if (parts.length) add({date:t.date,actual:true,posted:t.memo || '已记流水',transaction:t.id,parts})
    }
    // Comparing from today's actual close includes today's unsettled plans in the first projected day.
    if (projected) for (const event of scheduled) {
      const carried=event.date===today && previous(from)===today
      add(carried?{...event,date:from,scheduledDate:today}:event)
    }
    const points=[],rows=[]
    let start,balance=all.reduce((n,r)=>n+native(r),0),low,gap
    const risk=date=>{
      if (!low || balance<low.balance) low={date,balance}
      if (!gap && balance<0) gap={date,balance}
    }
    function markOpening(date) {
      start=balance
      for (const r of all) {
        r.value=native(r)
        r.initial=value(r,date)
      }
    }
    function apply(event,entries) {
      const {parts, ...detail}=event
      const postings=new Map()
      if (parts) for (const {account,raw} of parts) {
        const row=byId.get(account)
        postings.set(row,(postings.get(row)||0)+raw)
      }
      else postings.set(unassigned,event.value)
      let change=0
      for (const [row,raw] of postings) {
        const before=native(row)
        row.raw+=raw
        const delta=native(row)-before
        if (delta && event.date>=from && !(snapshot && event.actual)) row.entries.push({...detail,value:delta})
        change+=delta
      }
      if (!change) return
      balance+=change
      const line={...detail,value:change,balance,currency:code}
      entries.push(line)
      if (event.date>=from && !(snapshot && event.actual)) rows.push(line)
    }
    const converted=date=>all.reduce((n,r)=>sum(n,value(r,date)),0)
    // For a future-only interval, apply all earlier scheduled movements before marking the opening.
    for (let date=first>today?today:first;date<=end;date=plusDays(date,1)) {
      if (date===from && !snapshot) markOpening(previous(date))
      const events=daily.get(date)||[], entries=[]
      for (const event of events) if (event.actual) apply(event,entries)
      if (snapshot && date===from) markOpening(date)
      if (date>=from) risk(date)
      const point=withChart && date>=first?{date,entries}:null
      if (point && date===today) {
        point.value=balance
        point.converted=converted(date)
      }
      for (const event of events) if (!event.actual) {
        apply(event,entries)
        if (date>=from) risk(date)
      }
      if (point) {
        if (date!==today) {
          point.value=balance
          point.converted=converted(date)
        } else if (point.value!==balance) {
          point.expected=balance
          point.expectedConverted=converted(date)
        }
        points.push(point)
      }
    }
    if (unassigned.entries.length || unassigned.value) cash.push(unassigned)
    for (const r of cash) {
      r.closing=native(r)
      r.final=value(r,end)
    }
    return {cash,plans,rows,unscheduled:projected?unscheduled:[],start,balance,available:start,low,gap,points,
      initial:cash.reduce((n,r)=>sum(n,r.initial),0),final:cash.reduce((n,r)=>sum(n,r.final),0)}
  }
  const USD=oneCurrency('USD'),CNY=oneCurrency('CNY')
  const major=n=>n==null?null:n/100
  const points=USD.points.map((d,index)=>{
    const y=CNY.points[index], date=d.date
    const p={date,USD:major(d.value),CNY:major(y.value),usd:major(d.converted),cny:major(y.converted),
      value:major(sum(d.converted,y.converted)),forecast:date>today,entries:[...d.entries,...y.entries]}
    if (d.expected!=null || y.expected!=null) {
      const usd=d.expected==null?d.converted:d.expectedConverted
      const cny=y.expected==null?y.converted:y.expectedConverted
      Object.assign(p,{expected:major(sum(usd,cny)),expectedUSD:major(d.expected??d.value),
        expectedCNY:major(y.expected??y.value),expectedUsd:major(usd),expectedCny:major(cny)})
    }
    return p
  })
  return {USD,CNY,points,from,opening:sum(USD.initial,CNY.initial),closing:sum(USD.final,CNY.final)}
}

export function fundsView(u) {
  const {today,to:end,currency,projected,currentBalance:snapshot,money}=u
  const funds=fundsWindow(u,true)
  const {points,from,opening,closing}=funds
  const showRange=!snapshot || projected
  const span=from===end?end:from+' 至 '+end
  const finishLabel=projected?'预计期末':snapshot?'今天实际':'期末'
  const startLabel=snapshot?'今天实际':estimatedStart(u)?'预计期初':'期初'
  function summary(label, code, start, finish, note) {
    return '<div class="fundSummary"><h3>'+label+'</h3><div class="fundPair">'+
      (showRange?'<div><small>'+startLabel+'</small><b>'+cashAmount(u,start,code,estimatedStart(u))+'</b></div>':'')+
      '<div><small>'+finishLabel+'</small><b>'+cashAmount(u,finish,code,projected)+'</b></div></div>'+note+'</div>'
  }
  function nativeSummary(label, code) {
    const {low,gap,start,balance}=funds[code]
    return summary(label,code,start,balance,showRange?'<small class="fundRisk">'+(projected?'预计最低 ':'最低 ')+
      cashAmount(u,low.balance,code,projected)+' · '+low.date+'　'+
      (gap?'<strong>首次不足 '+gap.date+'</strong>':'期间无缺口')+'</small>':'')
  }
  const missing = opening==null || points.some(p => p.value == null || p.expected === null)
  const fx = missing ? '缺少汇率，相关日期仅显示原币金额' :
    projected?'历史按当日汇率，未来沿用今天汇率':'按各日已知汇率折算'
  const context={...u,from,forecastEnd:end}
  return '<section class="panel fundsView"><div class="spread"><h2>可用现金趋势</h2>'+
    '<small>'+points[0].date+' 至 '+end+'</small></div>'+
    (showRange?'<div class="fundStats dualStats">'+summary('折合合计',currency,opening,closing,'<small class="fundFx">'+fx+'</small>')+
      nativeSummary('美元账户','USD')+nativeSummary('人民币账户','CNY')+'</div>':'')+
    u.chart(points,currency,{cash:true,projection:true,dual:true,label:'可用现金'})+
    '<small>'+(showRange?'余额区间 '+span+'，各币种分别判断缺口。':'')+
    (projected?'同日的预计支出先于收入。':showRange?'按日末余额统计。':fx)+'</small></section>'+
    '<div class="fundAccounts">'+forecastAccounts(context,funds.USD,'USD',end)+forecastAccounts(context,funds.CNY,'CNY',end)+'</div>'+
    (u.desktop?wealth({...context,page:'budget',inFunds:true},projected?funds:undefined)+planning(context,funds):'')
}


export function cashDays(u,from,end) {
  return fundsWindow({...u,from,to:end,currentBalance:false,projected:end>u.today},true).points
}

export function nextCash(u,{start,end,compare},points=cashDays(u,start,end)) {
  const {today,to,money,currency}=u
  if(points.some(p=>p.value==null)) return '<small>缺少汇率，暂无折合现金趋势</small>'
  const rows=points.map(p=>({date:p.date,n:cents(p.value)}))
  const low=rows.reduce((a,b)=>a.n<=b.n?a:b)
  const selected=rows.find(p=>p.date===to)
  const last=rows.at(-1)
  const bottom=low.n,top=Math.max(...rows.map(p=>p.n))
  const span=days(start,end)
  const x=date=>span?6+488*days(start,date)/span:250
  const y=n=>top===bottom?38:66-56*(n-bottom)/(top-bottom)
  const path=(list,base,dashed)=>{
    if(!list.length)return ''
    const d='M'+x(base.date)+' '+y(base.n)+list.map(p=>' H'+x(p.date)+' V'+y(p.n)).join('')
    return '<path d="'+d+' V76 H'+x(base.date)+' Z" fill="#316acd" opacity="'+(dashed?'.04':'.10')+'"/>'+
      '<path d="'+d+'" fill="none" stroke="#316acd" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"'+(dashed?' stroke-dasharray="5 4"':'')+'/>'
  }
  const actual=rows.filter(p=>p.date<=today),future=rows.slice(actual.length)
  const base=rows[0]
  const levels=top===bottom?[top]:top-bottom===1?[top,bottom]:[top,Math.round((top+bottom)/2),bottom]
  const scale=levels.map(n=>'<span>'+money(n/100,currency)+'</span>').join('')
  const grid=levels.map(n=>'<path d="M6 '+y(n)+' H494" stroke="#cbd9ec" stroke-dasharray="3 4"/>').join('')
  const hasToday=start<=today && today<=end
  const marks=span?[start,end]:[start]
  if(hasToday && today!==start && today!==end) marks.push(today)
  if(span) for(const ratio of [.33,.66]) {
    const date=plusDays(start,Math.round(span*ratio))
    if(marks.every(d=>Math.abs(days(date,d))>=span*.2)) marks.push(date)
  }
  const ticks=marks.sort().filter(d=>!hasToday || d===today || Math.abs(days(d,today))>=span*.2).map(d=>'<time datetime="'+d+'" class="'+(d===today?'cashToday':'')+'" style="left:'+x(d)/5+'%">'+
    (d===today?'今天':!u.compact && d.slice(0,4)!==start.slice(0,4) && d===end?d.slice(2).replaceAll('-','/'):d.slice(5))+'</time>').join('')
  const line=d=>'<path d="M'+x(d)+' 3 V76" stroke="#8197bb" stroke-dasharray="3 3"/>'
  const dot=(p,cls)=>'<i aria-hidden="true" class="cashDot '+cls+'" style="left:'+x(p.date)/5+'%;top:'+y(p.n)*1.25+'%"></i>'
  const compareMark=compare && compare>=start && compare<=end ?
    '<i class="cashCompare" style="--compare-x:'+x(compare)/5+'%"><b>对比 '+(compare.slice(0,4)===to.slice(0,4)?compare.slice(5):compare).replaceAll('-','/')+'</b></i>':''
  const plot='<div class="cashChart"><div class="cashScale"'+(levels.length===1?' style="justify-content:center"':'')+'>'+scale+'</div><div class="cashGraph" tabindex="0" role="slider" aria-label="可用现金，'+(u.compact?'点按查看余额，再点同一天看明细，左右滑动平移':'左右键逐日查看，回车查看明细，左右拖动平移，上拖放大，下拖缩小')+'" aria-valuemin="0" aria-valuemax="'+span+'">'+
    '<svg viewBox="0 0 500 80" preserveAspectRatio="none" role="img" aria-label="可用现金 '+start+' 至 '+end+'，实线为实际，虚线为预计，最低日末余额 '+low.date+'">'+
    grid+path(actual,base,false)+path(future,actual.at(-1)||base,true)+
    (selected?line(to):'')+(hasToday && today!==to?line(today):'')+
    '</svg>'+ticks+compareMark+dot(low,'cashLow')+(selected?dot(selected,'cashAsOf'):'')+
    '<i class="cashCursor" aria-hidden="true" hidden></i><output aria-hidden="true" hidden></output></div></div>'
  queueMicrotask(()=>{
    const graph=document.querySelector('.cashGraph')
    if(!graph)return
    const tip=graph.querySelector('output'),cursor=graph.querySelector('.cashCursor')
    const series=rows, asOf=selected?days(start,to):span
    let index=asOf
    function show(i,visible=true) {
      index=i
      const p=series[i], change=i?p.n-series[i-1].n:0
      const title=p.date+' · '+(p.date>today?'预计':'实际')+' '+money(p.n/100,currency)
      const detail=i?'较前日 '+(change>0?'+':'')+money(change/100,currency):'首日日末余额'
      graph.setAttribute('aria-valuenow',i)
      graph.setAttribute('aria-valuetext',title+'，'+detail)
      tip.hidden=cursor.hidden=!visible
      if(!visible)return
      graph.style.setProperty('--cash-x',x(p.date)/5+'%')
      graph.style.setProperty('--cash-y',y(p.n)*1.25+'%')
      tip.textContent=title
      const info=document.createElement('small')
      info.textContent=detail
      tip.append(info)
      tip.classList.toggle('belowPoint',y(p.n)<40)
    }
    function at(ev) {
      const box=graph.getBoundingClientRect()
      return Math.max(0,Math.min(span,Math.round(((ev.clientX-box.left)*500/box.width-6)*span/488)))
    }
    function clear(){show(asOf,false)}
    function inspect(i){
      graph.focus({preventScroll:true})
      clear()
      u.openCashDay(points,currency,i)
    }
    clear()
    graph.onpointermove=ev=>{
      const i=at(ev)
      if(tip.hidden || i!==index)show(i)
    }
    graph.onpointerleave=ev=>{if(ev.pointerType!=='touch')clear()}
    graph.onpointercancel=clear
    graph.onclick=ev=>{
      const i=ev.detail?at(ev):index
      if(ev.pointerType==='touch' && (tip.hidden || i!==index)) return show(i)
      inspect(i)
    }
    graph.onfocus=()=>{if(graph.matches(':focus-visible'))show(index)}
    graph.onblur=clear
    graph.onkeydown=ev=>{
      const next={ArrowLeft:index-1,ArrowRight:index+1,ArrowDown:index-1,ArrowUp:index+1,Home:0,End:span}[ev.key]
      if(next!=null)show(Math.max(0,Math.min(span,next)))
      else if(ev.key==='Enter')inspect(index)
      else if(ev.key==='Escape')clear()
      else return
      ev.preventDefault()
    }
  })
  const value=p=>'<b class="'+cashTone(p.n)+(p.date>today?' cashEstimate':'')+'">'+currencyPrefix(currency)+money(p.n/100,currency)+'</b>'
  const endpoint=p=>'<span>'+p.date+(p.date>today?' 预计 ':' 实际 ')+value(p)+'</span>'
  return '<section class="cashOutlook"><div class="spread">'+endpoint(base)+(span?endpoint(last):'')+'</div>'+plot+
    '<div class="spread"><span>'+low.date+(low.date>today?' 预计':'')+' 最低日末余额</span>'+value(low)+'</div></section>'
}

export function forecastCard(u) {
  const { today, db, member, button, money } = u
  if (u.desktop) {
    const {to,currency,currentBalance:snapshot,projected,hideBalances}=u
    const {USD,CNY,from,opening,closing}=fundsWindow(u,false)
    const change=opening==null||closing==null?null:closing-opening
    const amount=(n,c=currency)=>hideBalances?'••••':n==null?'缺少汇率':money(n/100,c)
    const figure=(n,c=currency,estimated=projected)=>'<b class="'+(hideBalances?'':cashTone(n)+(estimated?' cashEstimate':''))+'">'+amount(n,c)+'</b>'
    const date=snapshot?'截至 '+to:from+' 至 '+to
    const details=()=>{
      const est=projected?'预计':''
      const rows=[...USD.cash.map(r=>({...r,code:'USD'})),...CNY.cash.map(r=>({...r,code:'CNY'}))]
      const diff=(a,b)=>a==null || b==null?null:b-a
      function amounts(start,end,r) {
        const cell=(n,raw,expected=projected)=>'<span>'+
          '<b class="'+cashTone(n)+(expected?' cashEstimate':'')+'">'+(n==null?'':currencyPrefix(currency))+amount(n)+'</b>'+
          (r && r.code!==currency?'<small>'+currencyPrefix(r.code)+amount(raw,r.code)+'</small>':'')+'</span>'
        return (snapshot?'':cell(start,r?.value,estimatedStart(u))+cell(diff(start,end),r && r.closing-r.value))+cell(end,r?.closing)
      }
      const figures=(list,leaf)=>{
        const total=k=>list.some(r=>r[k]==null)?null:list.reduce((n,r)=>n+r[k],0)
        return amounts(total('initial'),total('final'),leaf?list[0]:null)
      }
      const body='<div class="fxBreakdown cashBreakdown '+(snapshot?'single':'compare')+'"><div class="fxRow fxHead"><span>机构与账户</span>'+
        (snapshot?'<span>'+est+'余额</span>':'<span>'+(estimatedStart(u)?'预计':'')+'期初</span><span>'+est+'变动</span><span>'+est+'期末</span>')+
        '</div><div class="fxRow fxTotal"><span>合计</span>'+amounts(opening,closing)+'</div>'+cashTree(u,rows,figures)+'</div>'
      u.modal('可用现金明细','<p class="muted">'+date+' · 显示币种 '+currency+(projected?' · 含预计收付':'')+'</p>'+
        body+
        '<p class="muted">仅统计已勾选账户的对应份额。'+(projected?
          '未指定账户的计划单列，未来沿用今天汇率。':'按各时点汇率折算。')+'</p>')
    }
    const label=hideBalances?'可用现金':button('可用现金 ›',details,'link cashInspect')
    const risk=closing<0 && !hideBalances?'<small class="owed">余额不足</small>':''
    if(u.compactSummary) return '<div class="phoneCash"><span>'+label+risk+'</span>'+figure(closing)+'</div>'
    if (!snapshot) return '<tr class="cashRow"><th scope="row">'+label+risk+'</th><td>'+
      figure(opening,currency,estimatedStart(u))+'</td><td>'+figure(change)+'</td><td>'+figure(closing)+'</td></tr>'
    return '<div class="cashSummary"><div class="spread"><span>'+label+risk+'</span>'+figure(closing)+'</div>'+
      '<div class="spread nativeCash"><span>'+figure(USD.balance,'USD')+'</span><span>CNY '+figure(CNY.balance,'CNY')+'</span></div></div>'
  }
  const currency = u.currency
  const end = plusDays(today, 30)
  const forecast = cashProjection(db, { today, end, member, currency })
  const { start, rows, low, gap, balance } = forecast
  const fmt = (n) => money(n / 100, currency)
  const date = (d) => Number(d.slice(5, 7)) + '月' + Number(d.slice(8)) + '日'
  const open = () => {
    deadline = end
    openingOverride = null
    u.analysis('tx', 'plan')
  }
  const metrics = (label, n) =>
    '<div><small>' +
    label +
    '</small><strong class="' +
    (n < 0 ? 'out' : 'assetNum') +
    '">' +
    fmt(n) +
    '</strong></div>'
  return (
    '<section class="panel forecastCard"><div class="spread">'+(u.openFunds ? button('可用现金 ›',()=>u.openFunds(),'link fundsToggle') : '<h2>未来 30 天</h2>') +
    button('现金规划 ›', open, 'link') +
    '</div>' +
    '<div class="forecastFigures">' +
    metrics('今天可用', start) +
    (rows.length || u.openFunds ? metrics('30 天后 · '+date(end),balance) : '') +
    '</div>' +
    (rows.length ? cashCurve(today, end, forecast, u.cashPlot) : '') +
    (gap
      ? '<div class="forecastNote out">' +
        date(gap.date) +
        ' 首次不足 · 最多需补 ' +
        fmt(-low.balance) +
        '</div>'
      : rows.length
        ? '<div class="forecastNote"><span>' +
          date(low.date) +
          ' 最低余额</span> <b>' +
          fmt(low.balance) +
          '</b></div>'
        : '') +
    (!rows.length
      ? '<div class="forecastEmpty">暂无纳入预测的收付' + button('添加计划 ›', open, 'link') + '</div>'
      : '') +
    '</section>'
  )
}
let deadline, openingOverride, scope
export function planning(u, forecasts, selectedPlan) {
  const { today, member, db, button: b, esc: e, field: f, modal, money, render } = u
  const currency = u.desktop && u.planCurrency ? u.planCurrency : u.currency
  if (scope !== member + ':' + currency) {
    scope = member + ':' + currency
    openingOverride = null
  }
  const end = forecasts ? u.forecastEnd : deadline || plusDays(today, 90)
  const dates = [30, 90, 180].map(n => ({n, date: plusDays(today, n)}))
  const forecast = forecasts ? forecasts[currency] : cashProjection(db, {
    today,
    end: end > dates[2].date ? end : dates[2].date,
    member,
    currency,
    opening: openingOverride,
  })
  const { cash, plans, start, available } = forecast
  const rows = forecast.rows.filter(r => r.date <= end)
  const balance = rows.at(-1)?.balance ?? start
  const low = rows.reduce((min, r) => r.balance < min.balance ? r : min, { date: today, balance: start })
  const gap = forecast.gap?.date <= end ? forecast.gap : null
  const fmt = (n) => money(n / 100, currency)
  const md = (d) => Number(d.slice(5, 7)) + '月' + Number(d.slice(8)) + '日'
  const stamp = (d) => (d.slice(0, 4) === today.slice(0, 4) ? md(d) : d.slice(0, 4) + '年' + md(d))
  const choose = () =>
    modal(
      '看到哪一天',
      f('截至当天收付后', 'end', end, 'date'),
      (v) => {
        if (!v.end || v.end < today || v.end > addMonths(today, 36)) throw Error('请选择今天起三年内的日期')
        deadline = v.end
        render()
      },
      '更新预测',
    )
  const funds = () =>
    modal(
      '今天可用的现金',
      '<p>按所选成员在 ' +
        currency +
        ' 已勾选账户的份额计算。可在账户页的「分组与可用现金」调整。</p>' +
        u.table(
          ['账户', '金额'],
          cash.map((x) => [e(x.name), fmt(x.value)]),
        ) +
        '<p>账面合计 ' +
        fmt(available) +
        '</p>' +
        f(
          '改用实际可用金额（留空按账面计算）',
          'amount',
          openingOverride == null ? '' : decimal(openingOverride),
          'number',
        ) +
        '<small>仅用于本次试算。刷新或切换成员、币种后恢复账面金额。</small>',
      (v) => {
        openingOverride = v.amount === '' ? null : cents(v.amount)
        render()
      },
      '重新计算',
    )
  const put = (p) =>
    u.save((d) => {
      const i = d.settings.findIndex((x) => x.id === p.id)
      if (i < 0) d.settings.push(p)
      else d.settings[i] = p
    })
  const cycle = (p) =>
    p.repeat === 'month'
      ? '每月 ' + Number(p.date.slice(-2)) + ' 日'
      : p.repeat === 'week'
        ? '每周' + '日一二三四五六'[new Date(p.date).getUTCDay()]
        : stamp(p.date)
  function edit(p = {}) {
    const form =
      '<div class="fields">' +
      f('名称', 'name', p.name || '') +
      f('收支', 'direction', p.income || p.amount > 0 ? 'in' : 'out', 'select', [
        ['out', '付款'],
        ['in', '收款'],
      ]) +
      (u.desktop?f('性质','nature',planNature(p),'select',[['operating','收入或费用'],['principal','借入或偿还本金']])+
        f('本金对应账户','debt',p.debt||'','select',[['','未指定'],...db.accounts.filter(a=>a.type==='liability'&&!a.archived&&a.currency===currency&&a.owner===(member||p.owner||'me')).map(a=>[a.id,a.name])])+
        f('日常预算分类','category',p.category||'','select',[['','不指定分类'],...db.accounts.filter(a=>a.type==='expense'&&a.currency===currency&&!a.archived).map(a=>[a.id,a.name])]):'')+
      f('每次金额 · ' + currency, 'amount', p.amount ? decimal(Math.abs(p.amount)) : '', 'number') +
      f('重复', 'repeat', p.repeat || 'once', 'select', Object.entries(periods)) +
      f('首次发生日', 'date', p.date || '', 'date') +
      f('重复至（可选）', 'end', p.end || '', 'date') +
      (!member
        ? f(
            '成员',
            'owner',
            p.owner || 'me',
            'select',
            db.members.map((m) => [m.id, m.name]),
          )
        : '') +
      '</div>'
    modal(
      p.id ? '编辑计划' : '新增计划',
      form +
        (u.desktop?'<p class="muted">还本金只改变资产和负债，利息请单列为费用。已记同日同名同额的收付自动排除，其他已入账项目请跳过本期。</p>':'')+
        '<p class="muted">按实际收付款日安排。刷卡消费只列还款，避免重复扣减。每月遇到短月按月底计算。</p>' +
        (p.id
          ? b(
              '删除这项计划',
              () =>
                modal(
                  '删除计划',
                  '<p>移除「' + e(p.name) + '」的预测，正式流水不受影响。</p>',
                  () =>
                    u.save((d) => {
                      d.settings = d.settings.filter((x) => x.id !== p.id)
                    }),
                  '确认删除',
                ),
              'danger',
            )
          : ''),
      (v) => {
        if (!v.name.trim() || !v.date || !v.amount || cents(v.amount) <= 0)
          throw Error('请填名称、日期及大于零的金额')
        const last = v.repeat === 'once' ? '' : v.end
        if (last && last < v.date) throw Error('结束日期不能早于首次发生日')
        if (!p.id && (v.repeat === 'once' ? v.date < today : last && last < today))
          throw Error('请安排在今天或以后')
        const item = {
          id: p.id || planPrefix + u.id(),
          owner: member || v.owner,
          name: v.name.trim(),
          amount: cents(v.amount) * (v.direction === 'in' ? 1 : -1),
          currency,
          date: v.date,
          end: last,
          repeat: v.repeat,
          skip: p.skip || [],
          nature:v.nature||planNature(p),
          debt:u.desktop?(v.nature==='principal'?v.debt:''):p.debt,
          category:u.desktop?(v.nature==='operating'&&v.direction==='out'?v.category:''):p.category,
        }
        if(item.debt && !db.accounts.some(a=>a.id===item.debt&&a.owner===item.owner)) throw Error('本金账户须与计划成员一致')
        if (!forecasts && item.date > end && item.date <= addMonths(today, 36)) deadline = item.date
        return put(item)
      },
      '保存计划',
    )
  }
  function occurrence(row) {
    const p=row.plan, date=row.scheduledDate || row.date
    if(p.origin)return u.detail(p.origin)
    modal(
      p.name,
      '<p>' +
        stamp(date) +
        '　' +
        fmt(row.value) +
        (row.balance==null?'':'　余额 '+fmt(row.balance)) +
        '</p><p>已在流水记过，或这次不用付？可跳过本期，其他日期不受影响。</p>' +
        b('编辑整项计划', () => edit(p)),
      () => put({ ...p, skip: [...p.skip, date] }),
      '跳过本期',
    )
  }
  if(selectedPlan) return occurrence(selectedPlan)
  const presets = [
    {
      name: '房租',
      repeat: 'month',
      date: today.endsWith('-01') ? today : addMonths(today.slice(0, 8) + '01', 1),
    },
    { name: '学费' },
    { name: '餐费', repeat: 'week', date: today },
    { name: '信用卡还款' },
    { name: '工资', repeat: 'month', income: true },
  ]
  const count = rows.length
  const line = (title, sub, val, after, click) =>
    '<div class="planLine"><div>' +
    (click ? b(title, click, 'link') : '<strong>' + e(title) + '</strong>') +
    '<small>' +
    e(sub) +
    '</small></div><div><strong class="' +
    (u.desktop?cashTone(val):val < 0 ? 'moneyOut' : 'moneyIn') +
    '">' +
    (!u.desktop && val > 0 ? '+' : '') +
    fmt(val) +
    '</strong>' +
    after +
    '</div></div>'
  const schedule = rows
    .map((r) =>
      line(
        r.plan?.name || r.posted,
        stamp(r.date) + ' · ' + (u.desktop ? forecastStatus(r) :
          r.pending ? (r.value > 0 ? '待收款' : '待付款') : r.plan ? periods[r.plan.repeat] : r.installment?'预计分期':'已记流水'),
        r.value,
        '<small class="' + (u.desktop?cashTone(r.balance):r.balance < 0 ? 'out' : '') + '">剩 ' + fmt(r.balance) + '</small>',
        r.plan ? () => occurrence(r) : u.desktop && (r.pending || r.transaction) ? () => u.detail(r.pending || r.transaction) : null,
      ),
    )
    .join('')
  const header = forecasts ?
    '<div class="planner" id="fundPlans"><div class="spread">' + currencyPicker(u, currency) +
    '<small>' + u.from + ' 至 ' + end + '</small></div><div class="planLayout"><div>' :
    '<div class="planner"><div class="spread"><h2>' + (openingOverride == null ? '预计可用现金' : '试算可用现金') +
    (u.desktop ? '</h2>' + currencyPicker(u, currency) : ' · ' + currency + '</h2>') +
    b('截至 ' + end + ' ﹀', choose, 'link') + '</div>' +
    '<div class="planHead"><div>' +
    dates.map(({n, date}) => {
      const amount = forecast.rows.findLast(r => r.date <= date)?.balance ?? start
      return b('', () => { deadline = date; render() }, date === end ? 'selected' : '', date === end)
        .replace('</button>', () => '<span>' + n + ' 天后</span><small>' + date + '</small><b' +
          (amount < 0 ? ' class="out"' : '') + '>' + fmt(amount) + '</b></button>')
    }).join('') +
    '</div></div><p class="planBasis">' + (u.desktop ?
      '只计算已勾选的 ' + currency + ' 账户。虚线为预测，同日先付后收。' :
      '按已勾选的 ' + currency + ' 账户原币余额、收付计划、预计收付和未来已记流水预测。同日先付后收，未安排的开销不计入。') + '</p>' +
    '<div class="planLayout"><div><section class="panel planHero"><div class="spread"><span>预计期末余额</span>' +
    b((openingOverride == null ? '可用 ' : '试算 ') + fmt(start) + ' ›', funds, 'link') +
    '</div>' +
    '<strong class="total ' +
    (balance < 0 ? 'out' : 'assetNum') +
    '">' +
    fmt(balance) +
    '</strong>' +
    (!count
      ? (gap ? '<p class="out">今天可用现金不足，需补 ' + fmt(-low.balance) + '</p>' : '') +
        '<p class="muted">这段时间暂无纳入预测的收付。添加房租或学费，看看付完能剩多少。</p>'
      : '<p class="' +
        (gap ? 'out' : 'in') +
        '">' +
        (gap ? stamp(gap.date) + ' 首次不足 · 最多需补 ' + fmt(-low.balance) : '按已列计划，期间余额充足') +
        '</p>' +
        cashCurve(today, end, { start, rows, low, gap }, u.cashPlot) +
        '<div class="spread"><small>今天</small><strong class="' +
        (gap ? 'out' : '') +
        '">' +
        stamp(low.date) +
        ' 最低 ' +
        fmt(low.balance) +
        '</strong><small>' +
        md(end) +
        '</small></div>') +
    '</section>'
  return (
    header +
    '<section class="panel"><div class="spread"><h2>收付计划</h2>' +
    b('＋ 新增', () => edit(), 'primary') +
    '</div><div class="preset">' +
    presets.map((p) => b(p.name, () => edit(p))).join('') +
    '</div>' +
    (plans.length
      ? '<details class="planList" ' +
        (matchMedia('(min-width:901px)').matches ? 'open' : '') +
        '><summary>管理计划 · ' +
        plans.length +
        '</summary>'
      : '') +
    plans
      .map(
        (p) =>
          line(
            p.name,
            cycle(p) +
              (p.end ? ' · 至 ' + stamp(p.end) : '') +
              (p.date > end
                ? ' · 区间外'
                : (p.repeat === 'once' ? p.date : p.end || '9999') < today
                  ? ' · 已结束'
                  : ''),
            p.amount,
            '',
            () => edit(p),
          ) +
          p.skip
            .filter((d) => d >= today && d <= end)
            .map((d) =>
              b(
                '恢复 ' + stamp(d) + ' 的计划',
                () => put({ ...p, skip: p.skip.filter((t) => t !== d) }),
                'link',
              ),
            )
            .join(''),
      )
      .join('') +
    (plans.length ? '</details>' : '') +
    '<small>只做预测，不自动记账。预算及未确认的历史计划不计入。</small></section></div>' +
    (u.desktop ? '<div class="planDetails">' : '') +
    (u.desktop && forecast.unscheduled.length ? '<section class="panel"><h2>待确认 · 未计入预测</h2>' +
      '<small>逾期分期请在下方待确认计划核对，其他收付可点名称查看。</small>' +
      forecast.unscheduled.map(r => line(r.posted, r.date ? stamp(r.date) + ' 已过期' : '日期待定',
        r.value, '', r.installment?null:() => u.detail(r.pending))).join('') + '</section>' : '') +
    '<section class="panel planAgenda"><div class="spread"><h2>逐笔余额</h2><small>' +
    count +
    ' 笔</small></div>' +
    (schedule
      ? (u.desktop ? (u.projected ? '<small>点「预计」项可跳过本期，点「待确认」项可结清。</small>':'') :
        '<small>点计划可跳过本期，点待收付可确认结清。</small>') + schedule
      : '<p class="muted">所选期间暂无收付。</p>') +
    '</section>' + (u.desktop ? u.templatesPanel() + '</div>' : '') + '</div>' +
    (u.desktop ? u.upcoming(forecasts ? end : undefined) : '') + '</div>'
  )
}

function demoWealth(db, end) {
  const start = end.slice(0, 7) + '-01'
  db.assets.push({
    id: 'demo-bike',
    name: '城市自行车',
    kind: '通勤',
    owner: 'me',
    currency: 'USD',
    date: addMonths(end, -10),
    warranty: addMonths(end, 2),
    cost: 96000,
    uses: 136,
    months: 60,
    residual: 0,
    include: false,
    capitalized: false,
    depreciate: false,
    quotes: [{ id: 'demo-value', date: end, amount: 68000, memo: '二手估价' }],
    maintenance: [{ id: 'demo-repair', date: addMonths(end, -2), amount: 3000, memo: '更换内胎' }],
  })
  db.policies.push({
    id: 'demo-policy',
    name: '租客财物保障',
    insurer: '示例保险',
    kind: '财产险',
    owner: 'me',
    member: 'me',
    start: addMonths(end, -8),
    end: addMonths(end, 4),
    renew: addMonths(end, 4),
    due: addMonths(end, 4),
    period: 12,
    currency: 'USD',
    coverage: 2000000,
    premium: 18000,
    payments: [{ id: 'demo-premium', date: addMonths(end, -8), amount: 18000, memo: '年缴' }],
    values: [],
    claims: [],
  })
  db.budgets.push(
    {
      id: 'demo-budget',
      name: '本月餐饮',
      period: 'month',
      start,
      amount: 50000,
      currency: 'USD',
      category: 'food',
    },
    {
      id: 'demo-goal',
      name: '年度储蓄',
      period: 'goal',
      start: end.slice(0, 4) + '-01-01',
      end: end.slice(0, 4) + '-12-31',
      currency: 'USD',
      amount: 1800000,
    },
  )
  db.accounts.push({
    id: 'demo-retire',
    name: '退休储蓄',
    type: 'asset',
    kind: '养老金',
    currency: 'USD',
    owner: 'me',
  })
  db.pensions.push({
    id: 'demo-plan',
    name: '退休储蓄计划',
    currency: 'USD',
    account: 'demo-retire',
    age: 30,
    retire: 65,
    horizon: 90,
    annual: 480000,
    employer: 200000,
    spend: 4200000,
    pension: 1800000,
    rate: 5,
    inflation: 2,
  })
}
export function assetBadge(x,u) {
  const drawn = !x.photo && assetPicture(x)
  if (drawn) return drawn
  if (u.desktop && x.photo && u.db.files.some(f=>f.id===x.photo && f.type?.startsWith('image/')))
    return '<span class="itemBadge"><img alt="" class="itemPhoto" src="'+u.esc(u.base)+'file/'+encodeURIComponent(x.photo)+'"></span>'
  const styles = [
    [/自行车|单车/, '#11847c', '<circle cx="6" cy="16" r="4"/><circle cx="18" cy="16" r="4"/><path d="M6 16l4-8 4 8H6m8 0 3-10h-3M7 7h4"/>'],
    [/车辆|汽车|轿车/, '#117b75', '<path d="M3 11l2.8-6h12.4l2.8 6v7H3zM3 11h18M6 14h2m8 0h2M5 18v2m14-2v2"/>'],
    [/手机|iphone|phone/i, '#8558bd', '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 5h2m-2 14h2"/>'],
    [/电脑|macbook|laptop|电子设备/i, '#3065c8', '<rect x="4" y="4" width="16" height="12" rx="1.5"/><path d="M4 16l-2 3v1h20v-1l-2-3M10 18h4"/>'],
    [/房产|住宅|公寓/, '#ba6530', '<path d="M2 11L12 3l10 8M5 9v12h14V9m-9 12v-7h4v7"/>'],
    [/家具|沙发/, '#b86a2b', '<path d="M5 10V7a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3M5 18v2m14-2v2M2 12a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v6H2z"/>'],
    [/服装|衣物|衣服/, '#b7597c', '<path d="M8 4a4 4 0 0 0 8 0l6 3-2 5-3-1v10H7V11l-3 1-2-5z"/>'],
    [/.*/, '#536981', '<path d="M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10"/>']
  ]
  const [,color,path] = styles.find(([re])=>re.test(x.name+' '+x.kind))
  return '<span class="itemBadge" style="color:'+color+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">'+path+'</svg></span>'
}
function includedAt(x, date) {
  const first = x.switches?.[0]
  return first ? (x.switches.findLast(s=>s.date<=date)?.enabled ?? !first.enabled) : x.include
}
const purchasePrice = x => x.purchasePrice || {currency:x.currency,amount:x.cost}
function assetGroup(x,date) {
  if(x.sold && x.sold<=date) return '已出售'
  return includedAt(x,date) && (x.capitalized || x.quotes.some(q=>q.date>=x.date && q.date<=date))?'计入净资产':'未计入净资产'
}
export function fixedSummary(u, date) {
  const {db,money,member,esc} = u
  const heldAt = day=>db.assets.filter(x=>x.date<=day && (!x.sold || x.sold>day) && (!member || x.owner===member ||
    db.accounts.some(a=>a.id===x.account && (a.owner===member || a.shares?.[member]))))
  const held=heldAt(date)
  if (u.fixedGroup) return u.projected?'<span class="fixedAction">在手 '+held.length+' 件</span>':
    u.button('查看物品（'+held.length+'）›',()=>u.go('assets'),'link fixedAction')
  const costs = new Map()
  let priced=0, included=0
  for (const x of held) {
    const price=purchasePrice(x)
    costs.set(price.currency,(costs.get(price.currency)||0)+price.amount)
    const quote = x.quotes.some(q=>q.date>=x.date && q.date<=date)
    if (quote) priced++
    if (assetGroup(x,date)==='计入净资产') included++
  }
  const amounts = [...costs].map(([code,value])=>code+' '+(u.desktop?cashAmount(u,value,code):money(value/100,code))).join(' · ')
  let total=amounts, note=''
  if (u.desktop && costs.size && [...costs.keys()].some(code=>code!==u.currency)) {
    note='<small>原价 '+amounts+'</small>'
    try {
      let sum=0
      for (const [code,value] of costs)
        sum+=cents(convert(db,decimal(value),code,u.currency,date))
      total=u.currency+' '+cashAmount(u,sum,u.currency)
    } catch (err) {
      if (!err.message.includes('汇率')) throw err
      total='缺少汇率，暂无法折算'
    }
  }
  const label = '固定资产 · 在手 '+held.length+' 件'
  let value = '购入总额<b>'+(total || '—')+'</b>'+note
  if (u.desktop) {
    // Use the same posted balances and ownership shares as the account composition chart.
    const ids = new Set(held.filter(x=>x.account && includedAt(x,date)).map(x=>x.account))
    if (u.page==='accounts' && !u.currentBalance) {
      const first=previous(u.from)
      const prior=new Set(heldAt(first).filter(x=>x.account && includedAt(x,first)).map(x=>x.account))
      const r=u.accountReport || report(db,{from:u.from,to:date,currency:u.currency,member})
      const opening=[...prior].reduce((n,key)=>n+cents(r.balances[key])-cents(r.balanceChanges[key]),0)
      const closing=[...ids].reduce((n,key)=>n+cents(r.balances[key]),0)
      const cell=(cls,text,n)=>'<span class="'+cls+'"><small>'+text+'</small><b class="'+
        cashTone(n)+(text.startsWith('预计')?' cashEstimate':'')+'">'+(u.hideBalances?'••••':money(n/100,u.currency))+'</b></span>'
      if(u.netButton && !u.projected && !u.hideBalances) {
        const items=db.accounts.filter(a=>ids.has(a.id)||prior.has(a.id))
        const title=u.button('',()=>u.go('assets'),'link periodName periodOpen').replace('</button>',()=>
          label+'<small>购入总额 '+(total || '—')+'</small>'+note+'</button>')
        return '<section class="fixedOverview periodHead panel">'+title+
          cell('bankStart','期初余额',opening)+'<span class="bankDelta"><small>期间变动</small>'+
          u.netButton(items,closing-opening)+'</span>'+cell('bankValue','期末余额',closing)+'<span aria-hidden="true">›</span></section>'
      }
      const content='<span class="periodName"><b>'+label+'</b><small>购入总额 '+(total || '—')+'</small>'+note+'</span>'+
        cell('bankStart',estimatedStart(u)?'预计期初':'期初',opening)+
        cell('bankDelta',u.projected?'预计变动':'变动',closing-opening)+
        cell('bankValue',u.projected?'预计期末':'期末',closing)
      if (u.projected) return '<div class="fixedOverview periodHead">'+content+'</div>'
      return u.button('',()=>u.go('assets'),'fixedOverview periodHead').replace('</button>',()=>
        content+'<span aria-hidden="true">›</span></button>')
    }
    let counted
    try {
      const balances = ids.size && (u.accountReport || report(db, {to:date, member, currency:u.currency})).balances
      const amount = [...ids].reduce((n,key)=>n+cents(balances[key]),0)
      counted = u.currency+' '+cashAmount(u,amount,u.currency,u.projected)
    } catch (err) {
      if (!err.message.includes('汇率')) throw err
      counted = '缺少汇率，暂无法折算'
    }
    if(u.page==='assets') return '<div class="assetTotals">'+
      '<div><h2>固定资产</h2><small>截至 '+esc(date)+'</small></div>'+
      '<div class="assetPrimary">计入净资产 · '+included+' 件<strong>'+counted+'</strong></div>'+
      '<div>在手物品购入总额<strong>'+(total||'—')+'</strong>'+note+'</div>'+
      '<div>在手物品<strong>'+held.length+' 件</strong></div></div>'
    value = '<span class="fixedNet">'+(u.projected?'预计':'')+'计入净资产<b>'+counted+'</b></span>'+
      '<span class="fixedCost">在手物品购入总额 '+(total || '—')+note+'</span>'
  }
  const summary = '<span><b>'+label+'</b><small>截至 '+esc(date)+' · '+priced+' 件有估值 · '+included+
    ' 件计入净资产</small></span><span class="fixedAmounts">'+value+'</span>'
  if (u.page==='accounts' && !u.projected) return u.button('',()=>u.go('assets'),'fixedOverview').replace('</button>',()=>summary+'<i>›</i></button>')
  return '<div class="fixedOverview">'+summary+'</div>'
}
function wealth(u, forecasts) {
  const {
    db,
    from,
    to,
    today,
    currency,
    member,
    esc: e,
    button: b,
    field: f,
    money,
    modal,
    save,
    table,
    chart,
    id,
  } = u
  const acc = (i) => db.accounts.find((a) => a.id === i),
    sorted = (a) => [...(a || [])].sort((a, b) => a.date.localeCompare(b.date))
  const people = db.members.map((x) => [x.id, x.name]),
    person = (i) => db.members.find((m) => m.id === i)?.name || '家庭'
  const fmt = (n, c) => (n == null ? '—' : money(n / 100, c))
  const sel = (l, k, v, opts) => f(l, k, v || '', 'select', opts)
  const cur = (x,label='币种') =>
    sel(label, 'currency', x.currency || currency, [
      ['USD', 'USD'],
      ['CNY', 'CNY'],
    ])
  const filterAcc = (test, first = '不关联') => [
    ['', first],
    ...db.accounts.filter(test).map((a) => [a.id, `${a.name} · ${a.currency}`]),
  ]
  const own = (x, k = 'owner', label = '归属') => sel(label, k, x[k] ?? member, [['', '家庭'], ...people])
  const num = (l, k, v, min = 0, step = '0.01', max = '') =>
    `<label>${e(l)}<input type="number" name="${k}" min="${min}" step="${step}" ${max === '' ? '' : `max="${max}"`} value="${e(String(v ?? ''))}" required></label>`
  const amt = (l, k, v) => num(l, k, v == null ? '' : decimal(v))
  const date = (l, k, d) => f(l, k, d || '', 'date')
  const yes = (l, k, v) =>
    sel(l, k, v ? '1' : '0', [
      ['0', '否'],
      ['1', '是'],
    ])
  const section = (title, html, actions = '') =>
    `<section class="panel wealth-panel"><div class="row"><h2 style="flex:1">${title}</h2>${actions}</div>${html}</section>`
  const note = (text) => `<p class="muted">${text}</p>`
  const stats = (items) =>
    `<div class="metrics">${items.map(([l, n]) => `<div class="metric"><div class="muted">${l}</div><strong class="num">${n}</strong></div>`).join('')}</div>`
  const row = (...items) => `<div class="row">${items.join('')}</div>`
  const form = (title, html, submit) => modal(title, `<div class="fields wide">${html}</div>`, submit)
  const check = (ok, msg) => {
    if (!ok) throw Error(msg)
  }
  const req = (s, msg = '请填写名称') => {
    check(s?.trim(), msg)
    return s.trim()
  }
  const put = (d, k, x) => {
    const i = d[k].findIndex((y) => y.id === x.id)
    if (i < 0) d[k].push(x)
    else d[k][i] = x
  }
  const remove = (k, x, also) =>
    b(
      '删除',
      () =>
        modal(
          '确认删除',
          x.purchaseTx ? `<p>删除「${e(x.name)}」的物品记录？原支出会保留。</p>` :
            `<p>删除「${e(x.name)}」${['assets', 'policies'].includes(k) ? '并撤回关联的自动分录' : ''}？</p>`,
          () =>
            save((d) => {
              if (k === 'assets') check(!d.policies.some((p) => p.asset === x.id), '请先解除与保单的关联')
              if (k === 'pensions')
                check(!d.tx.some((t) => t.wealthRef === x.id), '已有缴纳分录，保留计划以核对历史记录')
              if (k === 'budgets' && x.period === 'special')
                check(!d.tx.some(t=>t.budgetId===x.id),'此专项已有支出，请先在流水中取消关联。')
              if (also) also(d)
              d[k] = d[k].filter((y) => y.id !== x.id)
            }),
          '确认删除',
        ),
      'danger',
    )
  const shown = (x) =>
    !member || x.owner === member || acc(x.account)?.owner === member || acc(x.account)?.shares?.[member] > 0
  const linked = (x, q) =>
    sel('关联已入账交易', 'tx', q.tx, [
      ['', '仅记录，不生成分录'],
      ...db.tx
        .filter((t) => !t.wealth && t.lines.some((l) => acc(l.account)?.currency === x.currency))
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((t) => [t.id, `${t.date} ${t.memo}`]),
    ])
  function account(d, x, suffix, label, type, kind) {
    const key = x.id + '-' + suffix
    put(d, 'accounts', {
      id: key,
      name: x.name + ' · ' + label,
      currency: x.currency,
      kind,
      type,
      owner: x.owner,
      shares: x.owner ? {} : x.shares || {},
      wealth: true,
    })
    return key
  }
  function post(d, x, suffix, date, memo, flow, pairs, metadata) {
    const lines = pairs.filter(([, n]) => n).map(([account, n]) => ({ account, amount: decimal(n) }))
    if (!lines.length) return
    const rate = sorted(db.rates)
      .filter((r) => r.date <= date)
      .at(-1)
    d.tx.push({
      id: x.id + '-' + suffix,
      wealth: true,
      wealthRef: x.id,
      ...metadata,
      date,
      memo: x.name + ' · ' + memo,
      flow,
      lines,
      ...(rate ? { fx: String(rate.rate) } : {}),
    })
  }
  function clear(d, x) {
    d.tx = d.tx.filter((t) => t.wealthRef !== x.id)
    const mine = d.accounts.filter((a) => a.wealth && a.id.startsWith(x.id + '-'))
    check(
      !d.tx.some((t) => t.lines.some((l) => mine.some((a) => a.id === l.account))),
      '自动账户已被其他分录使用，请先解除关联',
    )
    d.accounts = d.accounts.filter((a) => !mine.includes(a))
  }
  function revalue(d, x, quotes) {
    const offset = account(d, x, 'revalue', '重估', 'equity', '重估')
    const changes = x.switches || []
    let enabled = !changes[0]?.enabled, carrying = 0
    const basis = []
    // Same-day values precede switches. Each removal reverses the original
    // valuation lots at their own rates, including fractional-cent rounding.
    for (const q of sorted([...quotes,...changes])) {
      if (q.enabled === false) {
        for (const lot of basis) {
          post(d,x,q.id+'-'+lot.id,q.date,'移出净资产','noncash',[
            [x.account,-lot.amount],[offset,lot.amount],
          ])
          const reversal = d.tx.at(-1)
          reversal.valuationBasis = lot.date
          if (lot.fx) reversal.fx = lot.fx
          else delete reversal.fx
        }
        enabled = false
        carrying = 0
        basis.length = 0
        continue
      }
      if (q.enabled) enabled = true
      if (!enabled) continue
      const amount = q.enabled ? quotes.find(v=>v.date===q.date).amount : q.amount
      const delta = amount-carrying
      if (!delta) continue
      post(d, x, q.id, q.date, q.enabled ? '计入净资产' : '价值变动', 'noncash', [
        [x.account, delta],
        [offset, -delta],
      ])
      const tx = d.tx.at(-1)
      if (changes.length) {
        const original = db.tx.find(t => t.id===tx.id && t.date===tx.date)
        if (original?.fx) tx.fx = original.fx
        else delete tx.fx
        basis.push({date:q.date, id:q.id, amount:delta, fx:tx.fx})
      }
      carrying = amount
    }
    return carrying
  }
  function saveAsset(d, x) {
    clear(d, x)
    const { source, include, capitalized, proceeds, sold } = x
    if (source) check(acc(source)?.currency === x.currency, '付款账户与固定资产的币种须一致')
    const exp = () => account(d, x, 'expense', '费用', 'expense', '物品费用')
    if (x.switches?.length) {
      check(!sold || sold >= x.switches.at(-1).date, '出售日不能早于最近一次净资产切换')
      check(x.switches.every(s=>!s.enabled || x.quotes.some(q=>q.date===s.date)), '切换当日的估值可改金额，请保留记录和日期。')
    }
    x.account = include || x.switches?.length ? account(d, x, 'property', '实物', 'asset', '固定资产') : ''
    const books = include && capitalized
    let carrying = 0
    if (source || books) {
      post(
        d,
        x,
        'purchase',
        x.date,
        source ? '购入' : '期初价值',
        source ? (books ? 'investing' : 'operating') : 'opening',
        [
          [books ? x.account : exp(), x.cost],
          [source || account(d, x, 'opening', '期初', 'equity', '期初净资产'), -x.cost],
        ],
      )
      if (books) carrying = x.cost
    }
    if ((include || x.switches?.length) && !capitalized) carrying = revalue(d, x, x.quotes)
    const basis=x.depreciationBase
    if (basis) {
      check(include && !capitalized && x.autoDepreciate && carrying===basis.amount && (!sold || sold>=basis.date),
        '请保留折旧起始日的估值，出售日不能早于折旧起始日。')
    }
    if ((books || basis) && x.depreciate) {
      const start=basis?.date || x.date
      const end = sold || (x.autoDepreciate ? addMonths(start,x.months) : x.depreciatedThrough)
      for (let i = 1; i <= x.months; i++) {
        const month = addMonths(start, i),
          date = month > end ? end : month
        const next = assetMetrics(x, date).book
        post(d, x, 'dep' + i, date, x.autoDepreciate ? '自动折旧' : '折旧', 'noncash', [
          [exp(), carrying - next],
          [x.account, next - carrying],
        ], x.autoDepreciate ? {depreciationMonth:i} : undefined)
        carrying = next
        if (month >= end) break
      }
    }
    if (sold) {
      check(!proceeds || acc(x.destination)?.currency === x.currency, '有出售收入时，请选择同币种收款账户')
      const gain = proceeds - carrying
      post(d, x, 'sold', sold, '出售', 'investing', [
        [x.account, -carrying],
        [x.destination, proceeds],
        [gain > 0 ? account(d, x, 'gain', '处置收益', 'income', '资产处置') : exp(), -gain],
      ])
    }
    put(d, 'assets', x)
  }

  // Keep all valuation, maintenance and depreciation calculations in the asset's currency.
  function setPrice(item,code,amount) {
    if (code===item.currency) {
      delete item.purchasePrice
      item.cost=amount
      return
    }
    check(!item.source && !item.purchaseTx && !item.capitalized,'有关联付款或资本化的物品，请按原账户币种记录。')
    item.purchasePrice={currency:code,amount}
    item.cost=cents(convert(db,decimal(amount),code,item.currency,item.date))
  }
  function correctPrice(x) {
    const price=purchasePrice(x)
    modal('更正购入价 · '+x.name,'<div class="fields">'+
      sel('购入币种','purchaseCode',price.currency,[['USD','USD'],['CNY','CNY']])+
      amt('购入价','price',price.amount)+'</div>'+
      note(x.date+' 购入 · 估值币种 '+x.currency+'。跨币种成本按购入日汇率折算，保留原估值和流水。'),
      v=>save(d=>{
        const item=d.assets.find(y=>y.id===x.id)
        setPrice(item,v.purchaseCode,cents(v.price))
        check(item.cost>=item.residual,'残值不能高于购入价')
      },'assetPrice'),'保存购入价')
  }
  function canStartDepreciation(x) {
    return x.include && !x.sold && !x.capitalized && !x.source && !x.purchaseTx && !x.depreciationBase &&
      x.switches?.length===1 && x.switches[0].enabled && x.quotes.length===1 &&
      x.quotes[0].date===x.switches[0].date && x.quotes[0].amount>0 && !x.maintenance.length
  }
  function startDepreciation(x) {
    const price=purchasePrice(x), code=price.currency, q=x.quotes[0]
    const amount=cents(report(db,{to:q.date,currency:code}).balances[x.account])
    modal('启用自动折旧 · '+x.name,
      stats([['购入价',fmt(price.amount,code)],['起始估值',fmt(amount,code)]])+
      note(q.date+' 起算，首期 '+addMonths(q.date,1)+'。'+
        (code===x.currency?'':'估值改用 '+code+'，保留原估值 '+fmt(q.amount,x.currency)+'。'))+
      '<div class="fields">'+num('剩余寿命（月）','months',x.months || 36,1,1,1200)+amt('预计残值（'+code+'）','residual',0)+'</div>',
      v=>{
        const residual=cents(v.residual)
        check(residual<amount,'残值须低于起始估值')
        const quote={...q,amount}
        if (code!==x.currency) quote.original={currency:x.currency,amount:q.amount}
        const next={...x,currency:code,cost:price.amount,quotes:[quote],autoDepreciate:true,depreciate:true,
          months:+v.months,residual,depreciationBase:{date:q.date,amount}}
        delete next.purchasePrice
        save(d=>{
          saveAsset(d,next)
          check(cents(report(d,{to:q.date,currency:code}).balances[next.account])===amount,'起始估值不一致')
        },'assetPrice')
      },'确认启用')
  }
  function editAsset(x = {}) {
    const assets = filterAcc(
      (a) => ['asset', 'liability'].includes(a.type) && !a.wealth && !a.broker,
      '仅登记已有物品',
    )
    form(
      x.id ? '编辑固定资产' : '新增固定资产',
      f('名称', 'name', x.name) +
        f('类别', 'kind', x.kind || '电子设备') +
        own(x) +
        (x.purchaseTx
          ? '<div class="wide">' + note(e(x.date) + ' · ' + fmt(x.cost, x.currency) +
            ' · 购买日期和金额随原支出更新。请在流水中编辑或解除关联。') + '</div>'
          : date('购买日期', 'date', x.date || today) +
            cur(x,'估值币种') +
            sel('购入币种','purchaseCode',x.purchasePrice?.currency,[['','同估值币种'],['USD','USD'],['CNY','CNY']])+
            amt('购入价', 'cost', purchasePrice(x).amount) +
            sel('付款来源', 'source', x.source, assets) +
            (x.switches?.length
              ? note(x.depreciationBase ? '自动折旧 · '+x.depreciationBase.date+' 起 · '+x.months+' 个月 · 残值 '+fmt(x.residual,x.currency) :
                  canStartDepreciation(x)?'可在物品列表选择「启用自动折旧」，从当前估值起算。':'请在列表中点击物品状态，按当天估值切换是否计入净资产。')
              : yes('计入净资产', 'include', x.include) +
                (u.desktop ? sel('估值模式','valuationMode',
                  x.autoDepreciate?'auto':x.depreciate?'manual':x.capitalized?'cost':'market',[
                    ['market','市价估值'],['cost','不折旧（按购入价）'],['auto','自动折旧（按月）'],
                    ...(x.depreciate && !x.autoDepreciate ? [['manual','手动计提（原模式）']] : []),
                  ]) : yes('资本化', 'capitalized', x.capitalized) +
                    yes('计提折旧', 'depreciate', x.depreciate)) +
                num('寿命（月）', 'months', x.months ?? 36, 1, 1, 1200) +
                amt('残值', 'residual', x.residual ?? 0))) +
        num('使用次数', 'uses', x.uses ?? 0, 0, 1) +
        date('保修截止', 'warranty', x.warranty) +
        date('出售日（未出售留空）', 'sold', x.sold) +
        amt('出售收入', 'proceeds', x.proceeds ?? 0) +
        sel(
          '出售收款账户',
          'destination',
          x.destination,
          filterAcc((a) => isCash(a)),
        ) +
        f('备注', 'memo', x.memo) +
        u.attachment('物品照片', 'photo', x.photo) +
        (x.purchaseTx || x.depreciationBase ? '' : `<div class="wide">${note(u.desktop && !x.switches?.length ?
          '不选付款来源时，不补录消费。按购入价或自动折旧需计入净资产。自动折旧从购入次月起按月计入非现金费用，保存后会补计历史月份。出售时按持有天数结清当月折旧。' :
          '不选付款来源时，不补录消费。资本化资产按账面净值入账，非资本化物品可按手动估值计入净资产。')}</div>`),
      (v) => {
        const {valuationMode:mode,...fields}=v
        const auto=!!x.depreciationBase || (mode ? mode==='auto' : !!x.autoDepreciate && v.depreciate==='1')
        const item = {
          ...x,
          ...fields,
          id: x.id || id(),
          name: req(v.name),
          include: x.switches?.length ? x.include : v.include === '1',
          capitalized: mode ? mode!=='market' : v.capitalized === '1',
          depreciate: auto || (mode ? mode==='manual' : v.depreciate === '1'),
          autoDepreciate: auto,
          cost: x.purchaseTx ? x.cost : cents(v.cost),
          proceeds: cents(v.proceeds),
          residual: x.purchaseTx || x.switches?.length ? x.residual : cents(v.residual),
          months: x.purchaseTx || x.switches?.length ? x.months : +v.months,
          uses: +v.uses,
          quotes: x.quotes || [],
          maintenance: x.maintenance || [],
          depreciatedThrough: mode==='manual' && x.date===v.date ? x.depreciatedThrough : today,
        }
        check(
          item.date && item.date <= today && (!item.sold || (item.sold >= item.date && item.sold <= today)),
          '请检查购买和出售日期',
        )
        check(!item.proceeds || item.sold, '请填写出售日')
        check(!x.id || x.capitalized || item.capitalized || item.include===x.include,'请在列表点击物品状态，预览当天净资产变化后切换。')
        check(!item.capitalized || item.include, '按购入价或折旧入账时，请选择计入净资产')
        check(!item.depreciate || item.capitalized || item.depreciationBase, '仅资本化资产可计提折旧')
        if (x.depreciationBase) check(!item.source && item.currency===x.currency && (!v.purchaseCode || v.purchaseCode===x.currency),'已按估值折旧，请保留当前币种与付款方式。')
        if (!x.purchaseTx) {
          const code=v.purchaseCode || item.currency
          if (x.purchasePrice && code===x.purchasePrice.currency && item.cost===x.purchasePrice.amount &&
              item.currency===x.currency && item.date===x.date && !item.capitalized && !item.source) item.cost=x.cost
          else setPrice(item,code,item.cost)
        }
        check(item.residual <= item.cost, '残值不能高于购入价')
        check(
          !x.id || x.currency === item.currency || !(x.quotes.length + x.maintenance.length),
          '已有历史记录，请保留估值币种。可单独更正购入币种。',
        )
        check(
          [...item.quotes, ...item.maintenance].every(
            (q) => q.date >= item.date && q.date <= (item.sold || today),
          ),
          '现有记录超出持有期',
        )
        save((d) => saveAsset(d, item))
      },
    )
  }
  function history(list, x, key, label, describe, edit, asOf) {
    const rows = asOf ? x[key].filter(t=>t.date<=asOf) : x[key]
    if (!rows?.length) return ''
    return `<details><summary>${label} · ${rows.length}</summary>${table(
      ['日期', '金额', '说明', ...(asOf ? [] : [''])],
      sorted(rows)
        .reverse()
        .map((q) => [
          e(q.date),
          fmt(q.amount, x.currency),
          describe(q),
          ...(asOf ? [] : [row(
            b('编辑', () => edit(q)),
            b(
              '移除',
              () =>
                modal(
                  '移除记录',
                  `<p>移除 ${e(q.date)} 的${label}记录？</p>`,
                  () =>
                    save((d) => {
                      const next = { ...x, [key]: x[key].filter((y) => y.id !== q.id) }
                      if (list === 'assets') saveAsset(d, next)
                      else if (list === 'policies') savePolicy(d, next)
                      else put(d, list, next)
                    }),
                  '确认移除',
                ),
              'danger',
            ),
          )]),
        ]),
    )}</details>`
  }
  // Keep the last entered amount in its own currency. Rounded display values
  // never become the source for the next conversion.
  function valuation(x, q = {}, include = false) {
    const native = x.currency
    const title = include ? '计入净资产' : q.id ? '修改估值' : '记录估值'
    const end = x.sold || today
    const start = q.date || end
    const life = x.months || 36
    const body = '<div class="fields wide valuationFields">'+
      (include ? '<div class="wide">估值日 · '+today+'</div>' :
        date('估值日','date',start)+f('说明','memo',q.memo ?? x.quotes.find(o=>o.date===start)?.memo))+
      amt('估值金额','amount')+cur({currency})+
      '<div class="wide"><strong class="quoteNative" aria-live="polite"></strong>'+
      '<p class="muted quoteBasis"></p></div>'+
      '<details class="wide"><summary>直线折旧估算</summary>'+
      note(e(x.date)+' 购入 · '+fmt(purchasePrice(x).amount,purchasePrice(x).currency)+(x.purchasePrice?' · 购入日折合 '+fmt(x.cost,native):'')+'。按持有天数估算，仅供本次参考，不计提折旧。')+
      '<div class="fields">'+num('使用寿命（月）','months',life,1,1,1200)+
      amt('残值 · '+native,'residual',x.residual ?? 0)+'</div>'+
      '<button type="button" class="useEstimate">使用估算值</button></details>'+
      '<div class="wide quotePreview" hidden aria-live="polite"></div></div>'
    let input, mode = 'latest', confirm, memoEdited = false
    modal(title+' · '+x.name,body,() => {
      if (confirm) return save(confirm)
      const {day,amount} = calculate()
      check(!include || amount>0,'请填写大于零的当前估值')
      const existing = x.quotes.find(o=>o.date===day)
      check(!q.id || !existing || existing.id===q.id,'当天已有估值，请修改对应记录。')
      const original = q.id ? q : existing
      const item = {...original, id:original?.id || id(), date:day, amount,
        memo:include ? original?.memo || '计入净资产' : fields.memo.value}
      const next = {...x,quotes:[...x.quotes.filter(o=>o.id!==item.id),item]}
      if (include) {
        next.include=true
        next.switches=[...(x.switches||[]),{id:id(),date:today,enabled:true}]
      }
      const posted = !x.capitalized && (next.include || next.switches?.length)
      const apply = d=>posted ? saveAsset(d,next) : put(d,'assets',next)
      let text = existing ? note('确认后将更新 '+day+' 的估值。') : ''
      if (posted) {
        const draft = structuredClone(db)
        apply(draft)
        const net = d=>report(d,{to:today,currency,member}).net
        const before = net(db), after = net(draft)
        const delta = cents(after)-cents(before)
        text += '<div class="trendStats"><div><span>调整前</span><b>'+money(before)+'</b></div>'+
          '<div><span>净资产变动</span><b>'+(delta>0?'+':'')+money(delta/100)+'</b></div>'+
          '<div><span>调整后</span><b>'+money(after)+'</b></div></div>'+
          note('按 '+currency+' 显示今天的净资产。估值不改变原支出和现金余额。')
      } else text += note('只保存市场估值，不改变净资产或现金余额。')
      preview.innerHTML = text
      preview.hidden = false
      preview.scrollIntoView({block:'nearest'})
      confirm = apply
      submit.textContent = include ? '确认计入' : '确认保存'
      return false
    },'预览变化')
    const el = document.querySelector('dialog form'), fields = el.elements
    const preview = el.querySelector('.quotePreview'), submit = el.querySelector('[type=submit]')
    const message = el.querySelector('.quoteNative'), basis = el.querySelector('.quoteBasis')
    if (!include) {
      fields.date.min=x.date
      fields.date.max=end
      fields.date.required=true
    }
    function calculate(typing = false) {
      const day = include ? today : fields.date.value
      check(day && day>=x.date && day<=end,'请在持有期内选择估值日。')
      const code = fields.currency.value
      const recent = q.id ? q : sorted(x.quotes).findLast(o=>o.date<=day)
      if (mode==='latest' && recent) {
        input = {value:decimal(recent.amount),code:native}
        basis.textContent = '已填入 '+recent.date+' 的估值，可直接修改金额。'
      } else if (mode!=='manual') {
        const months=Number(fields.months.value), residual=cents(fields.residual.value)
        check(Number.isInteger(months) && months>0 && months<=1200,'使用寿命请填 1 至 1200 个月。')
        check(residual>=0 && residual<=x.cost,'残值应在零与购入价之间。')
        const estimate = assetMetrics({...x,months,residual,depreciate:true,autoDepreciate:false},day).book
        input = {value:decimal(estimate),code:native}
        basis.textContent = '按 '+months+' 个月、残值 '+fmt(residual,native)+' 直线估算，可直接修改金额。'
      } else basis.textContent = '使用手动输入的估值。'
      const n = cents(input.value)
      check(n>=0,'估值不能为负数。')
      const exchange = input.code!==native || code!==native
      const rate = exchange ? usdCnyRate(db,day) : null
      const converted = target => target===input.code ? n : cents(convert(db,input.value,input.code,target,day))
      const amount = converted(native)
      const shown = converted(code)
      if (!typing) fields.amount.value=decimal(shown)
      const other = native==='USD'?'CNY':'USD'
      const detail = '原币估值 '+native+' '+fmt(amount,native)+
        (exchange ? ' · '+other+' '+fmt(converted(other),other)+' · 1 USD = '+rate+' CNY' : '')
      return {day,amount,detail}
    }
    function refresh(typing = false) {
      confirm = null
      preview.hidden = true
      submit.textContent = '预览变化'
      el.querySelector('.error').textContent = ''
      try {
        message.textContent = calculate(typing).detail
        submit.disabled = false
      } catch (err) {
        message.textContent = err.message
        if (mode!=='manual' || input.code!==fields.currency.value) fields.amount.value=''
        submit.disabled = true
      }
    }
    el.addEventListener('input',({target})=>{
      if (target===fields.amount) {
        mode='manual'
        input={code:fields.currency.value,value:fields.amount.value}
      } else if (target===fields.months || target===fields.residual) mode='estimate'
      if (target===fields.memo) memoEdited=true
      if (target===fields.date && !q.id && !memoEdited) fields.memo.value=x.quotes.find(o=>o.date===fields.date.value)?.memo || ''
      refresh(target===fields.amount)
    })
    el.querySelector('.useEstimate').onclick=()=>{
      mode='estimate'
      el.dispatchEvent(new Event('input',{bubbles:true}))
    }
    refresh()
  }
  function event(x, key, q = {}) {
    if (key==='quotes' && u.desktop) return valuation(x,q)
    const label = {
        maintenance: '维护费用',
        quotes: '市场估值',
        payments: '已缴保费',
        claims: '理赔',
        values: '净退保现金价值',
      }[key],
      quote = ['quotes', 'values'].includes(key)
    form(
      label,
      date('日期', 'date', q.date || x.sold || today) +
        amt(`${key === 'claims' ? '实际赔付' : label} · ${x.currency}`, 'amount', q.amount) +
        (key === 'claims'
          ? amt('申请额', 'requested', q.requested) +
            sel('状态', 'status', q.status, [
              ['审核中', '审核中'],
              ['已赔付', '已赔付'],
              ['拒赔', '拒赔'],
            ])
          : '') +
        f('说明', 'memo', q.memo) +
        (quote ? '' : linked(x, q)),
      (v) => {
        check(v.date && (!x.date || v.date >= x.date) && v.date <= (x.sold || today), '请核对记录日期')
        if (quote)
          check(!x[key].some((o) => o.date === v.date && o.id !== q.id), '当天已有估值，请修改原记录')
        const item = { ...v, amount: cents(v.amount), id: q.id || id() }
        if (key === 'claims') item.requested = cents(v.requested)
        const next = { ...x, [key]: [...x[key].filter((o) => o.id !== q.id), item] }
        save((d) => (x.quotes ? saveAsset(d, next) : savePolicy(d, next)))
      },
    )
  }
  function toggleAsset(x, market) {
    if (!x.include && u.desktop) return valuation(x,{},true)
    const enabled = !x.include
    const existing = x.quotes.find(q=>q.date===today)
    const preview = (value) => {
      const change = {id:id(),date:today,enabled}
      const next = {...x,include:enabled,switches:[...(x.switches||[]),change]}
      if (enabled) {
        const amount = cents(value)
        check(amount>0,'请填写大于零的当前估值')
        next.quotes = [...x.quotes.filter(q=>q.date!==today),
          {...(existing || {id:id(),date:today,memo:'计入净资产'}), amount}]
      }
      const draft = structuredClone(db)
      saveAsset(draft,next)
      const balance = d=>report(d,{to:today,currency,member}).net
      const before = balance(db), after = balance(draft)
      const delta = Math.round(after*100)-Math.round(before*100)
      modal((enabled?'计入净资产':'移出净资产')+' · '+x.name,
        '<p>'+today+' 生效 · '+e(person(member))+' · '+currency+'</p>'+
        '<div class="trendStats"><div><span>调整前</span><b>'+money(before)+'</b></div>'+
        '<div><span>净资产变动</span><b>'+(delta>0?'+':'')+money(delta/100)+'</b></div>'+
        '<div><span>调整后</span><b>'+money(after)+'</b></div></div>'+
        note('只调整固定资产和重估权益，保留原支出、现金余额和此前日期的报表。'+
        (enabled ? '之后记录的新估值会同步更新净资产。' : '物品和估值记录会继续保留。')),
        ()=>save(d=>saveAsset(d,next)),enabled?'确认计入':'确认移出')
    }
    if (!enabled) return preview()
    modal('计入净资产 · '+x.name,
      amt('当前估值 · '+x.currency,'value',market)+
      note(today+' 生效。'+(market!=null?'已填入最近估值，请核对。':'请估计今天卖出可收回的金额。')+
        (existing?'确认后会更新今天的估值。':'')),
      v=>preview(v.value),'预览变化')
  }
  function assetHeading(x,m,asOf,original) {
    const editable=asOf===today
    const active=x.autoDepreciate && !m.sold
    const start=x.depreciationBase?.date || x.date
    let next=''
    if (active && asOf>=start) {
      for(let i=1;i<=x.months;i++) {
        const day=addMonths(start,i)
        if(day>asOf && (!x.sold || day<=x.sold)) {
          next=day+' · '+fmt(m.book-assetMetrics(x,day).book,x.currency)
          break
        }
      }
    }
    const value=m.sold?m.market:x.autoDepreciate || x.capitalized?cents(nativeBalance(db,x.account,asOf)):m.market
    const toggle=editable && !m.sold && !x.capitalized && !x.depreciationBase
    const mode=m.sold?'已出售':active?'自动折旧':x.depreciate?'手动折旧':x.capitalized?'按购入价':'市价估值'
    const on=includedAt(x,asOf)
    const status=m.sold?'已出售':on && !x.capitalized && m.market==null?'待估值入账':on?'已计入':'未计入'
    const control=toggle?b(status,()=>toggleAsset(x,m.market),'assetToggle')
      .replace('<button','<button role="switch" aria-checked="'+!!on+'" aria-label="'+e(x.name)+' 计入净资产"'):
      '<span class="assetLocked" title="'+(editable?'按当前入账方式确定':'历史及预计日期只读')+'">'+status+'</span>'
    return '<summary class="assetRow">'+assetBadge(x,u)+
      '<span class="itemName"><b>'+e(x.name)+'</b><small>'+e(x.kind)+' · '+x.date+' 购入</small></span>'+
      '<span class="assetStatus">'+control+'</span><span class="assetMode">'+mode+'</span>'+
      '<span class="itemCost">'+original+'</span>'+
      '<span class="assetValue">'+(value==null?'<small>未估值</small>':fmt(value,x.currency))+'</span>'+
      '<span class="assetNext">'+(active?'<small>下次折旧</small>'+(next || '已提完'):
        editable && canStartDepreciation(x)?b('启用自动折旧',()=>startDepreciation(x),'link'):
        editable && !m.sold && !x.capitalized?b('记录估值',()=>event(x,'quotes'),'link'):'')+'</span>'+
      (editable?b('编辑',()=>editAsset(x),'link'):'<span></span>')+'</summary>'
  }
  function assets() {
    const asOf = u.desktop ? to : today
    const snapshot = asOf !== today
    const items = db.assets.filter(x=>shown(x) && x.date<=asOf)
    const groups=u.desktop?['计入净资产','未计入净资产','已出售'].map(title=>({
      title,rows:items.filter(x=>assetGroup(x,asOf)===title)
    })).filter(g=>g.rows.length):[{title:'',rows:items}]
    return (
      '<section class="panel wealth-panel fixedList"><div class="fixedTop">'+fixedSummary(u,asOf)+
      (snapshot ? b('回到今天管理', u.assetsToday, 'primary') : b('新增物品', () => editAsset(), 'primary'))+'</div>'+
      (snapshot ? note('按截止日展示已登记的物品和估值。回到今天可编辑物品或调整是否计入净资产。') : '') +
      (items.length ? '' : note(snapshot ? '截至该日暂无物品。' : '添加物品后，可查看购入价和日均成本。')) +
      groups.map(({title,rows})=>(u.desktop?'<div class="assetGroup'+(title==='计入净资产'?' inWorth':'')+'">'+
        '<div class="assetColumns"><strong>'+title+' · '+rows.length+' 件</strong><span>净资产</span><span>估值方式</span>'+
        '<span>购入价</span><span>'+(title==='已出售'?'出售收入':snapshot?'截至日价值':'当前价值')+'</span><span>管理</span></div>':'')+
      rows.map((x) => {
          const m = assetMetrics(
              x,
              asOf,
              x.quotes,
              x.maintenance.reduce((n, t) => t.date <= asOf ? n + t.amount : n, 0),
            ),
            fmtX = (n) => fmt(n, x.currency),
            price=purchasePrice(x),
            original=fmt(price.amount,price.currency),
            daily=fmt(Math.round(price.amount/m.held),price.currency)
          const latestSwitch = x.switches?.findLast(s=>s.date<=asOf)
          const status = m.sold ? '已出售' : !includedAt(x,asOf) ? '未计入净资产' :
            x.autoDepreciate ? '自动折旧 · 每月' : x.capitalized ? '账面净值入账' : m.market == null ? '待估值入账' : '按估值入账'
          return '<details class="fixedItem">'+(u.desktop?assetHeading(x,m,asOf,original):'<summary>'+assetBadge(x,u)+
            '<span class="itemName"><b>'+e(x.name)+'</b><small>'+e(x.kind)+' · '+e(x.date)+' 购入</small></span>'+
            (snapshot || m.sold || x.capitalized || x.depreciationBase ? '<span class="itemState">'+status+'</span>' :
              b(status+' ›',()=>toggleAsset(x,m.market),'itemState'+(x.include?' included':'')))+
            '<span class="itemCost"><small>购入价</small>'+original+'</span>'+
            '<span class="itemHeld"><small>持有</small>'+m.held+' 天</span>'+
            '<span class="itemDaily"><small>日均购入</small>'+daily+'/天</span></summary>')+
            '<div class="itemBody">'+
            (u.desktop?'<div class="itemMeta">':'')+
            (latestSwitch ? note('最近切换于 '+e(latestSwitch.date)+' · '+status) : '')+
            (u.desktop?note('持有 '+m.held+' 天'+(x.depreciationBase?' · '+x.depreciationBase.date+' 起按 '+fmtX(x.depreciationBase.amount)+' 折旧 · '+x.months+' 个月 · 残值 '+fmtX(x.residual):'')):'')+
            (u.desktop&&!snapshot?'<details class="itemMore"><summary>更多</summary>':'')+
            (snapshot ? '' : row(u.desktop?'':b('编辑', () => editAsset(x)),
              u.desktop && !x.source && !x.purchaseTx && !x.capitalized ? b('更正购入价',()=>correctPrice(x)):'',
              remove('assets', x, (d) => clear(d, x))))+
            (u.desktop?(snapshot?'':'</details>')+'</div>':'')+
            note([m.sold ? e(x.sold)+' 已出售' : '',x.warranty ? '保修至 '+e(x.warranty) : '', e(x.memo || '')].filter(Boolean).join(' · ')) +
              (x.purchaseTx ? b('查看原支出 ›', () => u.detail(x.purchaseTx), 'link') : '') +
              (u.desktop?'<div class="assetBreakdown"><div><h3>估值与折旧</h3>':'')+
              stats([
                ['购入价', original],
                ['账面净值', fmtX(m.book)],
                [m.sold ? '出售收入' : '最近估值', m.market == null ? '未估值' : fmtX(m.market)],
                ['累计折旧', fmtX(m.depreciation)],
              ]) +
              (u.desktop?'</div><div><h3>持有成本</h3>':'')+
              stats([
                ['日均购入', daily],
                ['日均净成本', fmtX(m.net)],
                ['日均含维护', fmtX(m.full)],
                ...(snapshot ? [] : [[`单次 · ${x.uses} 次`, fmtX(m.perUse)]]),
              ]) +
              (u.desktop?'</div></div>':'')+
              (snapshot ? '' : row(
                x.depreciationBase?'':b('记录估值', () => event(x, 'quotes')),
                b('记录维护', () => event(x, 'maintenance')),
                x.depreciate && !x.autoDepreciate && !m.sold && x.depreciatedThrough < today
                  ? b('补提截至今天折旧', () =>
                      save((d) => saveAsset(d, { ...x, depreciatedThrough: today })),
                    )
                  : '',
                x.photo
                  ? `<a href="${e(u.base)}file/${encodeURIComponent(x.photo)}" download>下载照片</a>`
                  : '',
              )) +
              history(
                'assets',
                x,
                'quotes',
                '估值',
                (q) => e(q.memo)+(q.original?' · 原估值 '+fmt(q.original.amount,q.original.currency):''),
                (q) => event(x, 'quotes', q),
                snapshot || x.depreciationBase ? asOf : null,
              ) +
              history(
                'assets',
                x,
                'maintenance',
                '维护',
                (q) => e(q.memo),
                (q) => event(x, 'maintenance', q),
                snapshot ? asOf : null,
              ) + '</div></details>'
        })
        .join('')+(u.desktop?'</div>':'')).join('') +
        (!u.desktop && items.length ? '<details class="itemHelp"><summary>成本如何计算</summary>'+note('持有天数含购入日。日均购入为购入价除以持有天数，日均净成本扣除估值或出售收入，日均含维护再加上维护支出。维护记录仅用于成本分析。')+'</details>':'')+'</section>'
    )
  }
  function savePolicy(d, x) {
    clear(d, x)
    x.account = x.values.length ? account(d, x, 'surrender', '净退保价值', 'asset', '保单') : ''
    if (x.account) revalue(d, x, x.values)
    put(d, 'policies', x)
  }
  function editPolicy(x = {}) {
    form(
      x.id ? '编辑保单' : '新增保单',
      f('保单昵称', 'name', x.name) +
        f('保险公司', 'insurer', x.insurer) +
        f('险种', 'kind', x.kind) +
        cur(x) +
        own(x, 'owner', '投保人') +
        own(x, 'member', '被保险人') +
        f('受益人昵称', 'beneficiary', x.beneficiary) +
        sel('关联物品', 'asset', x.asset, [['', '无'], ...db.assets.map((a) => [a.id, a.name])]) +
        amt('保额', 'coverage', x.coverage) +
        amt('每期保费', 'premium', x.premium) +
        num('缴费间隔（月）', 'period', x.period ?? 12, 1, 1) +
        date('起保日', 'start', x.start || today) +
        date('保障截止', 'end', x.end) +
        date('下次缴费', 'due', x.due) +
        date('续保日期', 'renew', x.renew),
      (v) => {
        check(v.start && (!v.end || v.start <= v.end), '请核对保障期限')
        check(
          !x.id || x.currency === v.currency || !(x.payments.length + x.values.length + x.claims.length),
          '已登记保单记录，不能改币种',
        )
        save((d) =>
          savePolicy(d, {
            ...x,
            ...v,
            id: x.id || id(),
            name: req(v.name),
            period: +v.period,
            premium: cents(v.premium),
            coverage: cents(v.coverage),
            payments: x.payments || [],
            claims: x.claims || [],
            values: x.values || [],
          }),
        )
      },
    )
  }
  function insurance() {
    const policies = db.policies.filter((x) => !member || x.member === member || x.owner === member)
    const add = b('新增保单', () => editPolicy(), 'primary')
    if (!policies.length)
      return section('还没有保单', note('添加保单，查看保障额度、下次缴费日和续保日。'), add)
    const columns = [...(u.desktop ? ['保单', '被保险人'] : ['被保险人', '保障']), '保额', '下次缴费', '续保日']
    const values = x => [
      ...(u.desktop ? [e(x.name), e(person(x.member))] : [e(person(x.member)), e(x.name)]),
      fmt(x.coverage,x.currency), e(x.due || '—'), e(x.renew || '—'),
    ]
    const events = [['payments','缴费'], ['claims','理赔'], ['values','净退保价值']]
    const details = policies.map(x => {
      const sum = k => fmt(x[k].reduce((s, t) => s + t.amount, 0), x.currency)
      const actions = row(b('编辑', () => editPolicy(x)), remove('policies', x, d=>clear(d,x)))
      const asset = db.assets.find(a=>a.id===x.asset)
      const body = note([x.insurer, x.kind, x.start+' 至 '+(x.end || '长期'), asset?.name].filter(Boolean).map(e).join(' · ')) +
        note(`投保人 ${e(person(x.owner))} · 被保险人 ${e(person(x.member))} · 受益人 ${e(x.beneficiary || '—')}`) +
        stats([
          [`每 ${x.period} 个月缴费`, fmt(x.premium, x.currency)],
          ['已缴', sum('payments')],
          ['已赔', sum('claims')],
          ['净退保价值', fmt(sorted(x.values).at(-1)?.amount, x.currency)],
        ]) +
        row(...events.map(([k,l]) => b('记录' + l, () => event(x,k)))) +
        events.map(([k,l])=>history('policies', x, k, l,
          q => `${q.status ? e(q.status) + ' · 申请 ' + fmt(q.requested, x.currency) + ' ' : ''}${e(q.memo || '')}`,
          q => event(x,k,q),
        )).join('')
      if (!u.desktop) return section(e(x.name), body, actions)
      const summary = values(x).map((value,i)=>'<span><small>'+columns[i]+'</small>'+value+'</span>').join('')
      return '<details class="policyItem"><summary>'+summary+'</summary><div class="policyBody">'+
        body+actions+'</div></details>'
    }).join('')
    const basis = note('保额单列展示，净退保价值按记录日期入账。缴费和理赔可关联已有流水。')
    if (u.desktop)
      return section('保障明细 · '+policies.length+' 份', basis+'<div class="policyList">'+details+'</div>', add)
    return section('保障明细', basis+table(columns,policies.map(values)), add) + details
  }
  function editPlan(x = {}) {
    form(
      x.id ? '修改预测假设' : '新增退休计划',
      f('计划名称', 'name', x.name) +
        sel(
          '已有退休资产账户',
          'account',
          x.account,
          filterAcc(
            (a) => a.type === 'asset' && !a.wealth && !a.broker && !isCash(a),
            '请选择非现金退休账户',
          ),
        ) +
        num('目前年龄', 'age', x.age, 0, 1, 120) +
        num('退休年龄', 'retire', x.retire, 1, 1, 120) +
        num('预测至年龄', 'horizon', x.horizon, 1, 1, 125) +
        amt('每年个人投入', 'annual', x.annual) +
        amt('每年雇主投入', 'employer', x.employer) +
        amt('退休年支出（今日价格）', 'spend', x.spend) +
        amt('预计年养老金（今日价格）', 'pension', x.pension) +
        num('年回报率 %', 'rate', x.rate, -99, 0.01, 100) +
        num('年通胀率 %', 'inflation', x.inflation, -99, 0.01, 100),
      (v) => {
        const a = acc(req(v.account, '请选择账户'))
        check(
          !x.id || x.account === v.account || !db.tx.some((t) => t.wealthRef === x.id),
          '此计划已有缴纳记录，请保留原账户',
        )
        check(
          !db.pensions.some((p) => p.account === v.account && p.id !== x.id),
          '此账户已有退休计划，请直接修改',
        )
        check(+v.age <= +v.retire && +v.retire < +v.horizon, '请核对年龄与退休期限')
        save((d) =>
          put(d, 'pensions', {
            id: x.id || id(),
            name: req(v.name),
            currency: a.currency,
            account: a.id,
            age: +v.age,
            retire: +v.retire,
            horizon: +v.horizon,
            annual: cents(v.annual),
            employer: cents(v.employer),
            spend: cents(v.spend),
            pension: cents(v.pension),
            rate: +v.rate,
            inflation: +v.inflation,
          }),
        )
      },
    )
  }
  function contribute(x) {
    form(
      '登记缴纳',
      date('日期', 'date', today) +
        amt('个人缴纳', 'annual', 0) +
        amt('雇主缴纳', 'employer', 0) +
        sel(
          '个人资金来源',
          'source',
          '',
          filterAcc((a) => a.id !== x.account && a.currency === x.currency && isCash(a)),
        ),
      (v) => {
        const own = cents(v.annual),
          match = cents(v.employer)
        check(
          v.date && v.date <= today && own + match > 0 && (!own || v.source),
          '请核对日期、金额和个人资金来源',
        )
        save((d) => {
          const k = id(),
            p = { ...x, owner: acc(x.account).owner, shares: acc(x.account).shares }
          if (own)
            post(d, x, k + '-self', v.date, '个人缴纳', 'investing', [
              [x.account, own],
              [v.source, -own],
            ])
          if (match)
            post(d, x, k + '-employer', v.date, '雇主缴纳', 'noncash', [
              [x.account, match],
              [account(d, p, 'match', '雇主缴纳', 'income', '雇主缴纳'), -match],
            ])
        })
      },
    )
  }
  function retirement() {
    return (
      section(
        '退休计划',
        note(
          '基于账户今日余额逐年复利，年末定额缴纳。退休后每年末按通胀调整支出与养老金，余额为负表示资金不足。仅作假设测算。',
        ),
        b('新增计划', () => editPlan(), 'primary'),
      ) +
      db.pensions
        .filter(shown)
        .map((x) => {
          const a = acc(x.account),
            current = Math.round(nativeBalance(db, x.account, today) * 100)
          const p = projectRetirement(x, current),
            m = (n) => fmt(n, x.currency)
          const history = sorted(db.tx.filter((t) => t.lines.some((l) => l.account === x.account))).reverse()
          return section(
            e(x.name),
            note(
              `${e(a.name)} · ${x.age} 岁至 ${x.retire} 岁 · 年回报 ${x.rate}% · 通胀 ${x.inflation}% · 每年投入 ${m(x.annual + x.employer)}`,
            ) +
              stats([
                ['当前余额', m(current)],
                ['退休时预测', m(p.atRetirement)],
                ['预计需求', m(p.needed)],
                ['预计缺口', m(p.gap)],
              ]) +
              chart(
                p.balances.map((o) => ({
                  date: addMonths(today, (o.age - x.age) * 12),
                  value: o.balance / 100,
                })),
                x.currency,
              ) +
              `<details><summary>账户历史 · ${history.length}</summary>` +
              table(
                ['日期', '摘要', '变动', '当日余额', ''],
                history.map((t) => [
                  e(t.date),
                  e(t.memo),
                  m(t.lines.filter((l) => l.account === x.account).reduce((n, l) => n + cents(l.amount), 0)),
                  money(nativeBalance(db, x.account, t.date), x.currency),
                  t.wealthRef === x.id
                    ? b('撤回', () =>
                        modal(
                          '撤回缴纳',
                          `<p>${e(t.memo)}</p>`,
                          () =>
                            save((d) => {
                              d.tx = d.tx.filter((y) => y.id !== t.id)
                            }),
                          '撤回',
                        ),
                      )
                    : '',
                ]),
              ) +
              '</details>',
            row(
              b('登记缴纳', () => contribute(x)),
              b('调整假设', () => editPlan(x)),
              remove('pensions', x),
            ),
          )
        })
        .join('')
    )
  }
  function editMember(x = {}) {
    form('家庭成员', f('昵称', 'name', x.name), (v) =>
      save((d) => put(d, 'members', { id: x.id || id(), name: req(v.name) })),
    )
  }
  function share(a) {
    form(
      '分配持有比例',
      db.members
        .map((m, i) =>
          num(m.name + ' %', 'p' + i, a.owner === m.id ? 100 : a.shares?.[m.id] || 0, 0, 0.01, 100),
        )
        .join('') + note('合计 100% 或留作家庭未分配（全部为零）。该比例影响整个持有期间。'),
      (v) => {
        const shares = Object.fromEntries(
          db.members.map((m, i) => [m.id, +v['p' + i]]).filter(([, n]) => n > 0),
        )
        const owner = Object.keys(shares).find((i) => shares[i] === 100) || ''
        check(
          !Object.keys(shares).length || Object.values(shares).reduce((s, n) => s + cents(n), 0) === 10000,
          '持有比例总计须为 100%',
        )
        save((d) => {
          const ownership = { owner, shares: owner ? {} : shares }
          const source = [...d.assets, ...d.policies].find((x) => x.account === a.id)
          if (source) {
            if (d.policies.includes(source)) savePolicy(d, { ...source, ...ownership })
            else saveAsset(d, { ...source, ...ownership })
          } else {
            put(d, 'accounts', { ...a, ...ownership })
            for (const linked of d.accounts.filter((y) => y.broker === a.id)) Object.assign(linked, ownership)
          }
        })
      },
    )
  }
  function household() {
    const r = report(db, { from, to, currency })
    const m = (n) => money(n, currency)
    const counts = (i) =>
      db.policies.filter((p) => p.member === i && p.start <= to && (!p.end || p.end >= to)).length
    const securities = db.accounts.filter(
      (a) =>
        a.type === 'asset' && ['证券', '证券持仓', '持仓', '投资资产', '证券现金', '养老金'].includes(a.kind),
    )
    const groups = new Map()
    for (const a of db.accounts.filter((a) => a.type === 'asset')) {
      const k = securities.includes(a)
        ? '投资与养老金'
        : isCash(a)
          ? '流动资金'
          : ['实物资产', '固定资产', '累计折旧'].includes(a.kind)
            ? '固定资产'
            : a.kind.includes('应收')
              ? '应收款'
              : '其他资产'
      groups.set(k, (groups.get(k) || 0) + r.balances[a.id])
    }
    const groupsBySize = [...groups].filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1])
    const positive = groupsBySize.reduce((n, [, v]) => n + Math.max(0, v), 0)
    const activePolicies = db.policies.filter((p) => p.start <= to && (!p.end || p.end >= to)).length
    const family =
      '<section class="panel family"><div class="spread"><h2>家庭财务总览</h2><small>' +
      e(to) +
      ' · ' +
      e(currency) +
      '</small></div>' +
      '<small>家庭净资产</small><strong class="total">' +
      m(r.net) +
      '</strong>' +
      '<div class="spread"><span>资产 ' +
      m(r.assets) +
      '</span><span>负债 ' +
      m(r.liabilities) +
      '</span></div>' +
      (r.net >= 0 && r.liabilities >= 0 && r.assets > 0
        ? '<div class="debt"><i style="width:' +
          (100 * r.net) / r.assets +
          '%"></i></div><small>净资产占比 ' +
          ((100 * r.net) / r.assets).toFixed(1) +
          '%　负债占比 ' +
          ((100 * r.liabilities) / r.assets).toFixed(1) +
          '%</small>'
        : '') +
      '<div class="distribution">' +
      groupsBySize
        .map(
          ([k, v]) =>
            '<div><div class="amounts"><span>' +
            e(k) +
            '</span><b>' +
            m(v) +
            '</b><small>' +
            (v > 0 ? ((100 * v) / positive).toFixed(1) + '%' : '—') +
            '</small></div><div class="track"><i style="width:' +
            (v > 0 ? (100 * v) / positive : 0) +
            '%"></i></div></div>',
        )
        .join('') +
      '</div>' +
      '<small>按账面余额汇总。分类占比按正余额计算。</small></section>' +
      '<div class="familyLinks">' +
      b('投资组合　' + (db.trades.length ? (db.quotes.length ? '查看估值' : '待估值') : '待录入'), () =>
        u.go('investments'),
      ) +
      b('本期结余　' + m(r.profit), () => u.analysis('tx', 'profit')) +
      b('家庭保单　' + activePolicies + ' 份生效中', () => u.go('insurance')) +
      b('固定资产　' + db.assets.length + ' 项', () => u.go('assets')) +
      '</div>'
    return (
      family +
      section(
        '家庭成员',
        note(`合并口径 · ${e(from)} 至 ${e(to)} · 未分配比例的共同账户仅计入家庭。`) +
          table(
            ['成员', '资产', '负债', '净资产', '收入', '支出', '投资及养老金', '生效保单', ''],
            db.members.map((x) => {
              const s = report(db, { from, to, currency, member: x.id })
              return [
                e(x.name),
                ...[
                  s.assets,
                  s.liabilities,
                  s.net,
                  s.income,
                  s.expense,
                  securities.reduce((n, a) => n + s.balances[a.id], 0),
                ].map(m),
                counts(x.id),
                row(
                  b('编辑', () => editMember(x)),
                  remove('members', x, (d) => {
                    check(
                      ![...d.accounts, ...d.policies, ...d.assets, ...d.budgets].some(
                        (a) => a.owner === x.id || a.shares?.[x.id] || a.member === x.id,
                      ),
                      '请先解除成员关联',
                    )
                  }),
                ),
              ]
            }),
          ),
        b('新增成员', () => editMember(), 'primary'),
      ) +
      section(
        '账户归属',
        table(
          ['账户', '类别', '归属或份额', '期末余额', ''],
          db.accounts
            .filter((a) => a.type !== 'equity')
            .map((a) => [
              e(a.name),
              e(a.kind),
              e(
                a.owner
                  ? person(a.owner)
                  : Object.entries(a.shares || {})
                      .map(([i, n]) => person(i) + ' ' + n + '%')
                      .join(' / ') || '未分配',
              ),
              m(r.balances[a.id]),
              db.members.length &&
              !a.broker &&
              (!a.wealth || [...db.assets, ...db.policies].some((x) => x.account === a.id))
                ? b('分配', () => share(a))
                : '',
            ]),
        ),
      ) +
      section('家庭净资产变化', chart(dailyWorth(db,from,to,currency),currency,{worth:true,label:'家庭净资产',member:'',previous:report(db,{to:plusDays(from,-1),currency}).net}))
    )
  }
  function editBudget(x = {}) {
    form(
      '预算及储蓄目标',
      f('名称', 'name', x.name) +
        sel('类型', 'period', x.period || 'month', [
          ['month', '月度预算'],
          ['year', '年度预算'],
          ['goal', '储蓄目标'],
        ]) +
        date('起始日', 'start', x.start || from) +
        date('目标截止日（仅储蓄）', 'end', x.end) +
        cur(x) +
        amt('金额', 'amount', x.amount) +
        own(x) +
        sel(
          '费用分类',
          'category',
          x.category,
          filterAcc((a) => a.type === 'expense', '全部'),
        ) +
        f('项目名称', 'project', x.project) +
        note('月度、年度按起始日所在自然月或年统计。储蓄目标按起止日累计收支结余。'),
      (v) => {
        check(v.start && cents(v.amount) > 0, '请填写起始日和正数金额')
        check(
          v.period !== 'goal' || (v.end && v.end >= v.start && !v.category),
          '请指定有效储蓄期限并清空费用分类',
        )
        const start =
          v.period === 'month'
            ? v.start.slice(0, 7) + '-01'
            : v.period === 'year'
              ? v.start.slice(0, 4) + '-01-01'
              : v.start
        save((d) =>
          put(d, 'budgets', { ...v, name: req(v.name), amount: cents(v.amount), start, id: x.id || id() }),
        )
      },
    )
  }
  const budgetKinds = {daily:'日常预算', special:'专项预算', month:'月度预算', year:'年度预算', goal:'储蓄目标'}
  const cycles={month:'每月',week:'每周',term:'按学期',custom:'自定义区间'}
  function budgetEditor(x={}) {
    if (x.id && !['daily','special'].includes(x.period)) return editBudget(x)
    const options=Object.entries(budgetKinds).filter(([k])=>k!=='month')
    const linked=x.id && db.tx.some(t=>t.budgetId===x.id)
    const categories=db.accounts.filter(a=>a.type==='expense' && (!a.archived||a.id===x.category) && !a.broker && !a.wealth)
      .map(a=>[a.id,categoryPath(db.accounts,a).map(p=>p.name).join(' / ')+' · '+a.currency])
    const initial=x.start || (from<=today && today<=to ? today : from)
    const fixed=(label,key,value,text)=>'<label>'+label+'<input name="'+key+'" value="'+e(value)+'" type="hidden"><span class="budgetFixed">'+e(text)+'</span></label>'
    const termLine=(term={})=>'<div class="termLine">'+date('学期开始','termStart',term.start)+date('学期结束','termEnd',term.end)+
      '<button type="button" data-remove aria-label="移除学期">×</button></div>'
    modal(x.id?'编辑预算':'新增预算','<div class="fields budgetFields">'+
      (x.id?fixed('类型','period',x.period,budgetKinds[x.period]):sel('类型','period','daily',options))+
      f('名称','name',x.name)+amt('每期金额','amount',x.amount)+cur(x)+
      sel('周期','cycle',x.cycle||'month',Object.entries(cycles))+
      date('起始日','start',initial)+date('截止日','end',x.end)+
      '<div class="wide termPeriods"><div>'+(x.terms||[{}]).map(termLine).join('')+
        '</div><button type="button" class="link" data-add>＋ 添加学期</button></div>'+
      sel('支出分类','category',x.category,[['','全部日常支出'],...categories])+
      (linked?fixed('归属','owner',x.owner||'',person(x.owner)):own(x))+
      '<p class="wide muted budgetGuide"></p></div>',(v,el)=>{
        const {period,owner,currency,cycle}=v
        check(cents(v.amount)>0,'请填写正数金额')
        const item={id:x.id || id(),name:req(v.name),period,currency,owner,amount:cents(v.amount)}
        if (period==='daily') item.cycle=cycle
        if (cycle==='term') {
          item.terms=[...el.querySelectorAll('.termLine')].map(r=>({
            start:r.querySelector('[name=termStart]').value,end:r.querySelector('[name=termEnd]').value
          })).sort((a,b)=>a.start.localeCompare(b.start))
          check(item.terms.length && item.terms.every(p=>p.start && p.end>=p.start),'请填写每个学期的起止日。')
          check(item.terms.every((p,i)=>!i || p.start>item.terms[i-1].end),'学期日期不能重叠。')
          item.start=item.terms[0].start
          item.end=item.terms.at(-1).end
        } else {
          check(v.start,'请填写起始日')
          if (period==='special' || period==='goal' || cycle==='custom') {
            check(v.end && v.end>=v.start,'截止日不能早于起始日')
            item.start=v.start
            item.end=v.end
          } else item.start=period==='year'?v.start.slice(0,4)+'-01-01':periodStart(v.start,cycle)
        }
        if (v.category) {
          const a=acc(v.category)
          check(!owner || a.owner===owner || a.shares?.[owner]>0,'该分类不属于所选成员，请调整归属或分类。')
          item.category=v.category
        }
        save(d=>{
          if (linked) check(!d.tx.some(t=>t.budgetId===x.id && (t.date<item.start || t.date>item.end)),
            '所选期间未包含该专项的全部支出。请调整日期或先在流水中取消关联。')
          put(d,'budgets',item)
        })
      })
    const el=document.querySelector('dialog form')
    const {period,cycle,start,end,category}=el.elements
    const terms=el.querySelector('.termPeriods')
    const refresh=()=>{
      const kind=period.value
      const daily=kind==='daily', term=daily && cycle.value==='term'
      cycle.disabled=cycle.parentNode.hidden=!daily
      category.disabled=category.parentNode.hidden=!daily
      start.disabled=start.parentNode.hidden=term
      terms.hidden=!term
      end.disabled=end.parentNode.hidden=!(kind==='special'||kind==='goal'||(daily && cycle.value==='custom'))
      start.parentNode.firstChild.textContent=daily && cycle.value!=='custom'?'首期内任意一天':kind==='year'?'年度内任意一天':'起始日'
      const timing={week:'每周一重置',month:'每月 1 日重置',term:'按填写的各学期重置，学期间隔不计入',custom:'只统计指定日期区间'}
      el.querySelector('.budgetGuide').textContent={
        daily:timing[cycle.value]+'。已关联专项的支出不计入日常预算。',
        special:'记账时选择这个专项。可跨月，普通标签不影响预算。',
        goal:'统计起止日内的收支结余。',
        year:'从所选年份的 1 月 1 日起统计全年支出，包含专项。'
      }[kind]
    }
    terms.querySelector('[data-add]').onclick=()=>terms.firstElementChild.insertAdjacentHTML('beforeend',termLine())
    terms.onclick=ev=>{if(ev.target.matches('[data-remove]'))ev.target.closest('.termLine').remove()}
    period.onchange=cycle.onchange=refresh
    refresh()
  }

  function budgetEntries(x,result) {
    const {start,end,actual,entries,goal}=result
    const amount=goal?'收支结余':'支出合计'
    const rows=entries.slice().sort((a,b)=>b.t.date.localeCompare(a.t.date)).map(({t,amount})=>
      [e(t.date),b(t.memo || '查看流水',()=>u.detail(t.id),'link'),fmt(amount,x.currency)])
    modal(x.name+' · '+(goal?'收支明细':'支出明细'),
      '<div class="budgetBreakdown"><small>'+start+' 至 '+end+' · '+e(person(x.owner))+'</small>'+
      '<strong>'+amount+'　'+x.currency+' '+fmt(actual,x.currency)+'</strong></div>'+
      (rows.length ? table(['日期','流水',goal?'结余变动':'支出'],rows):note('这段时间暂无符合条件的记录。')))
  }

  function trial(x, cache) {
    const code=x.currency, projection=forecasts[code]
    const money=n=>fmt(n,code)
    const trialFrom=from>today?from:today
    const spans=budgetPeriods(x,trialFrom,to).map(({start,end})=>{
      const {actual}=budgetResult(db,x,start,cache)
      return {start:start<trialFrom?trialFrom:start,end,remaining:Math.max(0,x.amount-actual)}
    })
    const first=spans[0], max=first.end<to?first.end:to
    const lines=projection.rows.filter(r=>!r.actual).map(r=>[e(r.date),e(r.plan?.name || r.posted),forecastStatus(r),money(r.value)])
    const later=spans.slice(1).map((p,i)=>'<label><span>'+p.start+' 至 '+p.end+' · 可用 '+money(p.remaining)+'</span>'+
      '<input type="number" name="deduct'+i+'" min="0" max="'+decimal(p.remaining)+'" step="0.01" placeholder="扣除金额"></label>').join('')
    modal('预算试算 · '+x.name,
      '<div class="budgetBreakdown"><small>'+first.start+' 至 '+first.end+' · 实际币种 '+code+'</small>'+
      '<strong>本期未用额度　'+money(first.remaining)+'</strong></div>'+
      '<details class="trialReview" open><summary>已计入预测的收付 · '+code+' · '+lines.length+' 笔</summary>'+
      (lines.length?table(['日期','摘要','状态',code],lines):note('截至目标日暂无已安排的收付。'))+'</details>'+
      '<div class="fields trialInputs">'+
      amt('本期还需额外支出 · '+code,'amount')+
      sel('试算方式','mode','spread',[['spread','按剩余天数均摊'],['once','指定日期单次支出']])+
      date('查看日末余额','date',max)+'</div>'+
      (later?'<details class="trialLater"><summary>后续 '+(spans.length-1)+' 期 · 核对已安排金额</summary>'+
       '<p>后续各期按未用额度估算。请填入其中已安排的金额，留空按零扣除。</p>'+later+'</details>':'')+
      '<p class="muted trialHint"></p>'+
      '<label class="trialCheck"><input type="checkbox" name="reviewed" required>已核对本期及后续收付，试算金额不含已安排的支出</label>'+
      '<div class="trialResult" hidden aria-live="polite"></div>',v=>{
        const once=v.mode==='once'
        check(v.date>=first.start && v.date<=(once?max:to),'请在所选预测区间内选择日期。')
        check(v.reviewed,'请先核对已安排的收付。')
        const amount=cents(v.amount)
        check(amount>=0,'请填写本期额外支出金额。')
        const periods=once?[{start:v.date,end:v.date,amount}]:spans.map((p,i)=>{
          if (!i) return {...p,amount}
          const deduction=cents(v['deduct'+(i-1)] || '0')
          check(deduction>=0 && deduction<=p.remaining,'已安排金额需在该期未用额度以内。')
          return {...p,amount:p.remaining-deduction}
        })
        const closing=projection.rows.filter(r=>r.date<=v.date).at(-1)?.balance ?? projection.start
        const row=(label,date,baseline)=>{
          const spending=budgetImpact(periods,date)
          return [label+' '+date,money(baseline),money(-spending || 0),money(baseline-spending),money(-spending || 0)]
        }
        const output=el.querySelector('.trialResult')
        output.innerHTML='<strong>日末可用现金 · '+code+'</strong>'+
          table(['日期','原预测','现金影响','试算后','净资产影响'],[row('查看日',v.date,closing),row('目标日',to,projection.balance)])+
          '<small>净资产影响仅含本次额外支出。'+(amount>first.remaining?'本期超出预算 '+money(amount-first.remaining)+'。':'')+'</small>'
        output.hidden=false
        output.scrollIntoView({block:'nearest'})
        return false
      },'查看试算')
    const el=document.querySelector('dialog form')
    Object.assign(el.elements.date,{min:first.start,required:true})
    const refresh=()=>{
      const once=el.elements.mode.value==='once'
      const date=el.elements.date
      date.parentNode.firstChild.textContent=once?'额外支出日':'查看日末余额'
      date.max=once?max:to
      if (date.value>date.max) date.value=date.max
      el.elements.amount.min=once?'0.01':'0'
      const section=el.querySelector('.trialLater')
      if (section) {
        section.hidden=once
        for (const input of section.querySelectorAll('input')) input.disabled=once
      }
      el.querySelector('.trialHint').textContent=(once?'仅在指定日期扣除，不计算后续周期。':
        '本期按剩余 '+(days(first.start,first.end)+1)+' 天均摊。'+(later?'后续各期按扣除已安排金额后的额度均摊。':''))+
        '按即时现金支出计算，不保存、不记账。'
    }
    el.addEventListener('input',ev=>{
      el.querySelector('.trialResult').hidden=true
      if (ev.target!==el.elements.reviewed) el.elements.reviewed.checked=false
    })
    el.elements.mode.onchange=refresh
    refresh()
  }
  function livingSettings() {
    if(u.book!=='personal' || (member && member!=='me')) return ''
    const cfg=db.settings.find(x=>x.id===livingId), start='2027-01-01'
    const allocated=monthlyCategories(db,to<start?start:to).reduce((s,x)=>s+x.amount,0)
    const edit=()=>modal('日常消费 · 2027 年 1 月起',
      amt('每月目标 · USD','target',cfg?.target??100000)+amt('每月预计消费 · USD','expected',cfg?.expected??110000)+
      note('分类预算包含在总目标内。预计消费扣除当月已发生及已安排的同类支出后，按剩余天数分摊。'),
      v=>save(d=>{
        const item={id:livingId,start,currency:'USD',owner:'me',target:cents(v.target),expected:cents(v.expected)}
        const i=d.settings.findIndex(x=>x.id===livingId)
        if(i<0) d.settings.push(item)
        else d.settings[i]=item
      }),'保存设置')
    return '<div class="spread">'+(cfg?note('2027-01 起 · 每月目标 '+fmt(cfg.target,'USD')+' · 已分配 '+fmt(allocated,'USD')+
      (allocated>cfg.target?' · 超出 ':' · 未分配 ')+fmt(Math.abs(cfg.target-allocated),'USD')+' · 每月预计消费 '+fmt(cfg.expected,'USD')):'')+
      b('设置月目标与预测',edit,'link')+'</div>'
  }
  function budgetDeck(items) {
    const cache=new Map()
    const cards=items.map(x=>{
      const periods=budgetPeriods(x,from,to)
      const asOf=(periods.find(p=>p.start<=today && p.end>=today) || (forecasts?periods[0]:periods.at(-1))).start
      let result
      try {
        result=budgetResult(db,x,asOf,cache)
      } catch (error) {
        if (!error.message.includes('USD/CNY 汇率')) throw error
        return '<article class="panel budgetCard"><h3>'+e(x.name)+'</h3>'+note(e(error.message))+
          '<footer>'+b('编辑',()=>budgetEditor(x),'link')+'</footer></article>'
      }
      const {start,end,actual,goal}=result
      const left=x.amount-actual
      const category=x.category?categoryPath(db.accounts,acc(x.category)).map(p=>p.name).join(' / '):''
      const scoped=[person(x.owner),category,x.project].filter(Boolean).map(e).join(' · ')
      const pct=actual*100/x.amount
      const state=goal?(left>0?'还需储蓄':left<0?'超出目标':'已达标'):left<0?'已超支':'剩余'
      const kind=x.period==='daily'?'日常 · '+cycles[x.cycle||'month']:budgetKinds[x.period]
      const allPeriods=()=>modal(x.name+' · 各期支出',
        table(['周期','已用 · '+x.currency,'剩余',''],periods.map(p=>{
          const details=budgetResult(db,x,p.start,cache)
          return [p.start+' 至 '+p.end,fmt(details.actual,x.currency),fmt(x.amount-details.actual,x.currency),
            b('明细',()=>budgetEntries(x,details),'link')]
        })))
      return '<article class="panel budgetCard '+(left<0&&!goal?'over ':'')+e(x.period)+'">'+
        '<header><h3>'+e(x.name)+'</h3><span>'+kind+'</span></header>'+
        '<small>'+start+' 至 '+end+' · '+scoped+'</small>'+
        '<div class="budgetRemain">'+state+'<strong>'+x.currency+' '+fmt(Math.abs(left),x.currency)+'</strong></div>'+
        '<progress aria-label="已用比例" max="'+x.amount+'" value="'+Math.max(0,actual)+'"></progress>'+
        '<div class="budgetUsed"><span>'+(goal?'结余 ':'已用 ')+fmt(actual,x.currency)+' / '+fmt(x.amount,x.currency)+'</span><span>'+pct.toFixed(1)+'%</span></div>'+
        '<footer>'+b(goal?'收支明细':'支出明细',()=>budgetEntries(x,result),'link')+
        (periods.length>1?b('各期支出',allPeriods,'link'):'')+
        b('编辑',()=>budgetEditor(x),'link')+
        (forecasts ? (budgetPeriods(x,from>today?from:today,to).length?b('试算',()=>trial(x,cache),'secondary'):''):
          u.inFunds?'':remove('budgets',x))+'</footer></article>'
    }).join('')
    return '<section class="budgetDeck"><div class="spread"><h2>'+(forecasts?'预算与试算':'预算与储蓄')+'</h2>'+
      '<div class="row">'+(u.inFunds?b('全部预算',()=>u.go('budget'),'link'):'')+
      b('新增预算',()=>budgetEditor(),'secondary')+'</div></div>'+
      livingSettings()+(forecasts?note('预算不自动扣减余额。选择一项预算，试算额外支出对可用现金的影响。'):'')+
      (cards?'<div class="budgetGrid">'+cards+'</div>':note('这段时间还没有预算。可按周、月、学期或自定区间管理日常开销，也可以单独设置专项预算。'))+
      '</section>'
  }
  function budget() {
    const budgets=db.budgets.filter(x=>(!member || member===x.owner) &&
      (!forecasts || x.period!=='goal') && (!u.desktop || budgetPeriods(x,from,to).length))
    if (u.desktop) return budgetDeck(budgets)

    return (
      section(
        '预算与储蓄',
        (u.desktop ? note(budgets.length
          ? '显示与所选日期有交集的预算。每项按自身完整周期统计，储蓄目标按收支结余计算。'
          : '所选期间还没有自建预算或储蓄目标。可设置月度、年度预算，或按起止日跟踪储蓄。')
          : note('各预算可独立覆盖相同消费。目标仅统计期间结余。')),
        b('新增预算', () => editBudget(), 'primary'),
      ) +
      budgets
        .map((x) => {
          const { actual, goal, start, end } = budgetResult(db, x, budgetPeriods(x,today,today)[0]?.start || x.start),
            left = x.amount - actual
          const label = goal ? (left > 0 ? '还需储蓄' : left === 0 ? '已达标' : '超出目标') : left < 0 ? '已超支' : '剩余'
          return section(
            e(x.name),
            note(
              `${e(start)} 至 ${e(end)} · ${e(person(x.owner))} · ${e(acc(x.category)?.name || '全部分类')} ${e(x.project || '')}`,
            ) +
              stats([
                [goal ? '储蓄目标' : '预算', fmt(x.amount, x.currency)],
                [goal ? '实际结余' : '实际支出', fmt(actual, x.currency)],
                [label, goal && left === 0 ? '100%' : fmt(Math.abs(left), x.currency)],
              ]) +
              `<div class="row"><progress style="flex:1;width:100%;accent-color:${!goal && left < 0 ? '#b23623' : '#245edb'}" max="${x.amount}" value="${Math.max(0, actual)}"></progress><strong>${((100 * actual) / x.amount).toFixed(1)}%</strong></div>`,
            ['daily','special'].includes(x.period)?'':row(
              b('编辑', () => editBudget(x)),
              remove('budgets', x),
            ),
          )
        })
        .join('') +
      (u.desktop ? '' : section(
        '现金规划',
        b('按日期查看未来余额', () => u.analysis('tx', 'plan')),
      ))
    )
  }
  return { assets, insurance, budget, household, retirement }[u.page]()
}

import {settlementForecast} from './tracking.js'

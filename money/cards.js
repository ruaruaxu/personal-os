import { cents, nativeBalance, decimal, isCash } from './ledger.js'

// MOZE records each deferred card posting as a noncash move with a source reference.
// Only pair whole accounts when every deferred line resolves to the same card.
export function cardPairs(db) {
  const pending = new Map(), cards = new Map(), sources = new Map()
  for (const a of db.accounts) {
    if (a.type!=='liability') continue
    if (a.kind==='信用卡') cards.set(a.id,a)
    if (a.kind==='待入账') pending.set(a.id,{account:a, remaining:new Set(), cards:new Set()})
  }
  const result = new Map()
  if (!pending.size) return result
  const postings = []
  for (const t of db.tx) {
    if (t.settlement) { postings.push(t); continue }
    for (const line of t.lines) pending.get(line.account)?.remaining.add(line)
    // Transfers store the incoming side under peer/counterpart.
    for (const [key,original] of [[t.source,t.original],[t.peer,t.counterpart]]) {
      const ref = key || original?.id
      if (ref) sources.set(ref,sources.has(ref) || (original?.id && original.id!==ref) ? null : {t,original})
    }
  }
  for (const group of db.settings) if (group.id==='card-posting') postings.push(...group.items)
  const seen = new Set()
  for (const event of postings) {
    const held = event.lines.filter(l=>pending.has(l.account))
    if (!held.length) continue
    const source = sources.get(event.settlement)
    const cardLine = event.lines.find(l=>cards.has(l.account))
    const card = cardLine && cards.get(cardLine.account)
    const entry = pending.get(held[0].account)
    const matches = source?.t.lines.filter(l=>l.account===entry.account.id)
    if (event.flow!=='noncash' || event.lines.length!==2 || !card ||
        card.currency!==entry.account.currency || Boolean(card.archived)!==Boolean(entry.account.archived) ||
        card.owner!==entry.account.owner || Object.keys({...card.shares,...entry.account.shares}).some(id=>card.shares?.[id]!==entry.account.shares?.[id]) || seen.has(event.settlement) ||
        matches?.length!==1 || !entry.remaining.has(matches[0]) ||
        (source.original?.charge && event.date!==source.original.charge) ||
        cents(cardLine.amount)!==cents(matches[0].amount) || cents(held[0].amount)!==-cents(cardLine.amount)) {
      for (const line of held) pending.get(line.account).ambiguous=true
      continue
    }
    seen.add(event.settlement)
    entry.remaining.delete(matches[0])
    entry.cards.add(card.id)
  }
  const claimed = new Map()
  for (const [id,entry] of pending) {
    if (entry.ambiguous || entry.remaining.size || entry.cards.size!==1) continue
    const [card] = entry.cards
    if (claimed.has(card)) result.delete(claimed.get(card))
    else { claimed.set(card,id); result.set(id,card) }
  }
  return result
}

export function isPending(t, day) {
  return !!t.cardPosting && (!t.cardPosting.date || t.cardPosting.date>day)
}

// New card purchases hit total debt immediately. Statements use only the posted part.
export function postedBalance(db, a, day) {
  const balance=nativeBalance(db,a.id,day)
  if (a.kind!=='信用卡') return balance
  let net=cents(balance)
  for (const t of db.tx) if (t.date<=day && t.cardPosting?.account===a.id && isPending(t,day)) {
    net += cents(t.lines.find(l=>l.account===a.id).amount)
  }
  return net/100
}

// A stored due date takes precedence, even when it needs review. No balance or delinquency is inferred.
export function cardReminders(db, today, member) {
  const start = new Date(today)
  const end = new Date(start.getTime() + 7 * 86400000).toISOString().slice(0, 10)
  function monthly(day, offset) {
    const date = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + offset + 1, 0))
    date.setUTCDate(Math.min(day, date.getUTCDate()))
    return date.toISOString().slice(0, 10)
  }
  const reminders = []
  for (const a of db.accounts) {
    if (a.archived || a.type !== 'liability' || a.kind !== '信用卡') continue
    if (member && (a.owner ? a.owner !== member : !(a.shares?.[member] > 0))) continue
    const bill=cardBill(db,a,today)
    if(bill && !bill.left)continue
    let date = bill ? bill.due : a.nextDue
    const estimated = !date || !!bill?.automatic
    if (!date) {
      const day = Number(a.repayDay)
      if (Number(a.billingMonths ?? 1) !== 1 || !Number.isInteger(day) || day < 1 || day > 31) continue
      date = monthly(day, 0)
      if (date < today) date = monthly(day, 1)
    } else if (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) continue
    if (date <= end) reminders.push({ id: a.id, name: a.name, date, estimated, review: date < today })
  }
  return reminders.sort((a, b) => a.date.localeCompare(b.date))
}

export const localClock = () => new Date().toTimeString().slice(0,8)
export const clockOf = t => /^\d\d:\d\d(:\d\d)?$/.test(t.time) ? t.time.length===5?t.time+':00':t.time : ''

export function posting(t,a) {
  const line=t.lines.filter(l=>l.account===a.id)
  if (!line.length) return
  const card=t.cardPosting?.account===a.id
  const date=card?t.cardPosting.date:t.date
  if (!date) return
  return {id:t.id,date,time:date===t.date?clockOf(t):'',amount:line.reduce((s,l)=>s+cents(l.amount),0),memo:t.memo}
}
export function beforeCheck(row,r) {
  if (row.date!==r.date) return row.date<r.date
  if (!r.time) return true
  if (row.time && row.time!==r.time) return row.time<r.time
  return !r.present || r.present.includes(row.id) || row.id===r.adjustId
}
export function checkedCents(db,a,r) {
  let n=0
  for (const t of db.tx) {
    const row=posting(t,a)
    if (row && beforeCheck(row,r)) n+=row.amount
  }
  return a.type==='liability'?-n:n
}

// Rebuild in chronological order so an earlier correction feeds the next checkpoint.
export function syncChecks(db) {
  const locks=db.reconciliations.filter(r=>r.adjustId).sort((a,b)=>a.date.localeCompare(b.date))
  for (const r of locks) {
    const a=db.accounts.find(x=>x.id===r.account)
    const index=db.tx.findIndex(t=>t.id===r.adjustId)
    const old=db.tx[index]
    if (old && old.balanceCheck!==r.id) throw Error('余额调整记录关联错误')
    const delta=(cents(r.balance)-checkedCents(db,a,r))*(a.type==='liability'?-1:1)
    const n=delta+(old?cents(old.lines[0].amount):0)
    if (!n) {
      if (old) db.tx.splice(index,1)
      continue
    }
    const tx={id:r.adjustId,date:r.date,time:r.time,flow:'adjustment',balanceCheck:r.id,
      memo:a.name+' · 余额调整',note:r.memo,lines:[{account:r.account,amount:decimal(n)},{account:r.equity,amount:decimal(-n)}]}
    if (old) db.tx[index]=tx
    else db.tx.push(tx)
  }
}

export function cardPayments(db,a,after,until) {
  const funds=new Set(db.accounts.filter(x=>isCash(x) && !x.clearingFor).map(x=>x.id))
  const reversed=new Set(db.tx.filter(t=>t.date<=until && t.reverses).map(t=>t.reverses))
  return db.tx.flatMap(t=>{
    const date=t.cardPosting?.account===a.id?t.cardPosting.date:t.date
    if(!date || date<=after || date>until || t.date>until || t.reverses || reversed.has(t.id) || t.cardPartOf || t.settlement ||
      t.balanceCheck || !t.lines.some(l=>funds.has(l.account) && cents(l.amount)<0)) return []
    const n=t.lines.reduce((v,l)=>l.account===a.id?v+cents(l.amount):v,0)
    return n>0?[{t,n}]:[]
  })
}
const monthIndex=d=>Number(d.slice(0,4))*12+Number(d.slice(5,7))-1
const monthDay=(m,n)=>new Date(Date.UTC(Math.floor(m/12),m%12,Math.min(n,new Date(Date.UTC(Math.floor(m/12),m%12+1,0)).getUTCDate()))).toISOString().slice(0,10)
export const afterClose=d=>new Date(Date.parse(d)+86400000).toISOString().slice(0,10)
function dueOn(a,date) {
  if(!a.repayDay)return ''
  const m=monthIndex(date)
  return monthDay(m+(monthDay(m,a.repayDay)<=date?1:0),a.repayDay)
}

// Reconciliations lock the posted ledger. Older imports store an explicit
// allocation in the checkpoint memo. Accept only amounts that balance in cents.
function reconciledSplit(db,a,to,bill,posted) {
  const check=(db.reconciliations||[]).filter(r=>r.account===a.id && r.date>=bill.date && r.date<=to)
    .sort((x,y)=>x.date.localeCompare(y.date)||(x.time||'').localeCompare(y.time||'')).at(-1)
  if(!check)return
  const memo=check.memo||''
  const recorded=cents(check.balance)
  const value=label=>{
    const match=memo.match(new RegExp(label+'\\s*'+(a.currency==='USD'?'\\$':'[¥￥]')+'([0-9][0-9,]{0,14}\\.\\d{2})(?!\\d)'))
    const digits=match?.[1].replaceAll(',','')
    return digits && digits.length<=15?cents(digits):null
  }
  const split={date:check.date,posted,pending:0,principal:0,offset:0}
  const held=value('已记待处理'),balance=value('已入账欠款')
  const advance=value('卡账暂含'),credit=value('溢存')
  const offset=value('待入账')
  if(held!=null && balance!=null && balance+held===recorded){
    split.pending=held
    split.review='待处理授权尚未关联入账日'
  }else if(advance!=null && credit!=null && advance-credit===recorded){
    const moved=db.tx.filter(t=>t.revision && t.cardPartOf && t.date<=to && !beforeCheck(t,check))
      .reduce((s,t)=>s+t.lines.filter(l=>l.account===a.id).reduce((v,l)=>v+cents(l.amount),0),0)
    split.principal=Math.max(0,advance-moved)
    if(split.principal)split.review='卡账含提前记入的分期，实际转入日待核实'
  }else if(offset!=null && recorded===-offset && memo.includes('抵销后归零')){
    const pair=[...cardPairs(db)].find(([,id])=>id===a.id)
    const legacy=pair?cents(nativeBalance(db,pair[0],to)):0
    const pending=cents(nativeBalance(db,a.id,to))-posted+legacy
    split.offset=Math.min(offset,Math.max(0,pending))
    split.directOffset=Math.max(0,split.offset-Math.max(0,legacy))
  }
  split.posted=posted-split.pending-split.principal+split.offset
  return split
}

// Undated authorizations enter the next projection once, never a closed statement.
function pendingForecast(db,a,to,close,split){
  let pending=0
  for(const t of db.tx){
    if(t.date>to || t.cardPosting?.account!==a.id || !isPending(t,to))continue
    if(t.cardPosting.date && (!close || t.cardPosting.date>close))continue
    for(const l of t.lines)if(l.account===a.id)pending-=cents(l.amount)
  }
  return pending-Math.min(Math.max(0,pending),split?.directOffset||0)
}

const scheduledLoanItems=db=>db.settings.filter(s=>s.id.startsWith('scheduled-')).flatMap(s=>s.items)

export function buildLoanPlan(db,card,loan,v,today){
  const apr=Number(v.apr),dueDay=Number(v.dueDay),first=Number(v.first),payment=cents(v.payment)
  if(!v.next||v.next<=today||!v.apr||!(apr>=0)||!Number.isInteger(first)||first<1||
    !Number.isInteger(dueDay)||dueDay<1||dueDay>31||!(payment>0))throw Error('请核对首期、日期、利率和月供')
  const items=scheduledLoanItems(db).filter(x=>x.event===loan.event&&x.accountId===card.id&&x.currency===card.currency&&
    x.date>today&&['偿还','利息'].includes(x.type)&&!db.tx.some(t=>t.source===x.id))
  const parts=items.filter(x=>x.type==='偿还').sort((x,y)=>x.date.localeCompare(y.date))
  if(!parts.length||items.length!==2*parts.length)throw Error('未找到完整的未来本金和利息计划')
  let balance=loan.draw-loan.paid
  const rows=parts.map((part,i)=>{
    const fees=items.filter(x=>x.type==='利息'&&x.group===part.group&&x.date===part.date)
    const m=monthIndex(v.next)+i,date=monthDay(m,+v.next.slice(-2)),due=monthDay(m+1,dueDay)
    if(fees.length!==1||monthIndex(part.date)!==m||card.cardInfo?.bills?.some(b=>monthIndex(b.date)===m))
      throw Error('请核对原计划月份和已出账记录')
    const interest=Math.round(balance*Math.round(apr*1000)/1200000)
    const principal=i===parts.length-1?balance:payment-interest
    if(principal<=0||principal>balance)throw Error('月供与剩余本金不符')
    balance-=principal
    return {date,due,period:first+i,principal,interest,total:principal+interest,principalId:part.id,interestId:fees[0].id}
  })
  return {event:loan.event,account:loan.account,apr,payment,rows}
}

export function applyLoanPlan(db,id,plan){
  const card=db.accounts.find(a=>a.id===id)
  const items=scheduledLoanItems(db)
  for(const r of plan.rows)for(const key of ['principal','interest']){
    const x=items.find(x=>x.id===r[key+'Id']&&x.event===plan.event&&x.accountId===id)
    if(!x||db.tx.some(t=>t.source===x.id))throw Error('计划已变化，请重新核对')
    x.amount=-r[key]/100
    x.date=r.date
    x.loanDue=r.due
  }
  const past=(card.loanPlan?.rows||[]).filter(r=>r.date<plan.rows[0].date)
  card.loanPlan={...plan,rows:[...past,...plan.rows]}
}

export function loanCycles(card){
  return (card.loanPlan?.rows||[]).map(r=>{
    const bill=card.cardInfo?.bills?.find(b=>monthIndex(b.date)===monthIndex(r.date))
    return bill?{...r,date:bill.date,due:bill.due,total:bill.total,variance:bill.total-r.total,
      principal:bill.principal??r.principal,interest:bill.interest??r.interest,confirmedSplit:bill.principal!=null}:{...r,loanEstimate:true}
  })
}

// Statement cycles are views of posted journal entries. Bank amounts take precedence
// for payment and reconciliation only. Never post a second expense or balance adjustment.
export function statementHistory(db,a,to,forecastFrom) {
  const info=a.cardInfo||{}
  const estimates=loanCycles(a).filter(r=>r.loanEstimate).map(({date,due,total})=>({date,due,total,minimum:total,loanEstimate:true}))
  const saved=[...(info.bills||[]),...estimates].filter(x=>x.date<=to).sort((x,y)=>x.date.localeCompare(y.date))
  const step=Number(a.billingMonths||1)
  const auto=!a.loanPlan && a.kind==='信用卡' && a.name!=='分期贷' && a.statementDay>=1 && a.statementDay<=31 &&
    Number.isInteger(step) && step>0 && (step===1 || saved.length)
  if(!auto && !saved.length)return []
  const entries=[]
  for(const t of db.tx) {
    const row=posting(t,a)
    if(row && t.date<=to && row.date<=to)entries.push({...row,t})
  }
  entries.sort((x,y)=>x.date.localeCompare(y.date))
  const months=new Map(saved.map(x=>[monthIndex(x.date),x]))
  const dates=saved.slice()
  if(auto) {
    const start=Math.min(monthIndex(entries[0]?.date||to),monthIndex(saved[0]?.date||to),monthIndex(forecastFrom||to))
    const anchor=step===1?monthIndex(to):monthIndex(saved.at(-1).date)
    for(let m=monthIndex(to);m>=start-step;m--) {
      if((m-anchor)%step || months.has(m))continue
      const date=monthDay(m,a.statementDay)
      if(date<=to && (m>=start || !dates.length))
        dates.push({date,due:dueOn(a,date),minimum:null,automatic:true})
    }
  }
  dates.sort((x,y)=>x.date.localeCompare(y.date))
  const links=new Map((info.paymentLinks||[]).map(p=>[p.tx,p.date]))
  const payments=cardPayments(db,a,'',to)
  const expenses=new Set(db.accounts.filter(x=>x.type==='expense').map(x=>x.id))
  for(const {t,amount} of entries) if(amount>0 && !t.reverses && !t.balanceCheck &&
    t.lines.some(l=>expenses.has(l.account) && cents(l.amount)<0) && !payments.some(p=>p.t===t))
    payments.push({t,n:amount,refund:true})
  const byDate=new Map(dates.map(x=>[x.date,[]]))
  let i=0
  for(const p of payments)p.posted=posting(p.t,a).date
  for(const p of payments.sort((x,y)=>x.posted.localeCompare(y.posted))) {
    while(i<dates.length && dates[i].date<p.posted)i++
    const override=links.get(p.t.id)
    const date=override??(p.refund?'':dates[i-1]?.date)
    p.assigned=date && date<p.posted && byDate.has(date)?date:''
    if(p.assigned)byDate.get(date).push(p)
  }
  let pos=0,net=0
  const history=[]
  const reserve=forecastFrom?pendingForecast(db,a,forecastFrom,null,cardBill(db,a,forecastFrom)?.split):0
  for(const item of dates) {
    const date=item.date
    const prior=history.at(-1)?.date || (auto?monthDay(monthIndex(date)-step,a.statementDay):'')
    while(pos<entries.length && entries[pos].date<=prior)net-=entries[pos++].amount
    const opening=net
    const first=pos
    while(pos<entries.length && entries[pos].date<=date)net-=entries[pos++].amount
    const rows=entries.slice(first,pos)
    const allocation=item.automatic && reconciledSplit(db,a,date,{date:prior},net)
    const computed=Math.max(0,net+(allocation?.offset||0)+(forecastFrom && date>forecastFrom?reserve:0))
    const total=item.automatic?computed:item.total
    const applied=byDate.get(date)
    const paid=Math.min(total,applied.reduce((n,x)=>n+(x.refund?0:x.n),0))
    const linked=applied.reduce((n,x)=>n+(x.refund?x.n:0),0)
    const before=applied.reduce((n,x)=>n+(x.refund && x.posted<=item.creditDate?x.n:0),0)
    const extra=item.creditDate<=to?Math.max(0,item.bankCredits-before):0
    const credits=Math.min(total-paid,linked+extra)
    const checked=item.checked
    const verified=!!checked && item.opening===opening && checked.length===rows.length &&
      rows.every((r,j)=>checked[j].id===r.id && checked[j].amount===r.amount && checked[j].date===r.date)
    history.push({...item,from:prior?afterClose(prior):'',rows,opening,computed,total,paid,credits,linked,left:total-paid-credits,applied,verified})
  }
  if(history.length){
    const current=history.at(-1)
    current.payments=payments
    // Only the portion applied to the closed statement is excluded from next cycle activity.
    let next=Math.min(0,net)+current.paid+Math.min(current.credits,current.linked)
    for(;pos<entries.length;pos++)next-=entries[pos].amount
    const split=reconciledSplit(db,a,to,current,entries.reduce((s,row)=>s-row.amount,0))
    if(split){
      current.split=split
      next=split.posted-current.left
    }
    current.cycleBalance=-next || 0
    current.unbilled=Math.max(0,next)
    // Keep future transfers out of posted balances. Only project the upcoming cycle.
    if (a.statementDay && step>0) {
      const close=monthDay(monthIndex(current.date)+step,a.statementDay)
      if(close>to){
        const pending=(split?.pending||0)+pendingForecast(db,a,to,close,split)
        let principal=0
        for(const t of db.tx){
          if(!t.cardPartOf)continue
          const part=posting(t,a)
          if(part && part.date>to && part.date<=close)principal-=part.amount
        }
        current.nextCycle={close,principal,due:split?.principal?null:Math.max(0,next+principal+pending)}
      }
    }
  }
  return history.reverse()
}
export function cardBill(db,a,to) {
  return statementHistory(db,a,to)[0]
}
export function cardUsage(db,a,to,pairs) {
  const pool=a.cardInfo?.pool
  const cards=pool?db.accounts.filter(x=>!x.archived && x.kind==='信用卡' && x.currency===a.currency &&
    x.cardInfo?.pool===pool && x.owner===a.owner):[a]
  const limit=cards.find(x=>x.cardInfo?.limit!=null)?.cardInfo.limit
  let used=0
  for(const card of cards){
    let balance=cents(nativeBalance(db,card.id,to))
    for(const [id,owner] of pairs)if(owner===card.id)balance+=cents(nativeBalance(db,id,to))
    for(const x of db.accounts)if(x.principalFor===card.id && !x.archived)balance+=cents(nativeBalance(db,x.id,to))
    used+=Math.max(0,balance)
  }
  return {limit,used}
}

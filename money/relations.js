import {cents} from './ledger.js'
import {trackingRows} from './tracking.js'
import {cardPairs} from './cards.js'

export const businesses=['信用卡','贷款','分期','应收款','应付款']
const loanKinds=new Set(['贷款','借款','房贷','车贷','长期负债'])
export function principalLine(t,accounts) {
  if(t.flow!=='financing' || t.reverses) return
  return t.lines.find(l=>loanKinds.has(accounts.get(l.account)?.kind) && accounts.get(l.account).type==='liability')
}

// Resolve only explicit links. The journal remains the sole source for posted amounts.
export function transactionIndex(db,loanLabel) {
  const accounts=new Map(db.accounts.map(a=>[a.id,a]))
  const byId=new Map(db.tx.map(t=>[t.id,t]))
  const cards=cardPairs(db)
  const related=new Map(), groups=new Map(), sources=new Map(), plans=new Map()
  const labels=new Map(), kinds=new Map()
  const batch=(key,t)=>{
    if(!groups.has(key)) groups.set(key,new Set())
    groups.get(key).add(t.id)
  }
  const link=(a,b)=>{
    if(a===b || !byId.has(a) || !byId.has(b)) return
    for(const [x,y] of [[a,b],[b,a]]) {
      if(!related.has(x)) related.set(x,new Set())
      related.get(x).add(y)
    }
  }
  const groupOf=t=>t.cardPartOf || (typeof t.source==='string' && t.source.startsWith('money:payment:')?t.source.slice('money:payment:'.length):t.id)
  for(const p of db.templates) if(p.installmentOf) {
    if(!plans.has(p.installmentOf)) plans.set(p.installmentOf,[])
    plans.get(p.installmentOf).push(p)
  }
  for(const t of db.tx) {
    for(const key of [t.source,t.peer]) if(key) sources.set(key,sources.has(key)?null:t.id)
    const imported=loanLabel?.(t.original)
    const types=new Set()
    kinds.set(t.id,types)
    const principal=principalLine(t,accounts)
    let label=imported || ''
    for(const line of t.lines) {
      const a=accounts.get(line.account)
      if(!a) continue
      if(a.kind==='信用卡'||cards.has(a.id)||a.principalFor) types.add('信用卡')
      if(a.kind==='分期未还本金') types.add('分期')
      if(loanKinds.has(a.kind) && a.type==='liability') types.add('贷款')
      if(a.kind==='应收款'||(a.kind==='应付款'&&!imported)) types.add(a.kind)
    }
    if(imported) {
      types.add('贷款')
      batch('loan:'+t.original.event,t)
    } else if(principal) label=cents(principal.amount)<0?'借入本金':
      t.lines.some(l=>accounts.get(l.account)?.type==='expense')?'还本付息':'偿还本金'
    const root=groupOf(t)
    if(t.cardPlan || root!==t.id || plans.has(t.id) || typeof t.source==='string' && t.source.startsWith('money:installment:')) {
      types.add('分期')
      batch('parts:'+root,t)
      if(byId.has(root)) batch('parts:'+root,byId.get(root))
    }
    if(t.original?.event && t.original.type==='支出' && t.original.related)
      batch('purchase:'+t.original.event,t)
    if(t.settlement) label='信用卡入账 · 不重复计支'
    else if(t.receivableCleanup) label='应收款调整'
    else if(t.loanOf) label=label||'偿还本金'
    else if(!label && types.has('信用卡') && t.flow==='transfer' &&
      t.lines.some(l=>accounts.get(l.account)?.kind==='信用卡' && cents(l.amount)>0)) label='信用卡还款'
    if(label) labels.set(t.id,label)
    link(t.id,t.paidFor)
    link(t.id,t.loanOf)
    link(t.id,t.reverses)
    for(const id of t.receivableCleanup?.transactions||[]) link(t.id,id)
  }
  for(const t of db.tx) if(t.settlement) link(t.id,sources.get(t.settlement))
  for(const r of db.settings) if(r.id.startsWith('tracking:')) {
    for(const p of r.payments) link(r.origin,p.tx)
    if(!labels.has(r.origin)) labels.set(r.origin,accounts.get(r.account)?.kind==='应收款'?'应收原交易':'应付原交易')
  }
  for(const a of db.accounts) if(['应收款','应付款'].includes(a.kind) && !a.clearingFor) {
    const rows=trackingRows(db,a,t=>!loanLabel?.(t.original),'9999-12-31')
    for(const r of rows.roots) for(const p of r.history) link(r.t.id,p.t.id)
  }
  for(const [key,set] of groups) if(key.startsWith('purchase:')) {
    const parents=new Set([...set].map(id=>byId.get(id).cardPartOf).filter(Boolean))
    if(parents.size===1) for(const id of set) batch('parts:'+parents.values().next().value,byId.get(id))
  }
  const memberships=new Map()
  for(const [key,set] of groups) {
    if(key.startsWith('purchase:') && ![...set].some(id=>byId.get(id).cardPartOf)) continue
    for(const id of set) {
      if(key.startsWith('purchase:') || key.startsWith('parts:')) kinds.get(id).add('分期')
      if(!memberships.has(id)) memberships.set(id,[])
      memberships.get(id).push(set)
    }
  }
  return {labels,kinds,plans,groupOf,links(t){
    const ids=new Set(related.get(t.id))
    const root=groupOf(t)
    for(const id of new Set([t.id,root])) for(const set of memberships.get(id)||[]) for(const key of set) {
      ids.add(key)
      if(byId.get(key).cardPartOf) ids.add(byId.get(key).cardPartOf)
    }
    ids.delete(t.id)
    return [...ids].map(id=>byId.get(id)).filter(Boolean).sort((a,b)=>a.date.localeCompare(b.date))
  }}
}

export function checkLoanLinks(db) {
  const accounts=new Map(db.accounts.map(a=>[a.id,a]))
  const byId=new Map(db.tx.map(t=>[t.id,t]))
  const reversed=new Set(db.tx.map(t=>t.reverses).filter(Boolean))
  const paid=new Map()
  for(const t of db.tx) if(t.loanOf) {
    const original=byId.get(t.loanOf)
    const draw=original && principalLine(original,accounts)
    const line=principalLine(t,accounts)
    if(!draw || !line || draw.account!==line.account || original.date>t.date ||
       reversed.has(original.id) || cents(draw.amount)>=0 || cents(line.amount)<=0)
      throw Error('请核对关联借款、贷款账户与还款日期。')
    if(reversed.has(t.id)) continue
    const n=(paid.get(original.id)||0)+cents(line.amount)
    if(n> -cents(draw.amount)) throw Error('已关联还款的本金合计超过原借款。')
    paid.set(original.id,n)
  }
}

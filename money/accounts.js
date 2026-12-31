import {wallet,title as passTitle} from './wallet.js'
import { reviseParts, installmentSchedule, reviewShopping, recognizeRemaining, cancelShoppingReminders } from './books.js'
import { buildLoanPlan, applyLoanPlan, loanCycles, cardUsage, cardBill, cardPayments, statementHistory, afterClose, clockOf, localClock, posting, beforeCheck, checkedCents, cardPairs, postedBalance, isPending, cardReminders } from './cards.js'
import { bankLogos, banks } from './showcase.js'
import { faces } from './card-art.js'
import { reports } from './reports.js'
import { isBroker, isCash, categoryPath, report, balanceReport, nativeBalance, cents, decimal, shareCents, convert, currencyConverter } from './ledger.js'
import {convertiblePlans} from './wealth.js'
import { newObligation, partyList, listGroup, listAmount } from './tracking.js'
const types = { asset: '资产', liability: '负债', equity: '权益', income: '收入', expense: '费用' }
const kinds = {
  asset: ['银行', '现金', '电子钱包', '证券', '养老金', '应收款', '固定资产', '自定义'],
  liability: ['信用卡', '贷款', '应付款', '自定义'],
  equity: ['期初', '重估', '累计结余', '自定义'],
  income: ['工资', '奖学金', '利息', '股息', '投资收益', '其他', '自定义'],
  expense: ['餐饮', '住房', '交通', '运动', '购物', '保险', '利息支出', '手续费', '折旧', '其他', '自定义'],
}
let comparing = false
const assetGroups = ['流动资金', '投资', '固定资产', '应收款', '其他资产']
const debtGroups = ['信用卡', '贷款', '其他负债']
function groupIndex(a) {
  if (a.type === 'liability') {
    if (['信用卡', '待入账', '分期未还本金'].includes(a.kind)) return 0
    if (['贷款', '借款', '房贷', '车贷', '长期负债'].includes(a.kind)) return 1
    return 2
  }
  if (['证券', '证券现金', '持仓', '证券持仓', '投资资产', '基金', '基金账户', '定期存款', '养老金'].includes(a.kind)) return 1
  if (['固定资产', '累计折旧', '实物资产'].includes(a.kind)) return 2
  if (a.kind === '应收款') return 3
  return isCash(a) ? 0 : 4
}

const baseGroups = { asset: assetGroups, liability: debtGroups }
const defaults = Object.entries(baseGroups).flatMap(([type, rows]) =>
  rows.map((name, i) => ({ type, key: type + i, name })),
)
const loanCard=a=>a.type==='liability' && a.kind==='信用卡' && a.name==='分期贷'
export function accountLayout(db,desktop=false) {
  const saved = db.settings.find(x=>x.id==='account-layout')
  const groups = saved?.groups || defaults
  const entries = saved?.entries || []
  // The completed import uses generic cash types. Apply the same stable identities as the portfolio.
  const imported = db.settings.some(x=>x.id==='moze' && x.full===true)
  const implied = imported ? db.accounts.filter(a=>
    a.type==='asset' && a.kind==='资金账户' &&
    (isBroker(db,a) || (a.id==='a24' && a.currency==='CNY')) &&
    !entries.some(x=>x.id===a.id && x.type===a.type)
  ).map(a=>({id:a.id,type:a.type,key:'asset1',cash:false})) : []
  if (desktop && groups.some(g=>g.key==='liability1')) {
    for (const a of db.accounts.filter(loanCard)) {
      if (!entries.some(x=>x.id===a.id && x.type===a.type)) implied.push({id:a.id,type:a.type,key:'liability1'})
    }
  }
  return {
    id:'account-layout',
    groups: groups.some(g=>g.name==='投资') ? groups : groups.map(g=>
      g.key==='asset1' && g.name==='投资理财' ? {...g,name:'投资'} : g),
    entries: [...entries,...implied],
  }
}
function assignment(a, layout) {
  return layout.entries.find((x) => x.id === a.id && x.type === a.type)
}
function groupKey(a, layout) {
  if(a.pass)return 'wallet'
  return assignment(a, layout)?.key ?? a.type + groupIndex(a)
}
export function fixedAssetIds(db) {
  const layout = accountLayout(db,true)
  return new Set(db.accounts.filter(a=>a.type==='asset' && (groupIndex(a)===2 || groupKey(a,layout)==='asset2')).map(a=>a.id))
}
export function availableForPlan(a, layout) {
  return a.type === 'asset' && !a.pass && !a.archived && !a.clearingFor && (assignment(a, layout)?.cash ?? groupIndex(a) === 0)
}
export function balanceGroups(accounts, r, layout = { groups: defaults, entries: [] }) {
  const left = [],
    right = []
  for (const { type, name, key } of layout.groups) {
    const items = accounts.filter(
      (a) => a.type === type && groupKey(a, layout) === key && r.balances[a.id] !== 0,
    )
    const amount = items.reduce((sum, a) => sum + cents(r.balances[a.id]), 0)
    if (!amount) continue
    const side = amount > 0 === (type === 'asset') ? right : left
    side.push({
      key,
      name: amount > 0 ? name : name + (type === 'asset' ? '负余额' : '溢付'),
      color: 'var(--muted)',
      value: Math.abs(amount),
      items,
    })
  }
  const net = cents(r.net)
  if (net > 0) left.push({ name: '净资产', color: 'var(--surplus)', value: net })
  if (net < 0) right.push({ name: '净资产缺口', color: 'var(--short)', value: -net })
  return [left, right]
}
const accountTitle = (a) =>
  ['应收款', '应付款'].includes(a.kind)
    ? a.name + ' · ' + a.currency + (a.id === 'due' ? '（默认）' : '')
    : a.name
const displayGroupName = (a,g,desktop) =>
  desktop && a.kind==='应付款' && g?.key==='liability2' ? '应付款' : g?.name
const balanceLabel = u => (u.projected ? '预计' : '') + (u.desktop && !u.currentBalance ? '期末余额' : '余额')
const estimateClass = expected=>expected?' estimatedAmount':''
const share = (n, total) => {
  if (!total) return '—'
  const v = n * 100 / total
  return v > 0 && v < .01 ? '<0.01%' : v.toLocaleString('zh-CN',{maximumFractionDigits:2})+'%'
}
// Split a posted payable for the overview only. IDs used here never reach the ledger.
function accountViews(u, report, active, pairs) {
  const { db, from, to, currency, member } = u
  const layout = accountLayout(db,u.desktop)
  layout.groups=layout.groups.slice()
  layout.groups.splice(layout.groups.findIndex(g=>g.key==='asset0'),0,{type:'asset',key:'wallet',name:passTitle})
  const loans = new Map(), principal = new Map(), actual = new Map(), shares = new Map()
  const view = { accounts: db.accounts, layout, loans, actual, shares, principal, report }
  if (!u.desktop) return view
  const payables = db.accounts.filter(a=>a.type==='liability' && a.kind==='应付款' && !a.clearingFor)
  const payable = new Set(payables.map(a=>a.id))
  const draws = new Map()
  const matched = db.tx.filter(t=>u.loanLabel?.(t.original))
  for (const t of matched) {
    if (t.original.type!=='应付增加') continue
    for (const {account} of t.lines) {
      if (!payable.has(account)) continue
      if (!draws.has(account)) draws.set(account,new Set())
      draws.get(account).add(t.original.event)
    }
  }
  const byAccount = new Map()
  const interest = []
  for (const t of matched) {
    const x = t.original
    if (x.type==='利息') { if (t.date<=to) interest.push(t); continue }
    for (const line of t.lines) {
      if (!draws.get(line.account)?.has(x.event)) continue
      // Tracking uses today's records even while the chart is showing an older period.
      if (!principal.has(line.account)) principal.set(line.account,new Set())
      principal.get(line.account).add(t)
      if (t.date>to) continue
      if (!byAccount.has(line.account)) byAccount.set(line.account, new Map())
      const events = byAccount.get(line.account)
      if (!events.has(x.event)) events.set(x.event,{draw:0, paid:0, start:0, rows:[], groups:new Set()})
      const loan = events.get(x.event)
      const debt = -cents(line.amount)
      if (x.type==='应付增加') {
        loan.draw += debt
        loan.name ||= x.memo || t.memo
      } else {
        loan.paid -= debt
        loan.groups.add(x.group)
      }
      if (t.date<from) loan.start += debt
      loan.rows.push(t)
    }
  }
  const balances = {...report.balances}, balanceChanges = {...report.balanceChanges}
  const accounts = [...db.accounts]
  // Cumulative rounding preserves each parent's closing and opening balances in both currencies.
  const previous = new Date(Date.parse(from)-86400000).toISOString().slice(0,10)
  for (const a of payables) {
    const events = byAccount.get(a.id)
    if (!events || (member && a.owner!==member && !a.shares?.[member])) continue
    const part = n=>shareCents(a, member, n)
    const value = (n,date)=>part(cents(convert(db,decimal(n),a.currency,currency,date)))
    let total=0, opening=0, closingValue=0, openingValue=0
    for (const [event,loan] of events) {
      loan.account=a.id; loan.event=event
      const item = {...a,id:Symbol(),kind:'贷款',name:loan.name || '分期贷款'}
      accounts.push(item)
      loans.set(item,loan)
      loan.fees = interest.filter(t=>t.original.event===event && loan.groups.has(t.original.group))
      if (loan.rows.some(t=>t.date>=from)) active.add(item.id)
      const amount = loan.draw-loan.paid
      actual.set(item,amount)
      shares.set(item,part(total+amount)-part(total))
      total += amount
      opening += loan.start
      const end = value(total,to), start = value(opening,previous)
      balances[item.id] = (end-closingValue)/100
      balanceChanges[item.id] = (end-closingValue-start+openingValue)/100
      closingValue=end
      openingValue=start
    }
    const debt = cents(nativeBalance(db,a.id,to))
    actual.set(a,debt-total)
    shares.set(a,part(debt)-part(total))
    balances[a.id] = (cents(report.balances[a.id])-closingValue)/100
    balanceChanges[a.id] = (cents(report.balanceChanges[a.id])-closingValue+openingValue)/100
  }
  const standard = db.accounts.filter(a=>a.kind==='应付款' && groupKey(a,layout)==='liability2')
  if (standard.length) {
    const key=Symbol()
    const group={key, type:'liability', name:'应付款'}
    view.layout = {...layout,
      groups:layout.groups.flatMap(g=>g.key==='liability2' ? [group,g] : [g]),
      entries:[...standard.map(a=>({id:a.id,type:a.type,key})), ...layout.entries]}
    view.payableKey=key
  }
  const principalAccounts=db.accounts.filter(a=>a.kind==='分期未还本金')
  if(principalAccounts.length){
    const key=Symbol()
    const children=principalAccounts.map(a=>{
      const card=db.accounts.find(x=>x.id===a.principalFor && x.kind==='信用卡' && !x.archived)
      return {id:a.id,type:a.type,key:card?groupKey(card,view.layout):key}
    })
    view.layout={groups:[...view.layout.groups,{key,name:'分期 · 待核对',type:'liability'}],entries:[...children,...view.layout.entries]}
  }
  // Consolidate both ledgers at display time. Keep the original statement and journal intact.
  for (const [legacy,main] of pairs) {
    const card = accounts.find(a=>a.id===main)
    const original = cents(nativeBalance(db,main,to))+cents(nativeBalance(db,legacy,to))
    actual.set(card,original)
    shares.set(card,shareCents(card,member,original))
    for (const values of [balances,balanceChanges])
      values[main]=(cents(values[main])+cents(values[legacy]))/100
    if (active.has(legacy)) active.add(main)
  }
  view.accounts=accounts.filter(a=>!pairs.has(a.id) && !u.excludedAssets?.has(a.id))
  view.report={...report,balances,balanceChanges}
  return view
}
function liquidGroups(db,items) {
  const saved=db.settings.find(x=>x.id==='liquid-institutions')
  const groups=new Map((saved?.groups||[]).map(g=>[g.name,[]]))
  const order=new Map()
  for (const g of saved?.groups||[]) for (const id of g.ids) order.set(id,{name:g.name,index:order.size})
  for (const a of items) {
    const cash=(a.name==='人民币现金' && a.currency==='CNY') || (a.name==='美元现金' && a.currency==='USD') || a.kind==='现金'
    const name=order.get(a.id)?.name ?? (cash?'现金':institution(a)?.[1]||'')
    if (!groups.has(name)) groups.set(name,[])
    groups.get(name).push(a)
  }
  return [...groups].map(([name,rows])=>({name,rows:rows.sort((a,b)=>
    (order.get(a.id)?.index??order.size)-(order.get(b.id)?.index??order.size))}))
}

function arrangeLiquid(u,items,initialMove) {
  const {db,save}=u
  const groups=liquidGroups(db,items)
  if (!groups.some(g=>!g.name)) groups.push({name:'',rows:[]})
  const move=(source,target,after)=>{
    const from=groups.find(g=>g.name===source.name), to=groups.find(g=>g.name===target.name)
    if (!from || !to) return
    if (!source.id) {
      if (from===to) return
      groups.splice(groups.indexOf(from),1)
      groups.splice(groups.indexOf(to)+Number(after),0,from)
    } else {
      if (source.id===target.id) return
      const i=from.rows.findIndex(a=>a.id===source.id)
      if (i<0) return
      const [item]=from.rows.splice(i,1)
      to.rows.splice(target.id?to.rows.findIndex(a=>a.id===target.id)+Number(after):to.rows.length,0,item)
    }
  }
  function apply(d){
    const value={id:'liquid-institutions',groups:groups.map(g=>({name:g.name,ids:g.rows.map(a=>a.id)}))}
    const old=d.settings.find(s=>s.id===value.id)
    if (old) old.groups=value.groups
    else d.settings.push(value)
  }
  if(initialMove){move(...initialMove);return save(apply,'layout')}
  return {groups,move,apply}
}
function liquidTarget(el) {return {name:el.dataset.institution,id:el.dataset.liquid}}
function bindLiquidDrag(root,apply) {
  let source,mark
  const clear=()=>{mark?.classList.remove('dropBefore','dropAfter','dropInside');mark=null}
  root.ondragstart=ev=>{
    const node=ev.target.closest('[data-institution]')
    if(!node)return
    source=liquidTarget(node)
    ev.dataTransfer.effectAllowed='move'
    ev.dataTransfer.setData('text/plain','Money')
  }
  root.ondragover=ev=>{
    if(!source)return
    clear()
    mark=ev.target.closest('[data-institution]')
    if(!mark)return
    ev.preventDefault()
    const box=mark.getBoundingClientRect()
    mark.classList.add(source.id&&!mark.dataset.liquid?'dropInside':ev.clientY>box.top+box.height/2?'dropAfter':'dropBefore')
  }
  root.ondrop=ev=>{
    if(!source||!mark)return
    ev.preventDefault()
    const args=[source,liquidTarget(mark),mark.classList.contains('dropAfter')]
    clear()
    source=null
    apply(...args)
  }
  root.ondragend=()=>{clear();source=null}
}

function bindAccountOrder(u,liquidItems) {
  const root=document.querySelector('.accountColumns')
  if(!root || root.dataset.ready)return
  root.dataset.ready='1'
  const toolbar=document.querySelector('.accountToolbar')
  const toggle=toolbar?.querySelector('.expandAccounts')
  const all=()=>[...root.querySelectorAll('details.accountGroup,.bankCluster,.debtParts,details.partyRow')]
  const update=()=>{if(toggle) toggle.textContent=all().every(x=>x.open)?'全部收起':all().every(x=>!x.open)?'恢复默认':'全部展开'}
  root.addEventListener('toggle',update,true)
  update()
  const menu=root.querySelector('.partTools .accountManage')
  if(menu){
    menu.onkeydown=ev=>{if(ev.key==='Escape'){menu.open=false;menu.firstElementChild.focus()}}
    menu.onfocusout=()=>queueMicrotask(()=>{if(!menu.contains(document.activeElement))menu.open=false})
    menu.onclick=ev=>{if(ev.target.closest('button'))menu.open=false}
  }
  const setting='account-row-order'
  const orders=u.db.settings.find(s=>s.id===setting)?.orders||{}
  let source,mark
  function bind(parent,selector,scope,liquid=false){
    const nodes=[...parent.querySelectorAll(selector)]
    const keys=[...(orders[scope]||[])]
    if(scope==='column:assetColumn' && keys.includes('asset0') && !keys.includes('wallet'))keys.splice(keys.indexOf('asset0'),0,'wallet')
    if(scope==='column:liabilityColumn' && !keys.includes('installments') && keys.includes('party:应付款'))
      keys.splice(keys.indexOf('party:应付款'),0,'installments')
    const rank=node=>{const n=keys.indexOf(node.dataset.sortId);return n<0?keys.length:n}
    if(keys.length&&!liquid)nodes.sort((a,b)=>rank(a)-rank(b)).forEach(node=>parent.append(node))
    if(u.projected||u.hideBalances)return
    for(const node of nodes){
      const face=node.matches('details')?node.firstElementChild:node
      const grip=document.createElement('span')
      grip.draggable=true
      grip.className='accountGrip'
      grip.title='拖动排序'
      grip.textContent='⠿'
      face.classList.add('orderFace')
      face.append(grip)
      grip.onclick=ev=>{ev.preventDefault();ev.stopPropagation()}
      const item={node,scope,face,nodes,liquid,key:node.dataset.sortId}
      grip.ondragstart=ev=>{
        source=item
        ev.dataTransfer.effectAllowed='move'
        ev.dataTransfer.setData('text/plain','Money')
        ev.dataTransfer.setDragImage(face,10,12)
      }
      node.addEventListener('dragover',ev=>{
        if(!source||ev.defaultPrevented)return
        clear()
        if(source.node===node)return
        const inside=liquid&&source.liquid&&source.face.dataset.liquid&&!face.dataset.liquid
        if(liquid && source.liquid){
          if(!source.face.dataset.liquid && face.dataset.liquid)return
        }else if(scope!==source.scope)return
        ev.preventDefault()
        const rect=node.getBoundingClientRect()
        const after=ev.clientY>rect.top+rect.height/2
        mark={item,after}
        node.classList.add(inside?'dropInside':after?'dropAfter':'dropBefore')
      })
    }
  }
  function clear(){
    mark?.item.node.classList.remove('dropInside','dropBefore','dropAfter')
    mark=null
  }
  root.ondragleave=ev=>{if(!root.contains(ev.relatedTarget))clear()}
  root.ondragend=()=>{source=null;clear()}
  root.ondrop=ev=>{
    if(!source||!mark)return
    ev.preventDefault()
    const {item,after}=mark,from=source
    source=null
    clear()
    if(from.liquid)return arrangeLiquid(u,liquidItems,[liquidTarget(from.face),liquidTarget(item.face),after])
    const keys=[...new Set([...(orders[from.scope]||[]),...from.nodes.map(x=>x.dataset.sortId)])].filter(k=>k!==from.key)
    keys.splice(keys.indexOf(item.key)+Number(after),0,from.key)
    u.save(d=>{
      let rec=d.settings.find(x=>x.id===setting)
      if(!rec){rec={id:setting,orders:{}};d.settings.push(rec)}
      rec.orders[from.scope]=keys
    },'layout')
  }
  for(const column of root.children){
    const fixed=column.querySelector('.fixedOverview')
    if(fixed)fixed.dataset.sortId='asset2'
    bind(column,':scope > .accountGroup,:scope > .fixedOverview','column:'+column.className)
    for(const group of column.children){
      const scope='group:'+group.dataset.sortId
      const list=group.querySelector('.bankList')
      if(list){
        const liquid=group.dataset.sortId==='asset0'
        bind(list,':scope > .bankCluster,:scope > .bankLine,:scope > .debtItem',scope,liquid)
        for(const child of list.querySelectorAll('.bankCluster'))
          bind(child,':scope > .bankLine',scope+':'+child.dataset.sortId,liquid)
      }
      const parties=group.querySelector('.partyList')
      if(parties)bind(parties,':scope > .partyRow[data-sort-id]',scope)
    }
  }
}

function emptyDefault(db,id) {
  const a=db.accounts.find(x=>x.id===id)
  const expected=new Map([
    ['broker',['证券现金','证券','asset']],['bank',['日常储蓄','银行','asset']],
    ['loan',['贷款','贷款','liability']],['card',['信用卡','信用卡','liability']]
  ]).get(id)
  if (!a || !expected || a.name!==expected[0] || a.currency!=='USD' || a.type!==expected[2] || a.kind!==expected[1] ||
      a.archived || a.wealth || a.broker || a.clearingFor || a.cardInfo || a.nextDue || a.repayDay || a.statementDay) return false
  const refers=value=>value===id||(value && typeof value==='object' && Object.values(value).some(refers))
  return !Object.values(db).some(rows=>rows.some(row=>row!==a && refers(row))) && nativeBalance(db,a.id)===0
}
function accountClusters(u,view,items,inactive=false,row=a=>a) {
  const clusters = new Map()
  const liquid=new Set()
  if(u.desktop && !inactive) {
    const layout=view.layout||accountLayout(u.db,true)
    const eligible=items.filter(a=>a.type==='asset' && groupKey(a,layout)==='asset0' && !a.archived)
    for(const {name,rows} of liquidGroups(u.db,eligible)){
      if(!rows.length)continue
      const bank=institutions.find(b=>b[1]===name) || [null,name,name==='现金'?'现':'行','#3566ab']
      for(const a of rows)liquid.add(a)
      if(name) clusters.set(bank,{bank,rows:rows.map(row),institution:name})
      else for(const a of rows)clusters.set(a,{rows:[row(a)],institution:''})
    }
  }
  if(u.desktop && !inactive) {
    for(const card of items.filter(a=>a.kind==='信用卡')) {
      const children=items.filter(x=>x.principalFor===card.id && x.kind==='分期未还本金')
      if(loanCard(card)){
        const same=items.filter(x=>view.loans.has(x) && x.name===card.name && x.currency===card.currency)
        if(same.length===1)children.push(same[0])
      }
      const bank=institution(card)||[null,card.name,'卡','#426289']
      clusters.set(card,{bank,card,rows:[card,...children].map(row)})
      for(const a of [card,...children])liquid.add(a)
    }
  }
  const brokers = new Map(u.desktop && !inactive ? items.filter(a=>isBroker(u.db,a)).map(a=>[a.id,a]) : [])
  for (const a of items) {
    if(liquid.has(a))continue
    const broker = brokers.get(a.broker || a.id)
    const bank = institution(broker || a)
    const key = inactive || view.loans.has(a) || (u.desktop && a.type==='liability' && groupIndex(a)===1) ? a : broker || bank || a
    if (!clusters.has(key)) clusters.set(key,{bank,broker,rows:[]})
    clusters.get(key).rows.push(row(a))
  }
  return clusters
}

export const currencyPrefix = code=>code==='USD'?'':code+' '
export function cashTree(u,rows,figures) {
  const byAccount=new Map(rows.map(r=>[r.a || {name:r.name,currency:r.code},r]))
  const idle=a=>{
    const r=byAccount.get(a)
    return !r.closing && !r.final && (u.currentBalance || (!r.value && !r.initial))
  }
  const label=(icon,name)=>'<span class="fxLabel">'+icon+'<span>'+u.esc(name)+'</span></span>'
  const leaf=(a,bank)=>'<div class="fxRow fxAccount">'+label(institutionBadge(bank,a),a.name)+figures([byAccount.get(a)],true)+'</div>'
  const group=items=>{
    const {bank,broker,rows:list}=items
    if(list.length===1)return leaf(list[0],bank)
    return '<details class="fxInstitution" open><summary class="fxRow">'+
      label(institutionBadge(bank,broker || list[0],!broker),broker?.name || bank[1])+figures(list.map(a=>byAccount.get(a)))+
      '</summary>'+list.map(a=>leaf(a,bank)).join('')+'</details>'
  }
  const accounts=[...byAccount.keys()]
  const render=list=>[...accountClusters(u,{loans:new Map()},list).values()].map(group).join('')
  if(u.desktop)return render(accounts)
  const quiet=accounts.filter(idle)
  return render(accounts.filter(a=>!idle(a)))+(quiet.length?'<details class="fxDormant"><summary class="fxRow">'+
    label('','零余额 · '+quiet.length)+'</summary>'+render(quiet)+'</details>':'')
}

function currencyShares(u,r,history,view,colored) {
  const {db,button:b,esc:e,currency,money,member,to,modal,table} = u
  const heading = '<div class="fxHeading"><span>币种</span><span></span><span>'+(u.projected?'预计金额':'实际金额')+'</span><span>折合 ' +
    currency + '</span><span>占比</span></div>'
  const native = a => view.shares.get(a) ?? (a.currency === currency ? cents(r.balances[a.id]) :
    shareCents(a,member,cents(nativeBalance(db,a.id,to))))
  function breakdown(accounts,code) {
    const amounts = new Map(accounts.map(a=>[a,{actual:native(a),converted:cents(r.balances[a.id])}]))
    const idle = a=>a.archived || (!u.desktop && !amounts.get(a).actual && !amounts.get(a).converted)
    const figures = rows=>{
      const total = key=>rows.reduce((sum,a)=>sum+amounts.get(a)[key],0)/100
      return colored(rows[0],total('actual'),code)+colored(rows[0],total('converted'),currency)
    }
    const label = (icon,title)=>'<span class="fxLabel">'+icon+'<span>'+e(title)+'</span></span>'
    const fold = (rows,body)=>rows.length ? '<details class="fxDormant"><summary class="fxRow">'+
      label('',(u.desktop?'已归档':'零余额或已归档')+' · '+rows.length)+figures(rows)+'</summary>'+body+'</details>' : ''
    function cluster({bank,broker,rows}) {
      const leaf = a=>b('',()=>history(a),'fxRow fxAccount').replace('</button>',()=>
        label(institutionBadge(bank,a),accountTitle(a)+(a.archived?' · 已归档':''))+figures([a])+'</button>')
      if (rows.length===1) return leaf(rows[0])
      const current = rows.filter(a=>!idle(a)), quiet = rows.filter(idle)
      return '<details class="fxInstitution" open><summary class="fxRow">'+
        label(institutionBadge(bank,broker || rows[0],!broker),broker?.name || bank[1])+figures(rows)+'</summary>'+
        (current.length ? current.map(leaf).join('')+fold(quiet,quiet.map(leaf).join('')) : rows.map(leaf).join(''))+'</details>'
    }
    const categories = view.layout.groups.map(group=>{
      const rows = accounts.filter(a=>groupKey(a,view.layout)===group.key)
      if (!rows.length) return ''
      const groups = [...accountClusters(u,view,rows).values()]
      const quiet = groups.filter(g=>g.rows.every(idle))
      return '<details class="fxCategory" open><summary class="fxRow">'+label('',group.name)+figures(rows)+'</summary>'+
        groups.filter(g=>!quiet.includes(g)).map(cluster).join('')+
        fold(quiet.flatMap(g=>g.rows),quiet.map(cluster).join(''))+'</details>'
    }).join('')
    return '<div class="fxBreakdown"><div class="fxRow fxHead"><span>分类与账户</span><span>'+(u.projected?'预计金额':'实际金额')+' · '+code+
      '</span><span>折合 '+currency+'</span></div><div class="fxRow fxTotal"><span>合计</span>'+figures(accounts)+'</div>'+
      categories+'</div>'
  }
  const part = (type,title) => {
    const items = view.accounts.filter(a => a.type === type && (!member || a.owner === member || a.shares?.[member]))
    const total = cents(type === 'asset' ? r.assets : r.liabilities)
    const parts = ['USD','CNY'].map(code => {
      const accounts = items.filter(a=>a.currency===code)
      const amount = accounts.reduce((n,a)=> n+cents(r.balances[a.id]),0)
      return {code,accounts,amount}
    })
    const normal = total>0 && parts.every(g=>g.amount>=0)
    const bar = normal && !u.desktop ? '<div class="fxBar">' + parts.map(g=>'<i class="'+g.code+'" title="'+g.code+' · '+e(share(g.amount,total))+'" style="width:'+g.amount*100/total+'%"></i>').join('')+'</div>' : ''
    return '<div><b>'+title+'币种占比</b>'+(u.desktop ? heading :
      '<small>按账户原币分组 · 折合 '+currency+'</small>')+bar+
      parts.map(({code,amount,accounts})=>{
        const original = u.desktop ? accounts.reduce((sum,a)=>sum+native(a),0) : 0
        const open = ()=>modal(title+' · '+code, '<p>截至 '+e(to)+' · 按'+title+'合计计算占比</p>'+
          (accounts.length ? u.desktop ? breakdown(accounts,code) : table(['账户','原币全额','折合 '+currency], accounts.map(a=>[
            b(accountTitle(a)+(a.archived?' · 已归档':''),()=>history(a),'link'),
            money(nativeBalance(db,a.id,to),code),money(r.balances[a.id],currency)
          ])) : '<p>无此币种账户</p>'))
        const prefix = u.desktop ?
          '<span>'+code+'</span><span class="fxBar" aria-hidden="true">'+
          (normal?'<i class="'+code+'" style="width:'+amount*100/total+'%"></i>':'')+'</span>'+
          colored({type},original/100,code) :
          '<i class="'+code+'"></i>'+code
        return b('',open,'link fxItem').replace('</button>',()=>prefix+
          (u.desktop?colored({type},amount/100):'<span>'+money(amount/100,currency)+'</span>')+
          '<b class="'+estimateClass(u.projected).trim()+'">'+ (normal ? e(share(amount,total)) : '—')+'</b></button>')
      }).join('') + (!normal && parts.some(g=>g.amount) ? '<small>存在反向余额，暂不计算占比</small>' : '')+'</div>'
  }
  return '<div class="fxShares">'+part('asset','资产')+part('liability','负债')+'</div>'
}

const institutions = [
  ...banks,
  [/\bchase\b/i,'Chase','CH','#155fc0'],
  [/\b(?:boa|bofa|bank of america)\b/i,'Bank of America','BofA','#bf2444'],
  [/工商银行|工行|\bicbc\b/i,'工商银行','工','#be2430'],
  [/农业银行|农行/,'农业银行','农','#00806e'],
  [/中国银行|中行/,'中国银行','中','#ae1e38'],
  [/招商银行|招行/,'招商银行','招','#d2343a'],
  [/建设银行|建行/,'建设银行','建','#135ca6'],
  [/支付宝|\balipay\b/i,'支付宝','支','#1677e6'],
  [/微信|\bwechat\b/i,'微信','微','#0b915b'],
  [/\bfidelity\b/i,'Fidelity','F','#39772e'],
  [/\bibkr\b|interactive brokers/i,'IBKR','IB','#cb3336'],
  [/\bapple card\b/i,'Apple Card','A','#425064'],
  [/中信证券/,'中信证券','信','#bc3037'],
  [/雪球基金/,'雪球基金','雪','#306db4'],
  [/平安证券/,'平安证券','平','#ce641c'],
  [/京东白条/,'京东','京','#cb3336'],
  [/花呗/,'花呗','花','#1677e6'],
]
const institution = a => institutions.find(([pattern])=>pattern.test(a.name))
const faceChoices=[['tide','潮汐'],['fog','晨雾'],['redwood','红杉'],['poppy','罂粟花'],['snow','雪夜'],['bamboo','竹影']]
const debitChoices=faceChoices
function cardFace(a,choice=a.type==='asset'?a.debitFace:a.cardInfo?.face) {
  const debit=a.type==='asset'
  if(!debit && a.kind!=='信用卡')return ''
  const src=/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(choice)?choice:
    Object.hasOwn(faces,choice)?faces[choice]:''
  return src?'<span class="cardArt'+(choice==='apple'?' titanium':'')+'" aria-hidden="true"><img alt="" src="'+src+'"></span>':''
}
export const paymentBadge=a=>cardFace(a)||institutionBadge(institution(a),a)
function institutionBadge(bank, a, grouped=false) {
  const chosen = !grouped && a.logo
  const logo = chosen && /^data:image\/png;base64,[a-zA-Z0-9+/]+=*$/.test(chosen)
    ? chosen
    : bankLogos[chosen || bank?.[1]]
  if (typeof logo === 'string')
    return '<span class="bankBadge logo'+(chosen?' personal':'')+'" aria-hidden="true"><img alt="" src="'+logo+'"></span>'
  const text = bank?.[2] || (a.type==='liability' ? '贷' : a.kind==='现金' || a.name==='现金' ? '现' : groupIndex(a)===1 ? '投' : '账')
  return '<span class="bankBadge" aria-hidden="true" style="--brand:'+(bank?.[3] || '#617998')+'">'+text+'</span>'
}
function composition(u, r, history, view, colored) {
  const { money, button: b, modal, esc, table } = u
  const [left, assetSide] = balanceGroups(view.accounts, r, view.layout)
  const total = left.reduce((sum, x) => sum + x.value, 0)
  // Omit only the tiny negative payable branch. Keep the actual denominator and account balances.
  const right = view.payableKey
    ? assetSide.filter(g => g.key !== view.payableKey || g.value * 10000 >= total)
    : assetSide
  if (!total) return '<p class="muted">暂无非零分类余额</p>'
  const n = Math.max(left.length, right.length)
  const band = 90,
    h = band + 58 * (n - 1) + 60
  const itemName=a=>accountTitle(a)+(view.loans.has(a)?' · 剩余本金':u.desktop && loanCard(a)?' · 账单余额':'')+(a.archived?' · 已归档':'')
  function detail(g) {
    if (!g.items) return modal(g.name + ' · ' + money(g.value/100),
      '<p>截至 '+esc(u.to)+' · '+u.currency+'</p>'+
      table(['项目','金额'],[['资产',colored({type:'asset'},r.assets)],['负债',colored({type:'liability'},r.liabilities)],['净资产',colored({type:'asset'},r.net)]])+
      '<p class="muted">'+(u.desktop?'负债按正负号计入净资产。':'净资产 = 资产 − 负债。')+
      (r.net < 0 ? '负债超过资产的部分列在右侧，表示缺口。' : '资产超过负债的部分列在左侧。')+'</p>')
    modal(
      g.name + ' · ' + money(g.value / 100),
      '<p class="muted">截至 ' +
        esc(u.to) +
        ' · ' +
        u.currency +
        ' · 同类账户按净额合计，占图中本侧合计 ' + esc(share(g.value,total)) + '</p>' +
        table(
          ['账户', balanceLabel(u)],
          g.items.map((a) => [
            b(itemName(a), () => history(a), 'link'),
            colored(a,r.balances[a.id]),
          ]),
        ),
    )
  }
  function branches(g,right,mid) {
    const rows=g.items.slice().sort((a,b)=>Math.abs(r.balances[b.id])-Math.abs(r.balances[a.id]))
    const paged=rows.length>Math.floor(h/42)
    const space=h-(paged?32:0)
    const limit=Math.floor(space/42)
    const count=Math.ceil(rows.length/limit)
    const largest=Math.abs(r.balances[rows[0].id])
    const turn=step=>ev=>{
      const tree=ev.target.closest('.flowTree')
      const pages=[...tree.querySelectorAll('.flowPage')]
      const next=(pages.findIndex(p=>!p.hidden)+step+count)%count
      pages.forEach((p,i)=>p.hidden=i!==next)
      tree.querySelector('output').textContent=(next+1)+' / '+count
    }
    const pages=Array.from({length:count},(_,index)=>{
      const items=rows.slice(index*limit,(index+1)*limit)
      const pitch=Math.min(58,space/items.length)
      const start=Math.max(0,Math.min(space-items.length*pitch,mid-items.length*pitch/2))
      const lines=[], labels=[]
      items.forEach((a,i)=>{
        const n=r.balances[a.id], y=start+(i+.5)*pitch
        const width=Math.max(1,14*Math.abs(n)/largest)
        const color=(a.type==='asset'?n:-n)>0?'#ba4559':'#14785e'
        lines.push('<path data-leaf="'+i+'" stroke="'+color+'" stroke-width="'+width+
          '" d="M0 '+mid+' C46 '+mid+' 54 '+y+' 100 '+y+'"/>')
        const name=itemName(a)
        labels.push(b('',()=>history(a),'flowLeaf').replace('<button','<button style="top:'+y+'px" title="'+esc(name)+'"')
          .replace('</button>',()=>institutionBadge(institution(a),a)+'<span>'+esc(name)+'</span>'+colored(a,n)+'</button>'))
      })
      return '<div class="flowPage"'+(index?' hidden':'')+'><svg viewBox="0 0 100 '+h+
        '" preserveAspectRatio="none" aria-hidden="true">'+lines.join('')+'</svg>'+labels.join('')+'</div>'
    })
    return '<section class="flowTree'+(right?'':' reverse')+'" aria-label="'+esc(g.name)+'账户" style="height:'+h+'px;top:calc(50% - '+mid+'px)">'+
      pages.join('')+(paged?'<nav>'+b('‹',turn(-1),'flowPrev').replace('<button','<button aria-label="上一页"')+
        '<output>1 / '+count+'</output>'+b('›',turn(1),'flowNext').replace('<button','<button aria-label="下一页"')+'</nav>':'')+'</section>'
  }
  const paths = []
  function side(groups, isRight) {
    const gap = groups.length > 1 ? (h - band - 60) / (groups.length - 1) : 0
    let sum = 0
    return (
      '<div class="flowSide">' +
      groups
        .map((g, i) => {
          const tone = u.desktop && g.items ? (isRight?'#ba4559':'#14785e') : g.color
          const thickness = (band * g.value) / total
          const y = (groups.length > 1 ? 30 + i * gap : (h - band) / 2) + sum
          const center = (h - band) / 2 + sum
          sum += thickness
          const style = u.projected?' class="estimatedAmount"':''
          const tag = '<strong'+style+'>' + money(g.value / 100) + '</strong><small'+style+'>' + esc(share(g.value,total)) + '</small>'
          const key = (isRight?'r':'l')+i
          const preview=u.desktop && !u.compact && !u.hideBalances && g.items
          const tree=preview?branches(g,isRight,y+thickness/2):''
          const label = b('', () => detail(g), 'link').replace(
                '</button>',
                () => '<span>' + esc(g.name) + '</span>' + tag + '</button>',
              )
          paths.push(
            '<g data-flow="'+key+'">'+(preview?'':'<title>'+esc(g.name)+' · '+esc(money(g.value/100))+' · '+esc(share(g.value,total))+'</title>')+'<g ' +
              (isRight ? 'transform="translate(300 0) scale(-1 1)"' : '') +
              '><path fill="' +
              tone +
              '" fill-opacity="' + (u.desktop?(g.items?'.24':'.84'):g.items ? (isRight ? '.20' : '.42') : '.56') + '" d="M5 ' +
              y +
              ' C66 ' +
              y +
              ' 88 ' +
              center +
              ' 149 ' +
              center +
              ' v' +
              thickness +
              ' C88 ' +
              (center + thickness) +
              ' 66 ' +
              (y + thickness) +
              ' 5 ' +
              (y + thickness) +
              'Z"/><rect width="6" y="' +
              y +
              '" height="' +
              Math.max(1.2, thickness) +
              '" fill="' +
              tone +
              '"/></g></g>',
          )
          return (
            '<div data-flow="'+key+'" style="--tone:' +
            tone +
            ';top:' +
            ((y + thickness / 2) * 100) / h +
            '%">' +
            label + tree +
            '</div>'
          )
        })
        .join('') +
      '</div>'
    )
  }
  const a = side(left, false),
    z = side(right, true)
  return (
    '<div class="balanceFlow" style="height:' +
    h +
    'px">' +
    a +
    '<svg viewBox="0 0 300 ' +
    h +
    '" aria-hidden="true" preserveAspectRatio="none">' +
    '<path class="divider" d="M150 0V'+h+'" stroke="#a6b2c4" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/>' +
    paths.join('') +
    '<rect x="147" y="' +
    (h - band) / 2 +
    '" width="6" height="' +
    band +
    '" rx="1" fill="#8896b4"/></svg>' +
    z +
    '<div class="flowKeys"><span>负债'+(r.net>0?' <i class="positiveNet">净资产</i>':'')+'</span><span>资产'+(r.net<0?' <i class="negativeNet">净资产缺口</i>':'')+'</span></div></div>'
  )
}
export function accounts(u, resume) {
  const {
    db,
    from,
    to,
    today,
    member,
    currency,
    field: f,
    button: b,
    table,
    esc: e,
    money,
    save,
    modal,
    id,
  } = u
  let r, missingRate
  try {
    r = u.accountReport || balanceReport(db, u)
  } catch (err) {
    if (!err.message.includes('汇率')) throw err
    missingRate = err.message
  }
  const panel = (title, html, actions = '') =>
    `<section class="panel"><div class="row" style="margin-bottom:5px"><h2 style="flex:1;min-width:105px;margin:0">${title}</h2>${actions}</div>${html}</section>`
  const row = (...items) => `<div class="row">${items.join('')}</div>`
  const monthDay = (label, key, n) =>
    `<label>${label}<input name="${key}" type="number" step="1" min="1" max="31" value="${e(String(n || ''))}"></label>`
  const pairs = u.desktop ? cardPairs(db) : new Map()
  const legacyByCard = new Map([...pairs].map(([legacy,main])=>[main,legacy]))
  const amountTone = n=>n<0?' owed':n>0?' creditBalance':''
  const owed = (a,n) => u.desktop ? amountTone(a.type==='liability'?-n:n) : ''
  const prefix = u.desktop ? currencyPrefix(currency) : currency+' '
  const signed = (a,n,code=currency,change=false) => u.desktop && a.type==='liability' ?
    (!change && n<0?'+':'')+money(-n||0,code) : money(n,code)
  const colored = (a,n,code=currency,change=false,expected=u.projected) => u.desktop ?
    '<span class="'+(owed(a,n)+estimateClass(expected)).trim()+'">'+signed(a,n,code,change)+'</span>' : money(n,code)
  const form = (title, html, fn) => modal(title, `<div class="fields wide">${html}</div>`, fn)
  const note = (s) => `<p class="muted">${s}</p>`
  const sel = (label, key, v, opts) => f(label, key, v || '', 'select', opts)
  const memberName = (i) => db.members.find((m) => m.id === i)?.name || '家庭'
  const ownership = (a) =>
    a.owner
      ? memberName(a.owner)
      : Object.entries(a.shares || {})
          .map(([i, n]) => memberName(i) + ' ' + n + '%')
          .join(' / ') || '家庭'
  function linkedPage(a) {
    if (a.broker) return 'investments'
    if (db.assets.some((x) => a.id.startsWith(x.id + '-'))) return 'assets'
    if (db.policies.some((x) => a.id.startsWith(x.id + '-'))) return 'insurance'
    return 'retirement'
  }
  const accountMemo = a => a.accountNote || (a.cardInfo?.last ? '尾号 '+a.cardInfo.last : '')
  const isFund = a => a.type === 'asset' || a.type === 'liability'
  const managed = a => a.wealth || a.broker || a.clearingFor
  function archive(a) {
    const title = a.archived ? '启用账户' : '归档账户'
    if (!a.archived && db.tx.some(t=>t.pending?.account===a.id && !db.tx.some(x=>x.paidFor===t.id)))
      return modal(title, note('请先结清关联的待收付款，再归档此账户。') + b('返回账户信息',()=>history(a,'info')))
    const body = note(e(a.name)+' · '+(a.archived?'重新在日常记账中使用此账户。':'归档后将不再用于新交易，历史流水和余额会保留。'))
    const submit = () => save(d=>{d.accounts.find(x=>x.id===a.id).archived=!a.archived})
    if (u.desktop && isFund(a)) accountForm(a,'info',body,submit,'确认'+title)
    else modal(title,body,submit,'确认')
  }
  const archiveButton = a => b(a.archived?'启用':'归档',()=>archive(a),!u.desktop || a.archived?'':'danger')
  const canDelete=a=>u.desktop && u.book==='personal' && emptyDefault(db,a.id)
  function deleteDefault(a){
    modal('永久删除'+a.name,note(a.name+' · USD · '+a.id+'。已核对全部日期，余额为零，无流水、持仓、对账或其他关联。仅删除这个空账户。'),()=>save(d=>{
      if (!emptyDefault(d,a.id)) throw Error('账户已变化或仍有关联，未删除')
      d.accounts=d.accounts.filter(x=>x.id!==a.id)
    },'layout'),'确认永久删除')
  }
  const buttons = (a) =>
    a.clearingFor ? b('账户信息',()=>history(a,'info')) :
    a.wealth || a.broker
      ? b(
          { investments: '查看投资', assets: '查看物品', insurance: '查看保单', retirement: '关联科目' }[
            linkedPage(a)
          ],
          () => u.go(linkedPage(a)),
        )
      : row(
          b('编辑', () => edit(a)),
          ['asset', 'liability'].includes(a.type) ? b('对账', () => reconcile(a)) : '',
          archiveButton(a),
          canDelete(a)?b('永久删除空账户',()=>deleteDefault(a),'danger'):'',
        )
  const records = (a) => db.tx.filter((t) => t.lines.some((l) => l.account === a.id))
  const accountKinds = u.desktop ? {...kinds,asset:['银行','定期存款',...kinds.asset.slice(1)]} : kinds
  const choices = Object.entries(accountKinds).flatMap(([type, group]) =>
    group.map((k) => [type + '/' + k, types[type] + ' · ' + k]),
  )
  function logoEditor(a) {
    let value = a.logo || '', processing = false
    const html = '<div class="wide logoControls"><div class="row">'+
      (a.id?'':'<span class="logoPreview"></span>')+'<strong></strong>'+
      '<button type="button" data-show aria-expanded="false">选择图标</button>'+
      '<button type="button" data-upload>上传图片</button>'+
      '<button type="button" data-auto class="link">恢复默认</button>'+
      '<input hidden type="file" accept="image/png,image/jpeg,image/webp"></div>'+
      '<div class="logoPicker" hidden><input type="search" aria-label="搜索机构" placeholder="输入机构名称">'+
      '<div class="logoGrid"></div><small hidden>未找到该机构，可上传自定义图片。</small></div></div>'
    function connect(el) {
      const root = el.querySelector('.logoControls'), picker = root.querySelector('.logoPicker')
      const search = picker.querySelector('input'), grid = picker.querySelector('.logoGrid')
      const file = root.querySelector('[type=file]'), toggle = root.querySelector('[data-show]')
      const error = el.querySelector('.error')
      const preview = () => {
        const current = {...a, type:el.elements.choice.value.split('/')[0],name:el.elements.name.value,logo:value}
        root.hidden = !isFund(current)
        const bank = institution(current)
        const badge = institutionBadge(bank,current)
        if (a.id && linkedItem(a)) return
        if (a.id) {
          const icon=el.querySelector('.accountProfile .bankBadge')
          if(icon)icon.outerHTML=badge
        }
        else root.querySelector('.logoPreview').innerHTML = badge
        root.querySelector('strong').textContent = value
          ? (value.startsWith('data:')?'自选图片':'账户图标 · '+value)
          : '自动匹配'+(bank?' · '+bank[1]:'')
        root.querySelector('[data-auto]').hidden = !value
      }
      const show = open => {
        picker.hidden = !open
        toggle.setAttribute('aria-expanded',open)
        if (!open) return
        grid.innerHTML = Object.keys(bankLogos).map(name =>
          '<button type="button" data-logo="'+e(name)+'" aria-pressed="'+(name===value)+'">'+
          institutionBadge(undefined,{logo:name})+'<span>'+e(name)+'</span></button>').join('')
        search.value = ''
        picker.querySelector('small').hidden = true
        search.focus()
      }
      function choose(next) {
        value = next
        error.textContent = ''
        show(false)
        preview()
        root.dispatchEvent(new Event('input',{bubbles:true}))
        toggle.focus()
      }
      search.oninput = () => {
        const q = search.value.trim().toLowerCase()
        for (const button of grid.children)
          button.hidden = !button.dataset.logo.toLowerCase().includes(q) && institution({name:q})?.[1]!==button.dataset.logo
        picker.querySelector('small').hidden = !!grid.querySelector('button:not([hidden])')
      }
      search.onkeydown = event => {
        if (event.key!=='Enter') return
        event.preventDefault()
        const first = grid.querySelector('button:not([hidden])')
        if (first) choose(first.dataset.logo)
      }
      grid.onclick = event => {
        const button = event.target.closest('[data-logo]')
        if (button) choose(button.dataset.logo)
      }
      toggle.onclick = () => show(picker.hidden)
      root.querySelector('[data-auto]').onclick = () => choose('')
      root.querySelector('[data-upload]').onclick = () => file.click()
      file.onchange = async () => {
        const image = file.files[0]
        if (!image) return
        file.value = ''
        if (image.size>8388608 || !['image/png','image/jpeg','image/webp'].includes(image.type)) {
          error.textContent = '请选择 8 MB 以内的 PNG、JPEG 或 WebP 图片。'
          return
        }
        processing = true
        root.inert = true
        try {
          const bitmap = await createImageBitmap(image)
          const canvas = document.createElement('canvas')
          const scale = Math.min(1,160/Math.max(bitmap.width,bitmap.height))
          canvas.width = Math.max(1,Math.round(bitmap.width*scale))
          canvas.height = Math.max(1,Math.round(bitmap.height*scale))
          canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height)
          bitmap.close()
          if (el.isConnected) choose(canvas.toDataURL('image/png'))
        } catch {
          error.textContent = '无法读取图片，请重新选择。'
        } finally {
          root.inert = processing = false
        }
      }
      el.elements.name.oninput = el.elements.choice.onchange = preview
      preview()
    }
    return {html,connect,read:()=>{
      if(processing) throw Error('图片处理中，请稍后保存。')
      return value
    }}
  }
  function edit(a = {}) {
    const key = a.type ? a.type + '/' + a.kind : 'asset/银行'
    const options = choices.some(([v]) => v === key)
      ? choices
      : [...choices, [key, types[a.type] + ' · ' + a.kind]]
    const custom = !!a.custom
    const profile = u.desktop && a.id && isFund(a)
    const art=profile && a.type==='asset' && !a.broker && !a.wealth && !linkedItem(a)?faceEditor(a):null
    const logo = u.desktop && (!a.type || isFund(a)) ? logoEditor(a) : null
    const creating = u.desktop && !a.type
    const typeSelector = '<div class="wide fundType" role="group" aria-label="账户性质">'+
      ['asset','liability'].map(t=>'<label><input type="radio" name="fundType" value="'+t+'"'+
        (t==='asset'?' checked':'')+'><span>'+types[t]+'</span></label>').join('')+'</div>'
    const title = creating ? '新增账户' : a.id ? (['asset', 'liability'].includes(a.type) ? '编辑账户' : '编辑科目') : '新增账户或分类'
    const fields = (creating ? typeSelector : '') + (logo?.html || '') + (art?.html || '') + f('昵称', 'name', a.name) +
        (u.desktop && (creating || isFund(a)) ? f('账户备注','accountNote',accountMemo(a)) : '') +
        (creating ? sel('账户类型','choice',key,accountKinds.asset.map(k=>['asset/'+k,k])) :
          sel('会计类型', 'choice', custom ? a.type + '/自定义' : key, options)) +
        f('自定义类型名称', 'custom', custom ? a.kind : '') +
        sel('币种', 'currency', a.currency || currency, [
          ['USD', 'USD'],
          ['CNY', 'CNY'],
        ]) +
        (creating ? '' : sel('上级分类（收支科目）', 'parent', a.parent, [
          ['', '无'],
          ...db.accounts
            .filter((x) => !x.broker && !x.wealth && x.id !== a.id && ['expense', 'income'].includes(x.type))
            .map((x) => [
              x.id,
              categoryPath(db.accounts, x)
                .map((y) => y.name)
                .join(' / ') +
                ' · ' +
                x.currency,
            ]),
        ])) +
        sel('个人归属', 'owner', a.owner ?? member, [
          ['', '家庭或按比例'],
          ...db.members.map((m) => [m.id, m.name]),
        ]) +
        `<details class="wide ownership"><summary>共同持有比例</summary>${note('选择家庭并分配 100%，或留空作为家庭未分配。调整涉及全部历史期间。')}<div class="fields">${db.members.map((m, i) => `<label>${e(m.name)} %<input type="number" name="part${i}" step="0.01" min="0" max="100" value="${e(String(a.shares?.[m.id] || ''))}"></label>`).join('')}</div></details>` +
        `<details class="wide"><summary>账单与还款安排</summary><div class="fields">${monthDay('每月账单日', 'statementDay', a.statementDay) + monthDay('每月还款日', 'repayDay', a.repayDay) + f('下次到期日', 'nextDue', a.nextDue, 'date') + f('账单周期（月）', 'billingMonths', a.billingMonths || '1', 'number')}</div></details>` +
        (!a.id ? f(creating ? '期初余额' : '期初余额（资产或负债）', 'balance', '0') + f('期初日期', 'date', creating ? to : from, 'date') : '') +
        (creating ? '<small class="wide">请用昵称，无需填写完整卡号或账号。</small>' :
        `<div class="wide">${note('仅用账户昵称，不输入卡号或账号。信用卡已欠金额填正值。已有分录时，币种和会计类型保持不变。请在账户页的管理菜单中更改展示分类。')}</div>`)
    let initial
    const submit = (v) => {
        const [type, category] = v.choice.split('/')
        const name = v.name.trim(),
          custom = category === '自定义',
          kind = custom ? v.custom.trim() : v.choice.slice(type.length + 1)
        if (!name || !kind) throw Error('请填写账户昵称和类型')
        const selected = logo && ['asset','liability'].includes(type) ? logo.read() : ''
        const face=art?.read(v)
        const setLogo = account => {
          if(art){
            if(face)account.debitFace=face
            else delete account.debitFace
          }
          if (!logo) return
          if (selected) account.logo=selected
          else delete account.logo
        }
        // Saving an icon alone must preserve imported fields exactly as stored.
        if (profile && Object.keys(initial).every(k=>k==='accountNote'||k==='face'||initial[k]===v[k])) {
          if ((!art||face===(a.debitFace||'')) && selected===(a.logo||'') && (v.accountNote??a.accountNote??'').trim()===(a.accountNote||'')) return
          return save(d=>{
            const account=d.accounts.find(x=>x.id===a.id)
            account.accountNote=(v.accountNote??a.accountNote??'').trim()
            setLogo(account)
          })
        }
        if (db.accounts.some((o) => o.id !== a.id && o.name === name && o.currency === v.currency))
          throw Error('同币种下已有该昵称，请使用不同昵称')
        if (
          a.id &&
          (records(a).length ||
            db.trades.some((t) => t.account === a.id) ||
            db.pensions.some((p) => p.account === a.id) ||
            db.reconciliations.some((x) => x.account === a.id)) &&
          (a.type !== type || a.kind !== kind || a.currency !== v.currency)
        )
          throw Error('已有记录，请新建科目并保留原记录')
        const clearing = a.id && db.accounts.some(x=>x.clearingFor===a.id)
        if (clearing && (a.type!==type || a.kind!==kind || a.currency!==v.currency))
          throw Error('请保留待收付款关联的账户类型和币种。')
        const billingMonths = Number(v.billingMonths || 1)
        if (!Number.isInteger(billingMonths) || billingMonths < 1) throw Error('账单周期请填正整数月')
        const shares = v.owner
          ? {}
          : Object.fromEntries(
              db.members.map((m, i) => [m.id, Number(v['part' + i])]).filter(([, p]) => p > 0),
            )
        const item = {
          ...a,
          ...(v.accountNote!==undefined?{accountNote:v.accountNote.trim()}:{}),
          parent: v.parent || '',
          id: a.id || id(),
          name,
          type,
          kind,
          custom,
          currency: v.currency,
          owner: v.owner,
          shares,
          statementDay: +v.statementDay || null,
          repayDay: +v.repayDay || null,
          billingMonths,
          nextDue: v.nextDue,
        }
        const updateLinks = d => {
          if (!clearing || name===a.name) return
          for (const x of d.accounts.filter(x=>x.clearingFor===a.id))
            x.name = (x.type==='asset'?'待收':'待付')+' · '+name
        }
        if (clearing && (item.owner!==a.owner || JSON.stringify(shares)!==JSON.stringify(a.shares||{})))
          throw Error('此账户已关联待收付款，请保留原持有人及比例。')
        // A nickname-only change must preserve omitted fields on imported accounts.
        if (a.id && name !== a.name && type===a.type && kind===a.kind && custom===!!a.custom &&
            item.currency===a.currency && item.parent===(a.parent||'') && item.owner===a.owner &&
            JSON.stringify(shares)===JSON.stringify(a.shares||{}) && item.statementDay===(a.statementDay||null) &&
            item.repayDay===(a.repayDay||null) && billingMonths===(a.billingMonths||1) && item.nextDue===(a.nextDue||'')) {
          return save(d=>{
            const account=d.accounts.find(x=>x.id===a.id)
            account.name=name
            if (v.accountNote!==undefined) account.accountNote=item.accountNote
            setLogo(account)
            updateLinks(d)
          })
        }
        const balance = cents(v.balance || '0')
        if (balance && (!v.date || !['asset', 'liability'].includes(type)))
          throw Error('期初余额需选择资产或负债并填写日期')
        return save((d) => {
          if (a.id) {
            Object.assign(
              d.accounts.find((x) => x.id === a.id),
              item,
            )
            setLogo(d.accounts.find(x=>x.id===a.id))
            updateLinks(d)
            for (const x of d.accounts.filter((y) => y.broker === a.id))
              Object.assign(x, { owner: item.owner, shares, archived: item.archived || false })
          } else {
            setLogo(item)
            d.accounts.push(item)
            if (balance) {
              let equity = d.accounts.find(
                (x) =>
                  x.type === 'equity' &&
                  x.kind === '期初' &&
                  x.currency === item.currency &&
                  x.owner === item.owner &&
                  !x.archived &&
                  JSON.stringify(x.shares || {}) === JSON.stringify(shares),
              )
              if (!equity) {
                equity = {
                  id: id(),
                  name: name + ' · 期初净资产',
                  type: 'equity',
                  kind: '期初',
                  owner: item.owner,
                  shares,
                  currency: item.currency,
                }
                d.accounts.push(equity)
              }
              const amount = type === 'asset' ? balance : -balance
              d.tx.push({
                id: id(),
                date: v.date,
                flow: 'opening',
                memo: name + ' · 期初余额',
                lines: [
                  { account: item.id, amount: decimal(amount) },
                  { account: equity.id, amount: decimal(-amount) },
                ],
              })
            }
          }
        })
    }
    if (profile) accountForm(a,'info','<div class="fields wide">'+fields+'</div>',submit,'保存修改')
    else form(title,fields,submit)
    if (logo) {
      const el = document.querySelector('dialog form')
      initial = Object.fromEntries(new FormData(el))
      logo.connect(el)
      art?.connect()
      const toggle = () => {
        const choice=el.elements.choice.value
        el.elements.custom.closest('label').hidden = !choice.endsWith('/自定义')
        if (creating) {
          const debt=choice.startsWith('liability/')
          el.elements.balance.closest('label').firstChild.textContent=debt?'期初欠款（填正数）':'期初余额'
          el.querySelector('.ownership').hidden=!!el.elements.owner.value
          const terms=el.elements.statementDay.closest('details')
          for (const input of terms.querySelectorAll('input,select')) input.disabled=!debt
        } else el.elements.parent.closest('label').hidden = !/^(expense|income)\//.test(choice)
        el.elements.statementDay.closest('details').hidden =
          !choice.startsWith('liability/') && !a.statementDay && !a.repayDay && !a.nextDue
      }
      if (creating) {
        el.elements.owner.addEventListener('change',()=>{
          toggle()
          el.querySelector('.ownership').open=!el.elements.owner.value
        })
        el.querySelector('.fundType').onchange=()=>{
          const type=el.elements.fundType.value
          el.elements.choice.replaceChildren(...accountKinds[type].map(k=>new Option(k,type+'/'+k)))
          el.elements.choice.dispatchEvent(new Event('change'))
        }
      }
      el.elements.choice.addEventListener('change',toggle)
      toggle()
    }
  }

  const statement = (a,date) => postedBalance(db,a,date)
  const linkedItem=a=>u.desktop && a.wealth && db.assets.find(x=>x.account===a.id)
  const profileName=a=>linkedItem(a)?.name || accountTitle(a)
  function accountHeader(a, tab, status='') {
    const legacy=legacyByCard.get(a.id)
    const original=(cents(nativeBalance(db,a.id,to))+(legacy?cents(nativeBalance(db,legacy,to)):0))/100
    const split = a.kind==='信用卡' && tab==='period' && (legacy || db.tx.some(t=>t.date<=to && t.cardPosting?.account===a.id))
    const remaining=db.accounts.filter(x=>x.principalFor===a.id).reduce((n,x)=>n+cents(nativeBalance(db,x.id,to)),0)
    const posted = split ? statement(a,to) : 0
    const converted = r && (cents(r.balances[a.id])+(legacy?cents(r.balances[legacy]):0))/100
    const part = (key,label,n)=>b('',()=>history(a,'period',status===key?'':key),'',status===key).replace('</button>',()=>
      '<span>'+label+'</span><b>'+colored(a,n,a.currency)+'</b></button>')
    const choices = [['period','账户流水'],['info',a.kind==='信用卡' && !loanCard(a)?'账单与账户':'账户信息']]
    const shared=member && member!==a.owner
    const info=tab==='info'
    const code=r&&!info?currency:a.currency, primary=r&&!info?converted:original
    const nativeNote=r && (code!==a.currency || shared)
    const item=linkedItem(a)
    return '<div class="accountProfile">'+(item?u.assetBadge(item,u):paymentBadge(a))+
      '<div class="profileAmount"><small>截至 '+e(to)+' · '+(info?a.currency+' 余额':shared && r?'个人份额':a.type==='liability'?'负债余额':balanceLabel(u))+'</small>'+
      '<strong class="'+owed(a,primary).trim()+'">'+currencyPrefix(code)+signed(a,primary,code)+'</strong>'+
      (info?(accountMemo(a)?'<small class="profileMemo">'+e(accountMemo(a))+'</small>':''):nativeNote?'<small class="nativeNote">'+(shared?'全额 ':'')+currencyPrefix(a.currency)+signed(a,original,a.currency)+'</small>':'')+'</div>'+
      '</div><div class="accountTabs">'+choices.map(([key,label])=>b(label,
        ()=>history(a,key),'',key===tab || (tab==='reconcile' && key==='period'))).join('')+'</div>'+
      (remaining?'<div class="spread"><span>账面欠款 '+signed(a,original,a.currency)+'</span><span>另有未入账本金 '+signed(a,remaining/100,a.currency)+'</span></div>':'')+
      (split?'<div class="cardBreakdown">'+part('posted','已入账',posted)+part('pending','待入账',(cents(original)-cents(posted))/100)+'</div>':'')
  }
  function accountForm(a,tab,body,submit,label) {
    modal(profileName(a),accountHeader(a,tab)+body,submit,label)
    const cancel = document.querySelector('dialog .cancel')
    cancel.dataset.accountLeave = ''
    cancel.onclick = () => history(a,tab==='info'?'info':'period')
  }
  function entryButton(a,tab,status,draft) {
    if (a.archived || managed(a) || !isFund(a) || u.projected) return ''
    return b('＋ 记一笔',()=>{
      const check=draft?.()
      u.accountEntry(a.id,check?.date || (to<today?to:today),fresh=>{
        accounts({...u,db:fresh,accountReport:null},{id:a.id,tab,status,check})
      })
    },'primary ledgerAdd')
  }
  // Compute on the full account before applying the visible range or search.
  function running(a,rows) {
    const checks=new Map(db.reconciliations.filter(x=>x.account===a.id && x.time).map(x=>[x.date,x]))
    const order=x=>{
      const rec=checks.get(x.date)
      if (!rec) return x.time
      if (x.id===rec.adjustId) return rec.time+'1'
      return (x.time || rec.time)+(beforeCheck(x,rec)?'0':'2')
    }
    rows.sort((x,y)=>x.date.localeCompare(y.date)||order(x).localeCompare(order(y)))
    let total=0
    for (const row of rows) row.after=total+=row.amount
    return rows.reverse()
  }
  const afterAmount=(a,n)=>colored(a,a.type==='liability'?-n/100:n/100,a.currency)
  function reconcile(a, draft) {
    const date = to < today ? to : today
    const text = day => day && day<=today
      ? day+(a.kind==='信用卡'?' 已入账余额 ':' 账面余额 ')+signed(a,statement(a,day),a.currency)+'。保存对账结果不会调整余额。'
      : '请选择已出账的账单日期。'
    if (!u.desktop) {
      const fields = f('账单日期', 'date', date, 'date') +
        f('账单余额 · ' + a.currency, 'balance', '') + f('备注', 'memo', '')
      const submit = v => {
        if (!v.date || v.date > today || !v.balance.trim()) throw Error('请填写已出账单的日期和余额')
        const amount = decimal(cents(v.balance.trim()))
        if (db.reconciliations.some(r=>r.account===a.id && r.date===v.date)) throw Error('当日已有账单余额，请移除旧记录后再录入')
        return save((d)=>d.reconciliations.push({id:id(),account:a.id,date:v.date,balance:amount,memo:v.memo}))
      }
      return form('余额对账','<div class="wide">'+note(e(a.name)+' · '+text(date))+'</div>'+fields,submit)
    }
    const sign=a.type==='liability'?-1:1
    const previous=db.reconciliations.filter(x=>x.account===a.id && (!historicalSnapshot || x.date<=to)).sort((x,y)=>y.date.localeCompare(x.date))
    const at=day=>previous.find(x=>x.date===day)
    const desktopFields='<div class="checkWhen">对账截至<div role="group" aria-label="对账截至">'+
      '<input type="date" name="date" aria-label="对账日期" required>'+
      '<input type="time" name="time" aria-label="对账时间" step="1" required></div></div>'+
      f('实际余额 · '+a.currency+(sign<0?'（欠款填负数）':''),'balance','')+f('备注','memo','')
    const prior=previous.length?'<details><summary>历史对账 · '+previous.length+'</summary>'+
      table(['日期','实际余额','账面余额','状态'],previous.map(x=>{
        const n=checkedCents(db,a,x)
        return [b(x.date+' '+(x.time||''),()=>loadDay(x.date),'link'),colored(a,+x.balance,a.currency),colored(a,n/100,a.currency),
          x.adjustId?'已锁定':n===cents(x.balance)?'已核对':'待核对']
      }))+'</details>':''
    const rows=db.tx.map(t=>posting(t,a)).filter(Boolean)
    const keep=()=>({...Object.fromEntries(new FormData(el)),marked,scroll:list.querySelector('.checkItems').scrollTop})
    const body='<div class="historyRange row ledgerTools">'+b('退出对账',()=>history(a),'link ledgerCheck').replace('<button','<button data-account-leave')+
      entryButton(a,'period','',keep)+'</div><div class="fields wide reconcileFields">'+desktopFields+
      '</div><p class="checkBalance" aria-live="polite"></p>'+
      '<section class="checkList"><div class="fields">'+f('从','since',date.slice(0,8)+'01','date')+
      f('搜索流水','find','','search')+'</div><p class="muted"></p><div class="checkItems accountHistory ledgerRows"></div></section>'+prior
    const point=()=>{
      const day=el.elements.date.value, old=at(day)
      if (old?.time) return old
      const time=clockOf({time:el.elements.time.value})
      return {date:day,time,present:rows.filter(x=>x.date===day && (!x.time||x.time===time)).map(x=>x.id)}
    }
    const apply=(v,form,button)=>{
      if (!v.date || v.date>today || !v.balance.trim()) throw Error('请填写对账日期和实际余额')
      const old=at(v.date), adjust=button===adjustButton
      const r=point(), target=cents(v.balance.trim()), book=sign*checkedCents(db,a,r)
      if (old && (!adjust || old.adjustId || cents(old.balance)!==target*sign)) throw Error('当天已有对账记录，请核对历史对账')
      if (adjust && target===book) throw Error('余额一致，无需调整')
      if (adjust && !confirm(a.name+' · '+r.date+' '+r.time+'\n'+money(book/100,a.currency)+' → '+money(target/100,a.currency)+
        '\n调整额 '+money((target-book)/100,a.currency)+'，不计入收支。补录此时之前的流水会重算调整额。')) return false
      return save(d=>{
        let rec=d.reconciliations.find(x=>x.id===old?.id)
        if (!rec) {
          rec={id:id(),account:a.id,balance:decimal(target*sign),memo:v.memo}
          d.reconciliations.push(rec)
        }
        Object.assign(rec,{date:r.date,time:r.time,present:r.present})
        if (!adjust) return
        let eq=d.accounts.find(x=>x.type==='equity' && x.kind==='余额调整' && !x.archived &&
          x.owner===a.owner && x.currency===a.currency && JSON.stringify(x.shares||{})===JSON.stringify(a.shares||{}))
        if (!eq) {
          eq={id:id(),type:'equity',kind:'余额调整',name:'余额调整 · '+a.currency,owner:a.owner,currency:a.currency,shares:a.shares}
          d.accounts.push(eq)
        }
        rec.equity=eq.id
        rec.adjustId=id()
      })
    }
    accountForm(a,'reconcile',body,apply,'仅保存对账')
    const el=document.querySelector('dialog form'), inputs=el.elements
    const notice=document.createElement('span')
    notice.className='checkDateNotice'
    notice.setAttribute('role','status')
    el.querySelector('header h2').after(notice)
    const only=el.querySelector('[type=submit]')
    only.classList.remove('primary')
    only.insertAdjacentHTML('afterend','<button type="submit" class="primary">保存并调整余额</button>')
    const adjustButton=only.nextElementSibling
    const list=el.querySelector('.checkList'), marked=new Set()
    const renderList=()=>{
      const r=point(), q=inputs.find.value.trim().toLowerCase().replaceAll(',','')
      const period=running(a,rows.filter(x=>beforeCheck(x,r))).filter(x=>x.date>=inputs.since.value)
      const shown=period.filter(x=>(x.memo+' '+x.date+' '+decimal(x.amount)).toLowerCase().includes(q))
      const count=()=>{
        const checked=period.filter(x=>marked.has(x.id))
        list.querySelector('p').textContent='已勾选 '+checked.length+' / '+period.length+' 笔 · 净变动 '+money(checked.reduce((s,x)=>s+x.amount,0)/100,a.currency)+' · 仅本次核对'
      }
      const items=list.querySelector('.checkItems')
      items.innerHTML=table(['日期','摘要','本笔变动',a.kind==='信用卡'?'入账后余额':'交易后余额'],
        shown.map((x,i)=>[
          '<input type="checkbox" aria-label="核对 '+e(x.date+' '+x.memo)+'" data-i="'+i+'" '+(marked.has(x.id)?'checked':'')+'>'+
            e(x.date)+(x.time?'<small class="postingClock">'+e(x.time)+'</small>':''),
          '<span class="historySubject">'+e(x.memo==='CATEGORY_ADJUSTMENT'?'余额调整':x.memo||'交易详情')+'</span>',
          '<span class="'+amountTone(x.amount)+'">'+money(x.amount/100,a.currency)+'</span>',
          '<b class="afterAmount">'+afterAmount(a,x.after)+'</b>'
        ]))
      items.onclick=ev=>{
        if (!ev.target.matches('input')) ev.target.closest('tbody tr')?.querySelector('input').click()
      }
      list.querySelector('.checkItems').onchange=ev=>{
        const key=shown[ev.target.dataset.i].id
        if (ev.target.checked) marked.add(key)
        else marked.delete(key)
        count()
      }
      count()
    }
    const update=()=>{
      const r=point(),old=at(r.date)
      notice.classList.toggle('past',r.date!==today)
      notice.textContent=!r.date?'请选择对账日期':(r.date===today?'今天对账':'对账日期')+' · '+r.date+
        (to!==r.date?'（页面截至 '+to+'）':'')
      only.disabled=!!old
      adjustButton.disabled=true
      adjustButton.textContent=old?'调整余额':'保存并调整余额'
      let hint='请选择今天或更早的日期'
      if (r.date && r.date<=today) {
        const book=sign*checkedCents(db,a,r)
        hint=(a.kind==='信用卡'?'已入账余额 ':'账面余额 ')+money(book/100,a.currency)
        if (inputs.balance.value.trim()) {
          try {
            const delta=cents(inputs.balance.value.trim())-book
            hint+=old?.adjustId?' · 已锁定':delta?' · 调整额 '+money(delta/100,a.currency)+' · 不计入收支':' · 余额一致'
            adjustButton.disabled=!delta || !!old?.adjustId
          } catch { hint+=' · 请填写有效金额' }
        }
      }
      el.querySelector('.checkBalance').textContent=hint
      renderList()
    }
    function loadDay(day) {
      inputs.date.value=day
      const old=at(day)
      inputs.time.value=old?.time || (day===today?localClock():'23:59:59')
      inputs.balance.value=old?decimal(sign*cents(old.balance)):''
      inputs.memo.value=old?.memo||''
      inputs.balance.readOnly=inputs.memo.readOnly=!!old
      inputs.time.readOnly=!!old?.time
      inputs.since.value=day.slice(0,8)+'01'
      marked.clear()
      update()
    }
    inputs.date.max=today
    inputs.date.onchange=()=>loadDay(inputs.date.value)
    inputs.balance.oninput=inputs.time.oninput=update
    inputs.find.oninput=inputs.since.oninput=renderList
    loadDay(draft?.date || date)
    if (draft) {
      for (const key of ['balance','memo','time','since','find']) inputs[key].value=draft[key]
      for (const key of draft.marked) marked.add(key)
      inputs.balance.dispatchEvent(new Event('input',{bubbles:true}))
      list.querySelector('.checkItems').scrollTop=draft.scroll
    } else if (!u.currentBalance && from<=date) {
      inputs.since.value=from
      renderList()
    }
  }
  let inspectBalance
  function movementSummary(a,rows,start,opening,status) {
    const byId=new Map(db.accounts.map(x=>[x.id,x]))
    const groups=new Map(), points=[]
    const label=({t,amount})=>{
      if (t.flow==='opening') return '期初入账'
      if (t.flow==='adjustment' || t.memo==='CATEGORY_ADJUSTMENT') return '余额调整'
      const others=t.lines.filter(l=>l.account!==a.id).map(l=>byId.get(l.account))
      if (others.some(x=>x.kind==='应收款')) return amount>0?'应收还款':'新增应收'
      if (others.some(x=>x.kind==='信用卡') && amount<0) return '信用卡还款'
      if (a.type==='liability' && others.some(x=>x.type==='asset')) return amount>0?'还款':'借入'
      if (t.flow==='transfer') return amount<0?'转出':'转入'
      if (t.flow==='investing') return '投资变动'
      if (others.some(x=>x.type==='expense')) return amount<0?'支出':'退款'
      if (others.some(x=>x.type==='income')) return '收入'
      if (a.type==='asset' && (t.flow==='financing' || others.some(x=>x.type==='liability'))) return amount<0?'还款':'借入'
      return amount<0?'其他减少':'其他增加'
    }
    let total=0
    for (const row of rows) {
      const name=label(row)
      const g=groups.get(name) || {name,count:0,value:0}
      g.count++
      g.value+=row.amount
      total+=row.amount
      groups.set(name,g)
      if (points.at(-1)?.date!==row.date) points.push({date:row.date,n:row.after})
    }
    const sorted=[...groups.values()].sort((x,y)=>Math.abs(y.value)-Math.abs(x.value))
    const fmt=n=>money(n/100,a.currency)
    const incoming=rows.reduce((sum,row)=>sum+Math.max(0,row.amount),0)
    const signed=n=>'<b class="'+amountTone(n)+'">'+(n>0?'+':'')+fmt(n)+'</b>'
    const bars='<details class="moveFacts"><summary title="净变动＝流入 − 流出。包含本账户的转账和余额调整。"><span>流入'+signed(incoming)+'</span><span>流出'+
      signed(total-incoming)+'</span><span>净变动'+signed(total)+'</span><span>明细</span></summary>'+
      sorted.map(g=>'<div><span>'+g.name+'</span><small>'+g.count+' 笔</small>'+signed(g.value)+'</div>').join('')+'</details>'
    if (status) return '<div class="filteredMoves">'+bars+'</div>'
    points.reverse()
    const span=(Date.parse(to)-Date.parse(start))/86400000+1
    const index=d=>(Date.parse(d)-Date.parse(start))/86400000+1
    const low=points.reduce((n,p)=>Math.min(n,p.n),opening)
    const high=points.reduce((n,p)=>Math.max(n,p.n),opening)
    const y=n=>high===low?46:8+76*(high-n)/(high-low)
    const x=i=>i*320/span
    let path='M0 '+y(opening), last=opening
    for (const p of points) {
      const i=index(p.date)
      path+=' H'+x(i-1)+' L'+x(i)+' '+y(p.n)
      last=p.n
    }
    path+=' H320'
    inspectBalance=()=>{
      const plot=document.querySelector('dialog .balancePlot')
      const svg=plot.querySelector('svg'),dot=svg.querySelector('circle')
      const caption=plot.querySelector('span'),value=plot.querySelector('b')
      svg.onpointermove=ev=>{
        const box=svg.getBoundingClientRect()
        const i=Math.max(1,Math.min(span,Math.round((ev.clientX-box.left)*span/box.width)))
        const date=new Date(Date.parse(start)+(i-1)*86400000).toISOString().slice(0,10)
        const n=points.findLast(p=>p.date<=date)?.n ?? opening
        caption.textContent=date+' 日末'
        value.textContent=fmt(n)
        dot.setAttribute('cx',x(i))
        dot.setAttribute('cy',y(n))
      }
      svg.onpointerleave=()=>{
        caption.textContent='每日余额 · '+a.currency
        value.textContent=fmt(last)
        dot.setAttribute('cx',320)
        dot.setAttribute('cy',y(last))
      }
    }
    const ticks=[]
    const tick=(i,label)=>ticks.push('<span style="left:'+100*i/span+'%">'+label+'</span>')
    tick(0,'期初')
    const tickLabel=d=>span>730?d.slice(0,4)+'年':span>90?Number(d.slice(5,7))+'月':d.slice(5)
    let prior=0
    for(let i=1;i<span;i++) {
      if (i-prior<span/6 || span-i<span/6) continue
      const d=new Date(Date.parse(start)+(i-1)*86400000).toISOString().slice(0,10)
      if (span>730?!d.endsWith('-01-01'):span>90?!d.endsWith('-01'):false) continue
      tick(i,tickLabel(d))
      prior=i
    }
    tick(span,span===1?'日末':to.slice(5))
    const chart='<div class="balancePlot"><div><small>期初 '+fmt(opening)+'</small><span>每日余额 · '+e(a.currency)+'</span><b>'+fmt(last)+'</b></div>'+
      '<svg viewBox="0 0 320 94" preserveAspectRatio="none" aria-label="期初 '+fmt(opening)+'，期末 '+fmt(last)+'">'+
      '<defs><linearGradient id="balanceFill" x2="0" y2="1"><stop stop-color="#956ace" stop-opacity=".26"/><stop offset="1" stop-color="#956ace" stop-opacity=".02"/></linearGradient></defs>'+
      '<path d="'+path+' V94 H0 Z" fill="url(#balanceFill)"/><path d="'+path+'" stroke="#8760c4" stroke-width="2.4" vector-effect="non-scaling-stroke" fill="none"/>'+
      '<circle r="4" fill="#7655b7" stroke="white" cx="320" cy="'+y(last)+'"/></svg>'+
      '<div class="ledgerAxis">'+ticks.join('')+'</div></div>'
    return '<section class="moveSummary"><div>'+bars+'</div>'+chart+'</section>'
  }
  function billReview(a,bill) {
    const fmt=n=>money(n/100,a.currency)
    const editable=!a.archived && to===today
    const status=bill.verified?'已核对':bill.checked?'交易有变动，需重新核对':bill.automatic?'系统计算':'银行账单'
    const rows=bill.rows.map(({t,date,amount},i)=>{
      const canMove=editable && !t.original && !t.settlement && !t.cardPartOf && !t.reverses && !t.balanceCheck &&
        amount<0 && t.lines.length===2 && t.lines.some(l=>db.accounts.some(x=>x.id===l.account && x.type==='expense'))
      const move=canMove?b('延至下期',()=>modal('延后入账',note(e(t.memo)+' · '+afterClose(bill.date)+' 入账。保留消费日和总欠款，重新计算账单。'),
        ()=>save(d=>{d.tx.find(x=>x.id===t.id).cardPosting={account:a.id,date:afterClose(bill.date)}}),'确认延后'),'link'):''
      const original=t.lines.length===2 && t.lines.find(l=>l.account!==a.id)
      const category=original && db.accounts.find(x=>x.id===original.account)
      const originalAmount=category && category.currency!==a.currency && ['expense','income'].includes(category.type)?
        '<small class="billOriginal">原币 '+money(-Number(original.amount),category.currency)+'</small>':''
      return [(editable?'<input type="checkbox" name="match'+i+'" aria-label="核对第'+(i+1)+'笔" '+(bill.verified?'checked':'')+'>':''),date,
        b(t.memo||'交易详情',()=>u.detail(t.id),'link'),fmt(-amount)+originalAmount,move]
    })
    const body=note((bill.from?bill.from+' 至 ':'截至 ')+bill.date+' · '+a.currency+' · '+status)+
      '<section class="billFocus"><div>上期余额 '+fmt(bill.opening)+'　期间净变动 '+fmt(-bill.rows.reduce((n,r)=>n+r.amount,0))+'</div>'+
      '<b>系统应还 '+fmt(bill.computed)+'</b><div>银行账单 '+(bill.automatic?'未核对':fmt(bill.total))+'</div></section>'+
      (rows.length?'<div class="accountHistory billReview">'+table(['核对','入账日','交易','欠款变动',''],rows)+'</div>':note('本期没有新增入账'))+
      (editable?'<div class="fields">'+f('银行账单金额','total',decimal(bill.total),'number')+
        f('还款截止日','due',bill.due,'date')+f('最低还款（选填）','minimum',bill.minimum==null?'':decimal(bill.minimum),'number')+
        '</div><output class="billProgress"></output><p class="muted">请逐笔勾选。确认后按银行金额计算本期待还，不改账本。若有差异，可在账单设置中另行录入银行金额。</p>':'')
    modal('账单对账 · '+a.name,body,editable?v=>{
      if(bill.rows.some((_,i)=>!v['match'+i]))throw Error('请核对每笔交易，未入账的消费可延至下期。')
      if(v.total==='' || cents(v.total)!==bill.computed)throw Error('银行金额与系统不符，请先核查差额，或在账单设置中保留银行金额。')
      const minimum=v.minimum===''?null:cents(v.minimum)
      if(!v.due || v.due<bill.date || minimum<0 || minimum>bill.computed)throw Error('请核对还款截止日和最低还款额')
      return save(d=>{
        const card=d.accounts.find(x=>x.id===a.id)
        const info=card.cardInfo||={}
        const item={bankCredits:bill.bankCredits,creditDate:bill.creditDate,date:bill.date,due:v.due,total:bill.computed,minimum,opening:bill.opening,
          checked:bill.rows.map(({id,date,amount})=>({id,date,amount}))}
        info.bills=[...(info.bills||[]).filter(x=>x.date!==item.date),item].sort((x,y)=>y.date.localeCompare(x.date))
      })
    }:null,'确认核对')
    if(editable){
      const progress=document.querySelector('.billProgress')
      const form=progress.form
      const update=()=>{
        const n=rows.filter((_,i)=>form.elements['match'+i].checked).length
        const amount=form.elements.total.valueAsNumber
        progress.textContent='已核对 '+n+' / '+rows.length+' 笔'+
          (Number.isFinite(amount)?' · 银行与系统差额 '+fmt(Math.round(amount*100)-bill.computed):'')
      }
      form.addEventListener('input',update)
      update()
    }
  }
  function assignPayment(a,p,history) {
    const {t,n,refund}=p
    const choices=[['auto',refund?'默认 · 仅冲减卡账':'自动 · 归入最近已出账账单'],['','仅冲减卡账，不抵本期待还'],
      ...history.filter(x=>x.date<t.date).map(x=>[x.date,x.date+' 账单'])]
    const current=a.cardInfo?.paymentLinks?.find(x=>x.tx===t.id)
    modal(refund?'关联退款':'关联还款',note(t.date+' · '+e(t.memo)+' · '+money(n/100,a.currency))+
      f('抵扣账单','bill',current?.date??'auto','select',choices)+note('只调整这笔交易的账单归属，交易金额与卡账余额保持不变。'),
      v=>save(d=>{
        const card=d.accounts.find(x=>x.id===a.id)
        const info=card.cardInfo||={bills:[]}
        info.paymentLinks=(info.paymentLinks||[]).filter(x=>x.tx!==t.id)
        if(v.bill!=='auto')info.paymentLinks.push({tx:t.id,date:v.bill})
      }),'保存关联')
  }
  function faceEditor(a){
    const saved=a.type==='asset'?a.debitFace:a.cardInfo?.face
    let custom=saved?.startsWith('data:')?saved:''
    const choices=[['','自动匹配'],['logo','银行图标'],...(a.type==='asset'?debitChoices:faceChoices),['upload','自定义图片']]
    const html='<div class="wide facePicker"><div class="facePreview"></div>'+
      f('账户卡面','face',custom?'upload':saved||'','select',choices)+
      '<label hidden>上传无个人信息的卡面<input type="file" accept="image/png,image/jpeg,image/webp"></label>'+
      '<small role="status"></small></div>'
    function connect(){
      const picker=document.querySelector('dialog .facePicker')
      const choice=picker.querySelector('select'), file=picker.querySelector('input')
      const message=picker.querySelector('small')
      function preview(){
        const upload=choice.value==='upload'
        file.parentElement.hidden=!upload
        picker.querySelector('.facePreview').innerHTML=cardFace(a,upload?custom||'logo':choice.value)||institutionBadge(institution(a),a)
      }
      choice.onchange=()=>{message.textContent='';preview()}
      file.onchange=async()=>{
        const image=file.files[0]
        if(!image)return
        file.value=''
        const submit=file.form.querySelector('[type=submit]')
        submit.disabled=picker.inert=true
        custom=''
        message.textContent=''
        try{
          if(image.size>8388608 || !['image/png','image/jpeg','image/webp'].includes(image.type))
            throw Error('请选择 8 MB 以内的 PNG、JPEG 或 WebP 图片')
          const bitmap=await createImageBitmap(image)
          const canvas=document.createElement('canvas')
          canvas.width=384
          canvas.height=242
          const ctx=canvas.getContext('2d')
          ctx.fillStyle='white'
          ctx.fillRect(0,0,384,242)
          const scale=Math.min(384/bitmap.width,242/bitmap.height)
          const w=bitmap.width*scale,h=bitmap.height*scale
          ctx.drawImage(bitmap,(384-w)/2,(242-h)/2,w,h)
          bitmap.close()
          custom=canvas.toDataURL('image/jpeg',0.85)
        }catch(error){
          message.textContent=error.name==='Error'?error.message:'无法读取这张图片，请重新选择'
        }finally{
          submit.disabled=picker.inert=false
          preview()
        }
      }
      preview()
    }
    return {html,connect,read:v=>{
      const face=v.face==='upload'?custom:v.face
      if(v.face==='upload' && !face)throw Error('请先选择卡面图片')
      return face
    }}
  }
  function loanStatement(a) {
    const current=cardBill(db,a,today)
    const fieldDate=(key,label,value)=>f(label,key,value||'','date')
    modal('贷款账单 · '+a.name,'<div class="fields">'+
      fieldDate('start','账期开始',current?.start)+fieldDate('date','出账日期',current?.date)+
      fieldDate('due','还款截止日',current?.due)+
      f('账单应还（含利息）','total',current?decimal(current.total):'','number')+
      (a.loanPlan?f('银行本金（可选，利息按差额计算）','principal',current?.principal!=null?decimal(current.principal):'','number'):'')+'</div>'+
      note('按出账日期保存银行账单。关联还款抵减应还，不修改本金或交易。'),v=>{
        const total=cents(v.total)
        if(!v.start||!v.date||v.start>v.date||v.date>today||!v.due||v.due<v.date||!v.total||total<0)throw Error('请核对账期、到期日与金额')
        return save(d=>{
          const card=d.accounts.find(x=>x.id===a.id)
          const info=card.cardInfo||={bills:[]}
          const bill=info.bills.find(x=>x.date.slice(0,7)===v.date.slice(0,7))
          if(bill && bill.date!==v.date)throw Error('该月已有账单，请核对出账日期')
          const cycle=card.loanPlan?.rows.find(r=>r.date.slice(0,7)===v.date.slice(0,7))
          const split={}
          if(cycle){
            const principal=v.principal?cents(v.principal):bill?.principal
            if(principal!=null){
              if(principal<0||principal>total)throw Error('请核对银行本金')
              split.principal=principal
              split.interest=total-principal
            }
            for(const item of d.settings.filter(s=>s.id.startsWith('scheduled-')).flatMap(s=>s.items)){
              const key=item.id===cycle.principalId?'principal':item.id===cycle.interestId?'interest':''
              if(!key||d.tx.some(t=>t.source===item.id))continue
              item.date=v.date
              item.loanDue=v.due
              if(split[key]!=null)item.amount=-split[key]/100
            }
          }
          info.bills=[...info.bills.filter(x=>x!==bill),{...bill,...split,start:v.start,date:v.date,due:v.due,total,minimum:cycle?total:bill?.minimum??null}].sort((x,y)=>y.date.localeCompare(x.date))
        })
      })
  }
  function setupCard(a,statement) {
    const info=a.cardInfo||{bills:[]}
    const banks=db.accounts.filter(x=>a.owner && x.owner===a.owner && isCash(x) && x.currency===a.currency && availableForPlan(x,accountLayout(db)))
    const amount=n=>n==null?'':decimal(n)
    const display=cardUsage(db,a,today,pairs)
    const bankOptions=[['','未设置'],...banks.map(x=>[x.id,x.name])]
    const art=faceEditor(a)
    modal('信用卡设置 · '+a.name,art.html+'<div class="fields">'+
      f('发卡机构','issuer',info.issuer||'')+f('账户备注','accountNote',accountMemo(a))+
      f('总额度 · '+a.currency,'limit',amount(display.limit),'number')+f('共享额度组名（同币种同持有人）','pool',info.pool||'')+
      monthDay('每月账单日','statementDay',a.statementDay)+monthDay('每月还款日','repayDay',a.repayDay)+
      f('账单周期（月）','cycle',a.billingMonths||1,'number')+
      f('还款账户','bank',info.bank||'','select',bankOptions)+
      f('自动还款预测','auto',info.auto||'','select',[['','关闭'],['full','还清账单'],['minimum','最低还款']])+
      '</div><p class="muted">设置账单日和还款日后按实际入账日自动出账。多月周期需录入一期银行账单作为起点。仅预测，不扣款。最低还款额以银行为准。</p>'+
      '<h3>银行账单覆盖 · 选填</h3><div class="fields">'+
      f('出账日期','date',statement?.date||'','date')+f('还款截止日','due',statement?.due||'','date')+
      f('账单应还','total',amount(statement?.total),'number')+f('最低还款','minimum',amount(statement?.minimum),'number')+
      f('银行已抵扣退款合计（含已关联）','credits',amount(statement?.bankCredits),'number')+'</div>'+
      note('相同出账日期更新原账单。已还按账单日之后的还款交易计算。'),
      v=>{
        const face=art.read(v)
        const pool=v.pool.trim(),limit=v.limit===''?null:cents(v.limit),cycle=Number(v.cycle)
        if(limit!==null && limit<=0 || !Number.isInteger(cycle)||cycle<1)throw Error('额度须为正数，周期须为正整数')
        if(pool && (!a.owner || db.accounts.some(x=>x!==a && !x.archived && x.currency===a.currency && x.owner===a.owner &&
          x.cardInfo?.pool===pool && x.cardInfo.limit!=null && limit!=null && x.cardInfo.limit!==limit)))throw Error('请核对共享组持有人及额度')
        let bills=(info.bills||[]).slice()
        if(v.date||v.due||v.total||v.minimum||v.credits){
          if(!v.date||v.date>today||!v.due||v.due<v.date||v.total==='')throw Error('请核对出账日期、截止日及应还金额')
          if(statement && v.date!==statement.date)throw Error('编辑账单时请保持出账日期')
          const total=cents(v.total),minimum=v.minimum===''?null:cents(v.minimum)
          const bankCredits=v.credits===''?0:cents(v.credits)
          if(total<0||minimum<0||minimum>total||bankCredits<0||bankCredits>total)throw Error('请核对账单金额')
          bills=[...bills.filter(x=>x.date!==v.date),{date:v.date,due:v.due,total,minimum,bankCredits,creditDate:bankCredits===statement?.bankCredits?statement.creditDate:today}].sort((x,y)=>y.date.localeCompare(x.date))
        }
        if(v.auto && (!v.bank || (!bills.length && (!+v.statementDay || !+v.repayDay || cycle!==1))))throw Error('请选择还款账户并设置账单日和还款日，多月周期需先录入一期账单')
        return save(d=>{
          const card=d.accounts.find(x=>x.id===a.id)
          card.accountNote=v.accountNote.trim()
          card.cardInfo={...info,issuer:v.issuer.trim(),last:card.accountNote?(info.last||''):'',pool,limit,bank:v.bank,auto:v.auto,bills}
          if(face)card.cardInfo.face=face
          else delete card.cardInfo.face
          card.statementDay=+v.statementDay||null
          card.repayDay=+v.repayDay||null
          card.billingMonths=cycle
          if(bills.length) card.nextDue=bills[0].due
        })
      })
    art.connect()
  }
  function revisePurchase(t,a,left,n) {
    const amount=p=>p.lines.find(l=>l.account===a.id).amount
    const total=left[0].parts
    modal('修订剩余分期 · '+t.memo,'<div class="fields">'+
      f('排期方式','scheduleMode','monthly','select',[['monthly','每月等额'],['exact','逐期指定']])+
      f('剩余期数','count',left.length,'number')+
      f('剩余本金 · '+a.currency,'principal',decimal(n),'number')+
      f('其中从卡账转回（选填）','moved','','number')+
      '</div><div class="fields" id="repaymentDates"></div>'+
      note('保留已入账交易。转回部分不改变总欠款，其余差额今天计入本金，不重复计算消费。'),
      v=>save(d=>reviseParts(d,t.id,today,v,id)),'保存修订')
    const box=document.getElementById('repaymentDates')
    const {scheduleMode,count}=box.closest('form').elements
    count.min=1
    count.max=total
    count.step=1
    function dates(){
      const num=Number(count.value)
      box.innerHTML=scheduleMode.value==='monthly'?
        f('下次入账日','next',left[0].date,'date')+f('每期本金（末期补差）','regular',amount(left[0]),'number'):
        Number.isInteger(num) && num>0 && num<=total?Array.from({length:num},(_,i)=>{
          const p=left.find(x=>x.part===total-num+i+1)
          const label='第 '+(total-num+i+1)+' 期'
          return f(label+'入账日','due'+i,p?.date||'','date')+f(label+'本金','amount'+i,p?amount(p):'','number')
        }).join(''):''
    }
    scheduleMode.onchange=count.onchange=dates
    dates()
  }
  function purchaseList(a,collect=false) {
    const fmt=n=>money(n/100,a.currency)
    const rows=[]
    let matched=0
    const parts=db.tx.filter(t=>t.cardPartOf)
    for(const t of db.tx.filter(t=>t.date<=to && t.cardPlan && t.lines.some(l=>l.account===a.id))){
      const series=parts.filter(p=>p.cardPartOf===t.id && p.lines.some(l=>l.account===a.id)).sort((x,y)=>x.date.localeCompare(y.date))
      const left=series.filter(p=>!p.revision && p.date>to)
      const n=[t,...series.filter(p=>p.date<=to)].reduce((s,p)=>s-p.lines.reduce((v,l)=>v+(l.account===a.id?cents(l.amount):0),0),0)
      matched+=n
      if(collect){
        const label=e(t.memo||'分期消费')
        const link=b('',()=>u.openLedger(t.cardPlan,'分期',t.id),'link partPurchase')
        rows.push({n,html:link.replace('</button>',()=>'<span>'+label+'</span><small>'+(series.length?'剩余 '+left.length+' / '+(series.find(p=>!p.revision)?.parts||series.length)+' 期':'期数待核对')+'</small><b>'+listAmount(u,-n,a.currency)+'</b></button>')})
        continue
      }
      rows.push({n,html:'<details class="purchaseItem"><summary><span>'+e(t.memo||'分期消费')+'</span><small>剩余 '+left.length+' / '+(series.find(p=>!p.revision)?.parts||series.length)+' 期</small><b>'+fmt(n)+'</b></summary>'+
        b(t.remainingOnly?'查看本金确认记录':'查看原消费',()=>u.detail(t.id),'link')+
        (to===today && left.length?b('修订剩余分期',()=>revisePurchase(t,a,left,n),'link'):'')+
        series.map(p=>'<div>'+b(p.revision?p.date+' · 本金修订 · '+fmt(-cents(p.lines.find(l=>l.account===a.id).amount)):p.date+(p.date>to?' · 第 '+p.part+' 期 · ':' · ')+fmt(cents(p.lines.find(l=>l.account===a.id).amount))+(p.date>to?' 预计转入':' 已转入'),()=>u.detail(p.id),'link')+'</div>').join('')+'</details>'})
    }
    const rest=cents(nativeBalance(db,a.id,to))-matched
    if(collect) return {rows,rest}
    return '<div class="purchaseRows">'+rows.filter(x=>x.n).map(x=>x.html).join('')+
      (rest?b('待核对本金 · '+fmt(rest),()=>history(a),'link'):'')+
      (rows.some(x=>!x.n)?'<details><summary>已全部转入卡账</summary>'+rows.filter(x=>!x.n).map(x=>x.html).join('')+'</details>':'')+'</div>'
  }
  function repaymentLabel({due,left}) {
    if(!due)return '未设置还款日'
    const date=due.slice(5).replace('-','/')
    if(!left)return '还款日 '+date
    return date+(due<to?' 已逾期':'前还款')
  }
  function billPeriod({from,date}) {
    const full=!from || from.slice(0,4)!==date.slice(0,4) || date.slice(0,4)!==to.slice(0,4)
    const format=d=>(full?d:d.slice(5)).replaceAll('-','/')
    const range=from?format(from)+'–'+format(date):'截至 '+format(date)
    return '<span class="billPeriod">（'+e(range)+'）</span>'
  }
  function nextAmounts(a,bill) {
    const projected=bill.nextCycle
    const fmt=n=>money(n/100,a.currency)
    return '下期累计'+(bill.cycleBalance>0?'（溢存款）':'')+' '+colored(a,-bill.cycleBalance/100,a.currency)+
      ' · 预计下期待还 '+(projected?.due!=null?fmt(projected.due):'待核实')
  }
  function dueAmounts(a,bill,compact=false) {
    const fmt=n=>money(n/100,a.currency)
    const total=fmt(bill.total)
    const settled=compact && bill.total>0 && bill.left===0
    return '<span class="dueAmounts" title="剩余待还 / 本期账单总额"><strong>'+fmt(bill.left)+'</strong> / '+
      (settled?'<s aria-label="已还清，账单总额 '+e(total)+'">'+total+'</s>':total)+'</span>'
  }
  function missingBill(a) {
    const label=!a.statementDay?'设置账单日':a.billingMonths>1?'录入首期账单':'查看账单设置'
    return !a.archived && to===today?b(label,()=>setupCard(a),'link setupCycle'):'暂无本期账单'
  }
  function cardSummary(a,facts,original) {
    const profile=a.cardInfo||{bills:[]}
    const usage=cardUsage(db,a,to,pairs),history=statementHistory(db,a,to),bill=history[0]
    const fmt=n=>n==null?'未设置':money(n/100,a.currency)
    const payments=(bill?.payments||cardPayments(db,a,'',to)).slice().reverse()
    const editable=!a.archived && to===today
    const state=x=>x.verified?'已核对':x.checked?'需重新核对':x.automatic?'系统计算':'银行账单'
    const split=bill?.split
    const posted=split?.posted??cents(postedBalance(db,a,to))
    const advanced=split?.principal||0
    const pending=Math.round(original*100)-posted-advanced
    const principal=db.accounts.filter(x=>x.principalFor===a.id && !x.archived)
    const reminders=to===today?reviewShopping(db,today).filter(p=>p.card?.id===a.id):[]
    const unpaid=advanced+principal.reduce((s,x)=>s+cents(nativeBalance(db,x.id,to)),0)
    const actions=(bill?b(editable?'账单对账':'查看账单',()=>billReview(a,bill),'link'):'')+
      (editable?b('记还款',()=>u.edit({date:today,entryAccount:a.id},'cardPayment'),'link'):'')+
      b('全部交易 ›',()=>u.openLedger(a.id),'link')
    return '<section class="billFocus"><div class="spread"><strong>本期待还'+(bill?billPeriod(bill):'')+' · '+a.currency+(bill?.automatic?' · 预计':'')+'</strong><span>'+
      (bill?repaymentLabel(bill):'')+'</span></div>'+
      (bill?dueAmounts(a,bill):missingBill(a))+
      (bill?'<div>'+nextAmounts(a,bill)+(!advanced && bill.nextCycle?.principal?'（含下期分期本金 '+fmt(bill.nextCycle.principal)+'）':'')+'</div>':'')+
      (bill?'<div>'+state(bill)+(bill.left?'':bill.total?' · 本期已还清':' · 本期无需还款')+'</div>'+
        '<div>上期余额 '+fmt(bill.opening)+' · 本期新增 '+fmt(bill.rows.reduce((n,r)=>n+Math.max(0,-r.amount),0))+
        ' · 本期还款及其他抵减 '+fmt(bill.rows.reduce((n,r)=>n+Math.max(0,r.amount),0))+'</div>'+
        '<div>账单金额 '+fmt(bill.total)+' − 已还 '+fmt(bill.paid)+' − 已抵扣退款 '+fmt(bill.credits)+' · 最低还款 '+fmt(bill.minimum)+'</div>'+
        (bill.computed!==bill.total?'<div>银行与系统差额 '+fmt(bill.total-bill.computed)+' · 请核对</div>':''):'')+
      (bill?.left&&!bill.due?'<p class="muted">还款日未设置，请在账单中补充。</p>':'')+
      (bill?.left&&profile.auto==='minimum'&&bill.minimum==null?'<p class="muted">请补充最低还款额，以便预测扣款。</p>':'')+
      (split?.review?'<p class="muted">'+e(split.review)+(advanced?'。系统本金 '+fmt(unpaid-advanced)+' + 卡账暂含 '+fmt(advanced):'。预计还款含已记待处理 '+fmt(pending))+'</p>':'')+
      (split?.offset?'<p class="muted">已按对账记录抵销待入账及等额溢存 '+fmt(split.offset)+'</p>':'')+
      '<div class="row">'+actions+'</div></section>'+
      facts([[posted+pending+unpaid<0?'溢存款（扣除分期后）':'总欠款（含分期）',fmt(Math.abs(posted+pending+unpaid))],['剩余分期本金',fmt(unpaid)]])+
      '<h3>信用卡 · '+a.currency+'</h3>'+facts([
      ['发卡机构',profile.issuer||institution(a)?.[1]||'未设置'],
      [profile.pool?'共享额度 · '+e(profile.pool):'总额度',fmt(usage.limit)],['估算已用（含分期）',fmt(usage.used)],
      ['估算可用',usage.limit?fmt(Math.max(0,usage.limit-usage.used)):'未设置'],['使用率',usage.limit?(usage.used/usage.limit*100).toFixed(1)+'%':'未设置'],
      ['已入账余额',signed(a,posted/100,a.currency)],['待入账',signed(a,pending/100,a.currency)],

      ['还款账户',db.accounts.find(x=>x.id===profile.bank)?.name||'未设置'],['自动还款预测',profile.auto==='full'?'还清账单':profile.auto==='minimum'?'最低还款':'关闭']])+
      (!a.archived && to===today?b('额度与账单设置',()=>setupCard(a),'link'):'')+
      '<p class="muted">按原币全额估算，退款与银行调整请核对账单。只预测，不扣款。</p>'+
      principal.map(x=>'<h3>'+(advanced?'系统分期计划':'分期未入账')+' · '+fmt(cents(nativeBalance(db,x.id,to)))+'</h3>'+purchaseList(x)).join('')+
      (reminders.length?'<h3>分期待核对 · 未另加负债</h3>'+reminders.map(p=>'<p>'+e(p.f.memo||p.f.sub)+' · '+
        fmt(p.future.reduce((s,t)=>s-cents(t.amount),0))+' · '+e(p.reason||'请在分期购物卡片中检查')+'</p>').join(''):'')+
      '<details class="cycleList"><summary>历期账单 · '+history.length+'</summary>'+history.map(x=>
        '<div class="spread">'+b(x.date+' · '+fmt(x.total)+' · '+state(x),()=>billReview(a,x),'link')+
        '<small>'+(x.left?(x===bill?'本期待还 ':'该期余额 ')+fmt(x.left):x.total?'已还清':'无需还款')+'</small>'+(editable?b('调整',()=>setupCard(a,x),'link'):'')+'</div>').join('')+'</details>'+
      '<details class="cycleList"><summary>还款与退款关联 · '+payments.length+'</summary>'+payments.map(p=>
        '<div class="spread">'+b(p.t.date+' · '+(p.t.memo||'交易')+' · '+fmt(p.n),()=>u.detail(p.t.id),'link')+
        '<small>'+(p.assigned?e(p.assigned)+' 账单':'仅冲减卡账')+'</small>'+(editable && bill?b('调整关联',()=>assignPayment(a,p,history),'link'):'')+'</div>').join('')+'</details>'
  }
  function history(a, tab='period', status='') {
    const limit=u.ledgerLimit || to
    const periodAt=step=>u.ledgerPeriod(limit,to,step)
    const selected=u.desktop && !u.projected && periodAt(0)
    const start=selected?selected.from:from
    const jump=p=>accounts({...u,from:p.from,to:p.to,ledgerLimit:limit,accountReport:null},{id:a.id,tab,status})
    if (selected && selected.to!==to) return jump(selected)
    const legacy=legacyByCard.get(a.id)
    const linked=legacy && new Set(db.tx.filter(t=>t.settlement && t.date<=to && t.lines.some(l=>l.account===legacy)).map(t=>t.settlement))
    const pending=t=>isPending(t,to) || (legacy && t.lines.some(l=>l.account===legacy) &&
      !linked.has(t.source||t.original?.id) && !linked.has(t.peer||t.counterpart?.id))
    const accountRows = legacy ? db.tx.filter(t=>t.lines.some(l=>l.account===a.id || l.account===legacy) &&
      !(t.settlement && t.lines.some(l=>l.account===legacy))) : records(a)
    const delta=t=>t.lines.reduce((n,l)=>l.account===a.id || (legacy && l.account===legacy)?n+cents(l.amount):n,0)*
      (['asset','expense'].includes(a.type) || (u.desktop && a.type==='liability')?1:-1)
    const entries=accountRows.map(t=>({t,id:t.id,date:t.date,time:clockOf(t),amount:delta(t)}))
    const ordered=u.desktop?running(a,entries):entries.sort((x,y)=>y.date.localeCompare(x.date))
    const movements=ordered
      .filter(({t})=>!status || Boolean(pending(t))===(status==='pending'))
      .filter(({date})=>date<=to && date>=start)
    const hasLoans = a.kind==='应付款' && accountRows.some(t=>t.date<=to && u.loanLabel?.(t.original))
    const group = accountLayout(db,u.desktop)
    const fields = [
      ...(u.desktop?[['名称',profileName(a)],['主币种',a.currency]]:[]),
      ['账户类型',types[a.type]+' · '+a.kind],['所属分组',displayGroupName(a,group.groups.find(g=>g.key===groupKey(a,group)),u.desktop)],
      ['持有人',ownership(a)],['账户币种',!u.desktop && a.currency],
      ['计入可用现金',a.type==='asset' && (availableForPlan(a,group)?'是':'否')],
      ['账单日',a.statementDay && '每 '+(a.billingMonths||1)+' 个月 '+a.statementDay+' 日'],
      ['还款日',a.repayDay && '每月 '+a.repayDay+' 日'],['下次到期',a.kind==='信用卡' && u.desktop?cardBill(db,a,to)?.due||a.nextDue:a.nextDue],
      ['状态',a.archived?'已归档':'使用中']
    ]
    const header = u.desktop ? accountHeader(a,tab,status) +
      (hasLoans?'<p class="loanNote">此账户同时记录普通应付款和分期贷款本金。偿还本金会减少应付款，利息单独计入支出。</p>':'') : ''
    const actions = a.clearingFor ? note('系统按待收付款自动管理此账户。请在对应流水中确认实际收付。')
      : managed(a) ? buttons(a) : b(isFund(a)?'编辑账户':'编辑科目',()=>edit(a),'primary')+archiveButton(a)
    const initial=ordered.filter(row=>row.date<=to && row.t.flow==='opening' && row.t.lines.some(l=>l.account===a.id))
    const facts=items=>'<dl class="accountFacts">'+items.filter(([,v])=>v).map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+e(v)+'</dd></div>').join('')+'</dl>'
    const bills=fields.filter(([key,v])=>v && ['账单日','还款日','下次到期'].includes(key))
    const basic=fields.filter(item=>!bills.includes(item) && !['名称','主币种','账户币种'].includes(item[0]))
    const info = (u.desktop?'<div class="accountSections">'+(tab==='info' && a.kind==='信用卡' && !loanCard(a)?cardSummary(a,facts,nativeBalance(db,a.id,to)+(legacy?nativeBalance(db,legacy,to):0)):'')+'<h3>基本资料</h3>'+facts([
      ['名称',profileName(a)],['主币种',a.currency],...basic,
      ['初始余额',initial.length?money(initial.reduce((sum,row)=>sum+row.amount,0)/100,a.currency):'未记录']
    ])+(tab==='info' && loanCard(a) && to===today && !a.archived?b('贷款账单',()=>loanStatement(a),'link'):'')+(bills.length?'<h3>账单与还款</h3>'+facts(bills):'')+
      (tab==='info' && !u.projected && !u.hideBalances && isFund(a)?'<h3>对账记录</h3>'+reconciliationTable(a.id,legacy,limit):'')+'</div>':facts(fields))+
      '<div class="profileActions">'+actions+'</div>'
    const chartStart=start
    const opening=ordered.find(row=>row.date<chartStart)?.after || 0
    const showChart=u.desktop && tab!=='info' && isFund(a) && start<=to
    const range = (start===to?e(to):e(start)+' 至 '+e(to))+' · '+movements.length+' 笔'+(u.desktop?'':' · '+e(a.currency))
    const nav=(label,target)=>b(label,()=>jump(target),'periodStep').replace('<button',target?'<button':'<button disabled')
    const filter = u.desktop ? '<div class="historyRange row">'+
      (selected?nav('上一期',periodAt(-1))+nav('本期',to===limit?null:u.ledgerPeriod(limit,limit,0))+nav('下一期',periodAt(1)):'')+
      '<small>'+range+'</small>'+b('全部交易 ›',()=>u.openLedger(a.id),'link allAccountRows')+
      (isFund(a) && !managed(a) && !u.projected?b('对账',()=>reconcile(a),'link ledgerCheck'):'')+
      entryButton(a,tab,status)+'</div>' : note(range)
    modal(
      profileName(a) + (status==='pending'?' · 待入账':u.desktop ? '' : ' · 账户流水'),
      header + (tab==='info' ? info : filter +
        (showChart?movementSummary(a,movements,chartStart,opening,status):'')+
        '<div class="accountHistory ledgerRows">' +
        table(
          ['日期', '摘要', '本笔变动', u.desktop?'交易后余额':''],
          movements.map(({t,amount:change,after}) => {
            return [
              e(t.date)+(u.desktop && clockOf(t)?'<small class="postingClock">'+clockOf(t)+'</small>':''),
              (u.desktop?b(t.memo==='CATEGORY_ADJUSTMENT'?'余额调整':t.memo || '交易详情',()=>u.detail(t.id),'link historySubject'):e(t.memo)) + (u.desktop && pending(t)?'<small class="loanTag">待入账</small>':'') + (u.desktop && u.loanLabel?.(t.original) ? '<small class="loanTag">'+u.loanLabel(t.original)+'</small>' : ''),
              u.desktop?colored(a,a.type==='liability'?-change/100:change/100,a.currency,true):(change > 0 ? '+' : '') + money(change / 100, a.currency),
              u.desktop?'<b class="afterAmount">'+afterAmount(a,after)+'</b>':b('查看', () => u.detail(t.id), 'link'),
            ]
          }),
        ) +
        '</div>'),
    )
    if (showChart && !status) {
      inspectBalance()
      inspectBalance=null
    }
  }
  function rate(x = {}) {
    form(
      '汇率 · 1 USD 对应 CNY',
      f('生效日期', 'date', x.date || today, 'date') +
        f('人民币汇率', 'rate', x.rate || '') +
        `<div class="wide">${note('用于报表折算和未指定汇率的交易。修改历史汇率可能影响折算结果。')}</div>`,
      (v) => {
        if (db.rates.some((a) => a.date === v.date && a.id !== x.id))
          throw Error('该日期已有汇率，请编辑原条目')
        save((d) => {
          const next = { id: x.id || id(), date: v.date, rate: v.rate.trim() }
          if (x.id)
            Object.assign(
              d.rates.find((a) => a.id === x.id),
              next,
            )
          else d.rates.push(next)
        })
      },
    )
  }
  const removeEntry = (col, x) =>
    b(
      '移除',
      () =>
        modal(
          '移除记录',
          note(`确认移除 ${e(x.date)} 的${col === 'rates' ? '汇率' : '对账记录'}？${x.adjustId?"同时移除关联调整并重算后续余额。":""}`),
          () =>
            save((d) => {
              if (x.adjustId) d.tx=d.tx.filter(t=>t.id!==x.adjustId)
              d[col] = d[col].filter((q) => q.id !== x.id)
              if (col === 'rates') report(d, { from, to, currency, member })
            }),
          '移除',
        ),
      'danger',
    )
  const visible = db.accounts.filter((a) => !u.excludedAssets?.has(a.id) && (!member || a.owner === member || a.shares?.[member]))
  const periodMode = u.desktop && !u.currentBalance
  const historicalSnapshot = u.desktop && u.currentBalance && to<today
  const projectedSnapshot = u.projected && u.currentBalance
  const tomorrow = u.projected && new Date(Date.parse(today)+86400000).toISOString().slice(0,10)
  const projectedOpening = u.projected && from>tomorrow
  // A comparison starting at today's actual close includes unconfirmed receipts/payments in the change.
  const includeToday = projectedSnapshot || (u.projected && from===tomorrow)
  const inPeriod = t=>t.date<=to && ((projectedSnapshot ? t.date>today : t.date>=from) ||
    (includeToday && t.date===today && t.projected))
  const active = new Set(db.tx.filter(inPeriod).flatMap(t=>t.lines.map(l=>l.account)))
  const displayMoney = (amount,code) => money(amount/100,code).replace('$','US$$')
  const markedBalance = a => view.shares.get(a) ?? shareCents(a,member,cents(nativeBalance(db,a.id,to)))
  const tracked = a => u.desktop && ['应收款','应付款'].includes(a.kind)
  const changeLabel = u.projected ? '预计变动' : '期间变动'
  const startLabel = projectedOpening ? '预计期初余额' : '期初余额'
  function changeDetail(items,total) {
    const accounts=new Map(db.accounts.map(a=>[a.id,a]))
    const selected=new Set(items.map(a=>a.id))
    const loanRows=new Map()
    for(const a of items) {
      const loan=view.loans.get(a)
      if(loan) {
        if(!loanRows.has(loan.account)) loanRows.set(loan.account,new Map())
        for(const t of loan.rows) loanRows.get(loan.account).set(t,a)
      }
    }
    const journal=new Map(r.journal.map(x=>[x.id,x.amounts]))
    const exchange=currencyConverter(db)
    const groups=new Map()
    const add=(key,n)=>groups.set(key,(groups.get(key)||0)+n)
    function category(a,t,n,others) {
      const positive=n>0
      const kind=a.kind
      if(groupKey(a,view.layout)==='asset0') return positive?'流入':'流出'
      if(t.flow==='opening') return '期初入账'
      if(t.flow==='adjustment' || t.memo==='CATEGORY_ADJUSTMENT') return '余额调整'
      if(kind==='应收款') return positive?'新增应收':'收回'
      if(kind==='应付款') return positive?'偿还':'新增应付'
      if(kind==='分期未还本金') return positive?'偿还本金':'新增分期'
      if(groupIndex(a)===1 && a.type==='liability') return positive?'偿还本金':'新增借款'
      if(kind==='信用卡' || kind==='待入账') {
        if(others.some(x=>x.type==='expense')) return positive?'退款':'消费'
        if(positive && others.some(isCash)) return '还款'
        if(positive && others.some(x=>x.type==='income')) return '奖励及返现'
        return positive?'其他增加':'其他减少'
      }
      if(groupKey(a,view.layout)==='asset1' || isBroker(db,a) || a.broker) {
        if(t.trade && others.some(x=>x.type==='asset')) return isBroker(db,a)?(positive?'卖出回款':'买入付款'):(positive?'买入持仓':'卖出成本')
        if(t.trade || others.some(x=>['资本利得','投资收益','股息','分红','投资费用','重估','利息'].includes(x.kind))) return '投资盈亏'
        return positive?'资金转入':'资金转出'
      }
      if(a.type==='asset' && groupIndex(a)===2) {
        if(others.some(x=>x.kind==='折旧')) return '折旧'
        if(others.some(x=>x.kind==='重估')) return '重估'
      }
      return positive?'增加':'减少'
    }
    // Cash uses the closing quote as before. Other categories use the posted journal amounts.
    const cash=items.length && items.every(a=>groupKey(a,view.layout)==='asset0')
    if(cash) {add('流入',0);add('流出',0)}
    for(const t of db.tx) {
      if(!inPeriod(t)) continue
      let net=0,first,share
      const others=[]
      for(const [i,line] of t.lines.entries()) {
        const id=pairs.get(line.account) || line.account
        const a=accounts.get(id)
        const principal=view.principal.get(id)?.has(t)
        const item=principal?loanRows.get(id)?.get(t):selected.has(id)?a:null
        if(!item) {
          others.push(a)
          continue
        }
        first ||= item
        const part=shareCents(a,member,100000000)
        share=share===undefined?part:share===part?part:null
        net+=cash?shareCents(a,member,cents(exchange(line.amount,a.currency,currency,to))):cents(journal.get(t.id)[i])
      }
      if(!net || (!others.length && share!==null && t.flow==='transfer')) continue
      add(category(first,t,net,others),net)
    }
    const difference=total-[...groups.values()].reduce((n,v)=>n+v,0)
    if(difference) add('汇率及其他影响',difference)
    const term=(label,n,op)=>'<span><small>'+label+'</small>'+op+money(Math.abs(n)/100,currency)+'</span>'
    const parts=[...groups].map(([label,n],i)=>term(label,n,n<0 || label==='流出'?'− ':i?'+ ':''))
    return '<div class="cashEquation">'+parts.join('')+term('净变动',total,(parts.length?'= ':'')+(total<0?'− ':''))+'</div>'+
      (difference?note('汇率及其他影响是期末与期初的余额之差扣除以上变动后的金额，可能包含汇率变化和舍入差异。'):'')
  }
  function netButton(items,total) {
    return b(prefix+(total>0?'+':'')+money(total/100 || 0,currency),event=>{
      event.preventDefault()
      modal('期间变动',note(from+' 至 '+to+' · '+currency)+changeDetail(items,total))
    },'link cashNet'+amountTone(total)).replace('<button','<button aria-haspopup="dialog" title="查看期间变动明细"')
  }
  // Reconstruct opening amounts from the same rounded reporting-currency values used at closing.
  function periodCells(a,closing,delta,original='',header=false,items=[a],actions=null) {
    const start = (cents(closing)-cents(delta))/100
    const cell = (cls,label,amount,detail='',expected=u.projected,change=false)=>'<span class="'+cls+owed(a,amount)+estimateClass(expected)+'">'+
      (header?'<small>'+label+'</small>':'')+prefix+signed(a,amount,currency,change)+detail+'</span>'
    let change=items.length?cell('bankDelta',changeLabel,delta,'',u.projected,true):
      cell('bankDelta',changeLabel,delta)
    if(items.length && !u.hideBalances && !u.projected) {
      const net=netButton(items,cents(delta)*(a.type==='liability'?-1:1))
      if(actions) actions.push(net)
      change='<span class="bankDelta">'+(header?'<small>期间变动</small>':'')+(actions?'':net)+'</span>'
    }
    return cell('bankStart',startLabel,start,'',projectedOpening)+change+
      cell('bankValue'+(header?' groupBalance':''),balanceLabel(u),closing,original)
  }
  const countMark=n=>'<span class="accountCount" aria-label="'+n+' 个账户">'+n+'</span>'
  const codes=items=>[...new Set(items.map(a=>a.currency))].join(' / ')
  function periodSummary(name,info,items,group,count=false,action='') {
    const sum = key=>items.reduce((s,a)=>s+(a.type===group.type?1:-1)*cents(view.report[key][a.id]),0)/100
    return '<span class="periodName">'+e(name)+(count?countMark(items.length):'')+action+(info?'<small>'+info+'</small>':'')+'</span>'+
      periodCells(group,sum('balances'),sum('balanceChanges'),'',true,items)
  }
  function accountChanges(items, title) {
    const rows=[]
    for (const a of items) {
      const loan=view.loans.get(a)
      const account=loan?.account ?? a.id
      const legacy=legacyByCard.get(account)
      const principal=view.principal.get(account)
      for (const t of loan ? loan.rows : db.tx) {
        if ((historicalSnapshot ? t.date>to : !inPeriod(t)) || (!loan && principal?.has(t))) continue
        // A legacy card posting moves debt within a combined card without changing its total.
        const amount=t.lines.reduce((n,l)=>l.account===account || l.account===legacy ? n+cents(l.amount) : n,0)
        if (!amount) continue
        const value='<span class="'+(amountTone(amount)+estimateClass(t.projected || t.date>today)).trim()+'">'+displayMoney(amount,a.currency)+'</span>'
        rows.push([e(t.date),e(t.memo)+(items.length>1?'<small>'+e(accountTitle(a))+'</small>':''),
          t.projected?'预计结清':t.date>today?'未来已记流水':'实际流水',value])
      }
    }
    rows.sort((x,y)=>historicalSnapshot ? y[0].localeCompare(x[0]) : x[0].localeCompare(y[0]))
    const total = key => items.reduce((n,a)=>n+cents(view.report[key][a.id]),0)/100
    const scoped = member && items.some(a=>a.owner!==member)
    const period = historicalSnapshot ? '截至 '+e(to) :
      includeToday && rows[0]?.[0]===today ? e(today)+' 至 '+e(to)+' · 含今日未确认收付' : e(from)+' 至 '+e(to)
    const opening = periodMode ? '<span>'+startLabel+' '+colored(items[0],(cents(total('balances'))-cents(total('balanceChanges')))/100,currency,false,projectedOpening)+'</span>' : ''
    const change = historicalSnapshot ? '' : '<span>预计变动 '+colored(items[0],total('balanceChanges'),currency,true)+'</span>'
    modal(title+(historicalSnapshot?' · 往来明细':' · 预计变动'),note(period+' · '+rows.length+' 笔')+
      '<div class="projectedChanges"><div class="spread">'+opening+change+
      '<span>'+balanceLabel(u)+' '+colored(items[0],total('balances'))+'</span></div>'+
      (rows.length ? table(['日期','摘要','来源','实际币种变动'],rows) : note(historicalSnapshot?'截至当天暂无往来。':'预测期间没有已安排的账户变动。'))+
      '<small>合计按 '+currency+(scoped?' 个人份额':'')+' 显示，明细按账户实际币种全额列示。</small></div>')
  }
  function openAccount(a) {
    if (u.projected || (historicalSnapshot && tracked(a))) return accountChanges([a],accountTitle(a))
    if (view.loans.has(a)) return loanDetail(a,view.loans.get(a))
    if(u.desktop && a.kind==='信用卡')return history(a,'info')
    if(u.desktop && a.kind==='分期未还本金')return modal('分期购物 · '+a.name,purchaseList(a)+b('账户流水',()=>history(a),'link'))
    if (!tracked(a)) return history(a)
    modal(a.kind,parties([a]).html)
  }
  function parties(items,summary=false) {
    return partyList(u,items,(t,a)=>!view.principal.get(a.id)?.has(t),
      a=>'<div class="spread">'+b(accountTitle(a),()=>history(a,'info'),'link')+entryButton(a,'period','')+'</div>',summary)
  }
  function scheduleTable(card,rows){
    const fmt=n=>displayMoney(n,card.currency)
    return '<div class="accountHistory" style="overflow-x:auto">'+table(['期次','出账 / 到期','本金','利息','应还'],rows.map(r=>[
      r.period+' · '+(r.loanEstimate?'预估':'账单'),e(r.date)+'<br>'+e(r.due),r.variance&&!r.confirmedSplit?'待核实':fmt(r.principal),
      r.variance&&!r.confirmedSplit?'待核实':fmt(r.interest),fmt(r.total)+(r.variance?'<br>差额 '+fmt(r.variance):'')]))+'</div>'
  }
  function editLoanPlan(card,loan){
    const old=card.loanPlan,next=old?.rows.find(r=>r.date>today)
    modal('等额本息计划 · '+card.name,note('只更新原有未来分期。按剩余本金逐月计息，末期结清尾差，还款日为出账次月。')+
      '<div class="fields">'+f('首笔期次','first',next?.period||'','number')+f('首次预计出账','next',next?.date||'','date')+
      monthDay('次月还款日','dueDay',next?+next.due.slice(-2):card.repayDay)+
      f('推算年利率（%）','apr',old?.apr??'','number')+f('每月本息','payment',old?decimal(old.payment):'','number')+'</div>',v=>{
        const plan=buildLoanPlan(db,card,loan,v,today)
        const sum=k=>displayMoney(plan.rows.reduce((s,r)=>s+r[k],0),card.currency)
        modal('确认预计还款计划',note('本金 '+sum('principal')+' · 利息 '+sum('interest')+' · 合计 '+sum('total'))+
          scheduleTable({...card,loanPlan:plan},loanCycles({...card,loanPlan:plan}))+
          note('不生成交易，不发起扣款。录入同月银行账单后优先使用实际应还和到期日。'),
          ()=>save(d=>applyLoanPlan(d,card.id,plan)),'确认更新')
        return false
      },'预览')
  }
  function loanPayment(a) {
    const origin=view.loans.get(a)
    const event=origin?.event
    const lender=event&&db.accounts.find(x=>x.loanPlan?.event===event&&!x.archived)
    if(lender){
      const future=loanCycles(lender).filter(r=>r.date>to)
      if(future.length)return {due:future[0].due,n:future[0].total,interest:future.reduce((s,r)=>s+r.interest,0)}
      return
    }
    const scheduled=event?db.settings.filter(s=>s.id.startsWith('scheduled-')).flatMap(s=>s.items)
      .filter(x=>x.event===event && x.currency===a.currency && x.date>=to && ['偿还','利息'].includes(x.type) &&
        !db.tx.some(t=>t.source===x.id)): []
    const repayments=scheduled.filter(x=>x.type==='偿还').sort((x,y)=>x.date.localeCompare(y.date))
    const next=repayments[0]
    if(next) {
      const sum=items=>items.reduce((s,x)=>s+Math.abs(cents(x.amount)),0)
      const interest=scheduled.filter(x=>x.type==='利息')
      const complete=sum(repayments)===origin.draw-origin.paid &&
        repayments.every(p=>interest.some(i=>i.date===p.date && i.group===p.group))
      const parts=scheduled.filter(x=>x.date===next.date)
      return {due:next.date,n:sum(parts),principalOnly:!parts.some(x=>x.type==='利息'),
        interest:complete?sum(interest):null}
    }
    if(origin)return
    const plans=db.templates.filter(p=>p.next>=to && p.flow==='financing' && p.lines.some(l=>l.account===a.id && cents(l.amount)>0))
    const plan=plans.sort((x,y)=>x.next.localeCompare(y.next))[0]
    if(plan){
      const n=plan.lines.filter(l=>cents(l.amount)<0 && db.accounts.some(x=>x.id===l.account && x.type==='asset' && x.currency===a.currency))
        .reduce((s,l)=>s-cents(l.amount),0)
      if(n)return {due:plan.next,n}
    }
  }
  function loanDetail(a,loan) {
    const amount = value=>displayMoney(value,a.currency)
    const total = [['借入本金',loan.draw],['已还本金',loan.paid],['剩余本金',loan.draw-loan.paid]]
    const plan=to===today?loanPayment(a):null
    const accounts=db.accounts.filter(x=>loanCard(x) && x.name===a.name && x.currency===a.currency && !x.archived)
    const lender=accounts.length===1&&accounts[0]
    const schedule=lender&&to===today&&!u.projected?b('等额本息计划',()=>editLoanPlan(lender,loan),'link')+
      (lender.loanPlan?note('推算年利率 '+lender.loanPlan.apr+'% · 预估以银行账单为准')+scheduleTable(lender,loanCycles(lender)):''):''
    const billed=accounts.length===1?cents(nativeBalance(db,accounts[0].id,to)):0
    if(billed)total.push(['账单余额',billed])
    if(plan)total.push([(plan.principalOnly?'下期本金':'预计下期待还')+' · '+plan.due,plan.n])
    if(plan?.interest!=null)total.push(['剩余计划利息',plan.interest],['预计剩余待还（含息）',Math.max(0,loan.draw-loan.paid+billed+plan.interest)])
    const metrics = '<div class="loanAmounts">'+total.map(([k,n])=>
      '<div><small>'+k+'</small><b>'+(k==='剩余本金'?colored(a,n/100,a.currency):amount(n))+'</b></div>').join('')+'</div>'
    const lines = [...loan.rows,...loan.fees].sort((x,y)=>y.date.localeCompare(x.date))
    const rows = lines.map(t=>{
      const kind=t.original.type
      let value
      if (kind==='利息') {
        value=t.lines.flatMap(line=>{
          const expense=db.accounts.find(x=>x.id===line.account && x.type==='expense')
          return expense ? [displayMoney(cents(line.amount),expense.currency)] : []
        }).join(' · ')
      } else {
        const principal = t.lines.filter(l=>l.account===loan.account).reduce((s,l)=>s-cents(l.amount),0)
        value=colored(a,principal/100,a.currency,true)
      }
      return [e(t.date),kind==='利息'?'利息支出':kind==='偿还'?'偿还本金':'借入本金',value,b('查看',()=>u.detail(t.id),'link')]
    })
    modal(a.name, b('全部贷款交易 ›',()=>u.openLedger('','贷款'),'link')+'<p class="muted">截至 '+e(to)+' · 利息单独计入支出</p>'+metrics+schedule+
      (plan?.interest==null?'<p class="muted">还款计划未核全，剩余含息金额待确认。</p>':'')+
      '<div class="accountHistory">'+table(['日期','项目','金额',''],rows)+'</div>')
  }
  function bankList(items, inactive=false) {
    const r = view.report
    const snapshot=u.desktop && u.currentBalance
    const mobileDelta = (value,a)=>u.desktop?'':'<span class="bankDelta">'+(a?signed(a,value):value)+'</span>'
    const clusters = accountClusters(u,view,items,inactive,a=>({
      a,native:view.actual.has(a) ? view.actual.get(a)/100 : nativeBalance(db,a.id,to)
    }))
    const dragAttrs=(name,a)=>name===undefined||u.projected||u.hideBalances?'':' data-institution="'+e(name)+'"'+(a?' data-liquid="'+e(a.id)+'"':'')
    function entry({a,native},bank,nested=false,name) {
      const key=view.loans.has(a)?'loan:'+view.loans.get(a).account+':'+view.loans.get(a).event:'account:'+String(a.id)
      const item=linkedItem(a)
      const full = item ? item.name : accountTitle(a)
      const short = nested && bank && full.startsWith(bank[1]) ? full.slice(bank[1].length).trim() : ''
      const title = short || full
      const paired=legacyByCard.has(a.id)
      const details = [inactive ? (a.archived ? '已归档' : '未使用的默认账户') : '', a.currency, !u.desktop && (!member || a.owner!==member) ? ownership(a) : '',
        view.loans.has(a) ? '剩余本金' : u.desktop && loanCard(a)?'账单余额':'',
        !nested && a.statementDay ? '每'+(a.billingMonths||1)+'月'+a.statementDay+'日出账':'',
        !nested && a.repayDay ? a.repayDay+'日还款':'',!nested && a.nextDue ? '到期 '+a.nextDue:''].filter(Boolean)
      const alt = a.currency!==currency || (member && a.owner!==member)
      const original = signed(a,native,a.currency).replace('$','US$$')
      const action = u.projected ? '' : view.loans.has(a) ? '查看贷款' : tracked(a) ? '查看往来' : ''
      const cardNote=u.desktop && a.kind==='信用卡' && !loanCard(a) && !nested?'<small class="cardLine">'+cardLine(a)+'</small>':''
      const label = e(a.principalFor && nested?'未入账分期本金':loanCard(a) && nested?'账单余额':a.kind==='信用卡' && nested?'卡账余额':view.loans.has(a) && nested?'剩余本金':title)+cardNote+(u.desktop && (!member || a.owner!==member)?'<em class="ownerTag">'+e(ownership(a))+'</em>':'')+'<small>'+e(details.join(' · '))+'</small>'
      const badge=(u.desktop && a.type==='asset' && cardFace(a))||institutionBadge(bank,a)
      const nativeNote = alt ? '<small>'+(member && a.owner!==member?'全额 ':'')+currencyPrefix(a.currency)+signed(a,native,a.currency)+'</small>' : ''
      const netActions=[]
      const figures = periodMode ? periodCells(a,r.balances[a.id],r.balanceChanges[a.id],
        nativeNote,false,[a],netActions) : u.desktop ?
        '<span class="bankValue'+owed(a,r.balances[a.id])+estimateClass(u.projected)+'">'+prefix+signed(a,r.balances[a.id])+nativeNote+'</span>' :
        mobileDelta(r.activity[a.id],a)+'<span class="bankValue'+owed(a,native)+estimateClass(u.projected)+'">'+original+
        (alt ? '<small>'+(member && a.owner!==member?'个人份额 ':'折合 ')+currency+' '+signed(a,r.balances[a.id])+'</small>' : '')+'</span>'
      return '<div class="bankLine'+(paired?' cardCombined':'')+'"'+(u.desktop?' data-sort-id="'+e(key)+'"':'')+dragAttrs(name,a)+(action?' data-action-label="'+action+'"':'')+(u.hideBalances?' inert':'')+'>'+b('',()=>openAccount(a),'link bankMain').replace('</button>',()=>
        (nested?'<i class="branchMark" aria-hidden="true"></i>':item?u.assetBadge(item,u):badge)+'<span class="bankName" title="'+e(full)+'">'+
        (nested?badge+'<span>'+label+'</span>':label)+'</span>'+figures+'</button>')+netActions.join('')+
        (u.projected || view.loans.has(a)?'':'<details class="bankActions"><summary aria-label="'+e(accountTitle(a))+'管理">•••</summary>'+buttons(a)+'</details>')+'</div>'
    }
    function cardLine(a) {
      if(u.hideBalances || u.projected || loanCard(a))return a.currency
      const bill=cardBill(db,a,to)
      const {limit,used}=cardUsage(db,a,to,pairs)
      return e((bill?'本期待还 '+money(bill.left/100,a.currency)+' / '+money(bill.total/100,a.currency)+' · '+repaymentLabel(bill):'未录入账单')+
        (limit?' · 可用约 '+money(Math.max(0,limit-used)/100,a.currency)+' ('+(100*used/limit).toFixed(0)+'% 已用)':''))
    }
    function debtEntry(bank,rows) {
      const a=rows[0].a
      const credit=a.kind==='信用卡' && !loanCard(a)
      const bill=cardBill(db,a,to)
      const usage=credit?cardUsage(db,a,to,pairs):null
      const fmt=n=>money(n/100,a.currency)
      const detail=rows.find(x=>view.loans.has(x.a))?.a||a
      const plan=!credit && to===today?loanPayment(detail):null
      const raw=rows.reduce((s,row)=>s+cents(row.native),0)
      const meta=[a.currency,credit && a.statementDay && (a.billingMonths>1?'每'+a.billingMonths+'个月':'')+'账单日 '+a.statementDay+'日',
        a.repayDay && '还款日 '+a.repayDay+'日'].filter(Boolean).join(' · ')
      const capacity=usage?.limit==null?'':'<span class="creditCapacity" title="估算可用额度 / 总额度（已计入分期占用）">'+
        (a.cardInfo?.pool?'共享可用':'可用额度')+' <b>'+fmt(Math.max(0,usage.limit-usage.used))+'</b> / '+fmt(usage.limit)+'</span>'
      const name=(cardFace(a)||institutionBadge(bank,a))+'<span class="bankName" title="'+e(usage?.limit?'可用约 '+fmt(Math.max(0,usage.limit-usage.used)):accountTitle(a))+'">'+b(accountTitle(a),()=>openAccount(loanCard(a)?a:detail),'link debtTitle')+
        '<small>'+e(meta)+'</small></span>'
      const overdue=bill?.left>0 && bill.due && bill.due<to
      const dueView=credit?(bill?'<span class="cycleDue cardCycle"><span>'+(bill.automatic?'预计':'')+'本期待还'+billPeriod(bill)+' '+dueAmounts(a,bill,true)+'</span><small>'+
        (overdue?'<span class="billOverdue">已逾期</span> · ':'')+(bill.cycleBalance>0?'下期溢存 ':'下期累计 ')+colored(a,-bill.cycleBalance/100,a.currency)+'</small></span>':''):
        loanCard(a)&&bill?'<span class="cycleDue cardCycle"><span>'+(bill.loanEstimate?'预计':'')+'本期待还 '+dueAmounts(a,bill,true)+'</span><small>'+e(bill.date)+' 出账 · '+e(repaymentLabel(bill))+'</small></span>':
        '<span class="cycleDue cardCycle">'+(bill?'本期待还 '+dueAmounts(a,bill)+' · '+repaymentLabel(bill)+'<br>':'')+
        (plan?.principalOnly?'下期本金':'预计下期待还')+' <strong>'+e(plan?fmt(plan.n):'待确认')+'</strong>'+
        '<small>'+(plan?e(plan.due)+' 前还款 · ':'')+'剩余待还（含息） '+(plan?.interest!=null?fmt(Math.max(0,raw+plan.interest)):'待确认')+'</small></span>'
      const main='<div class="dueMain">'+name+dueView+'</div>'
      const head=credit && !bill?'<div class="cycleSetup">'+main+missingBill(a)+'</div>':main
      const total=k=>rows.reduce((s,row)=>s+cents(r[k][row.a.id]),0)/100
      const balance=total('balances')
      const figures=periodMode?periodCells(a,balance,total('balanceChanges'),'',false,[]):
        '<span class="bankValue'+owed(a,balance)+'">'+prefix+signed(a,balance)+'</span>'

      const sortId=view.loans.has(a)?'loan:'+view.loans.get(a).account+':'+view.loans.get(a).event:'account:'+a.id
      const line=head+'<span class="debtTotal">'+capacity+'<span>'+(raw<0?'溢存款':credit?'总欠款':'账面负债')+(a.currency!==currency?' · '+fmt(Math.abs(raw)):'')+'</span></span>'+figures
      const attrs=' data-sort-id="'+e(sortId)+'"'
      const face='<div class="debtFace bankLine" data-action-label="'+(credit?'账单与账户':'查看贷款')+'">'+line+'</div>'
      return '<section class="debtItem"'+attrs+'>'+
        '<details class="debtParts"><summary class="debtSub">'+face+'</summary>'+
        rows.map(row=>entry(row,bank,true)).join('')+'</details></section>'
    }
    function cluster({bank,broker,card,rows,institution:name}) {
      if(u.desktop && !inactive && !u.projected && !u.hideBalances && (card ||
        (rows[0].a.type==='liability' && groupIndex(rows[0].a)===1))) return debtEntry(bank,rows)
      const keepGroup=u.desktop && name==='农业银行'
      if (rows.length===1 && !keepGroup && (!name || u.desktop)) return entry(rows[0],bank,false,name)
      const clusterId=name?'institution:'+name:card?'account:'+card.id:broker?'account:'+broker.id:'bank:'+bank[1]
      const sum = key=>rows.reduce((n,{a})=>n+cents(r[key][a.id]),0)/100
      const balance = sum('balances')
      const title = e(card?card.name:broker ? broker.name : bank[1])
      const info = card?cardLine(card):u.desktop?codes(rows.map(r=>r.a)):broker ? '现金及持仓 · '+broker.currency : rows.length+' 个账户 · '+[...new Set(rows.map(({a})=>a.currency))].join(' / ')
      const figures = periodMode ? periodCells(rows[0].a,balance,sum('balanceChanges'),'',false,rows.map(row=>row.a)) :
        mobileDelta(sum('activity'),rows[0].a)+'<span class="bankValue'+owed(rows[0].a,balance)+estimateClass(u.projected)+'">'+prefix+signed(rows[0].a,balance)+'</span>'
      return '<details class="bankCluster"'+(u.desktop?' data-cluster="'+e(clusterId)+'" data-sort-id="'+e(clusterId)+'"':name?' open':'')+'><summary'+dragAttrs(name)+'>'+institutionBadge(bank,broker || rows[0].a,!broker)+
        '<span class="bankName">'+title+(u.desktop && !card?countMark(rows.length):'')+(card && info!==card.currency?'<small class="cardLine">':'<small>')+info+'</small></span>'+figures+'</summary>'+
        rows.map(row=>entry(row,bank,u.desktop,name)).join('')+'</details>'
    }
    const live = [], quiet = []
    let count = 0
    for (const group of clusters.values()) {
      if (u.desktop || inactive || group.rows.some(({a,native})=>native || r.balances[a.id] || (!snapshot && (active.has(a.id) || r.balanceChanges[a.id])))) live.push(group)
      else { quiet.push(group); count += group.rows.length }
    }
    const head = periodMode ? '' : '<div class="bankHead"><span>机构与账户</span>'+
      mobileDelta((u.currentBalance?'本月变动':changeLabel)+' · '+currency)+
      (u.desktop ? '<span title="余额按 '+currency+' 显示，外币账户下方列出原币金额">'+balanceLabel(u)+'</span>' :
        '<span>'+(u.currentBalance?'账户原币 / 机构折合 '+currency:'余额 · '+to)+'</span>')+'</div>'
    return '<div class="bankList'+(snapshot?' snapshot':periodMode?' periodList':'')+(u.projected?' projectedAccounts':'')+'">'+head+live.map(cluster).join('')+
      (quiet.length?'<details class="quietBanks"><summary>'+(snapshot?'零余额':'零余额且本期无流水')+' · '+count+' 个账户</summary>'+quiet.map(cluster).join('')+'</details>':'')+'</div>'
  }
  function list(items) {
    const fund = !u.category
    const showNative = items.some((a) => a.currency !== currency || (member && a.owner !== member))
    const showCycle = items.some((a) => a.statementDay || a.repayDay || a.nextDue)
    const showOwner = !member || items.some((a) => a.owner !== member)
    const phone =
      '<div class="phoneAccounts">' +
      items
        .map(
          (a) =>
            '<div class="acctRow"><div class="spread">' +
            b(accountTitle(a), () => history(a), 'link') +
            '<strong>' +
            money(r.balances[a.id], currency) +
            '</strong></div><details><summary>' +
            e(
              [
                fund ? '' : a.kind,
                showOwner ? ownership(a) : '',
                a.currency !== currency ? money(nativeBalance(db, a.id, to), a.currency) : '',
                a.nextDue,
              ]
                .filter(Boolean)
                .join(' · ') || '管理',
            ) +
            '</summary>' +
            buttons(a) +
            '</details></div>',
        )
        .join('') +
      '</div>'
    return (
      phone +
      '<div class="desktopTable accountList">' +
      table(
        [
          fund ? '账户' : '分类',
          ...(showOwner ? ['归属'] : []),
          '本期变动 · ' + currency,
          ...(showNative ? ['期末原币全额'] : []),
          '期末 · ' + currency,
          ...(showCycle ? ['账期'] : []),
          '',
        ],
        items.map((a) => {
          const cycle = [
            a.statementDay ? `每 ${a.billingMonths || 1} 月 ${a.statementDay} 日出账` : '',
            a.repayDay ? `${a.repayDay} 日还款` : '',
            a.nextDue ? `到期 ${a.nextDue}` : '',
          ].filter(Boolean)
          return [
            b(
              fund
                ? accountTitle(a)
                : categoryPath(db.accounts, a)
                    .map((x) => x.name)
                    .join(' / '),
              () => history(a),
              'link',
            ),
            ...(showOwner ? [e(ownership(a))] : []),
            money(r.activity[a.id], currency),
            ...(showNative ? [money(nativeBalance(db, a.id, to), a.currency)] : []),
            money(r.balances[a.id], currency),
            ...(showCycle ? [cycle.map(e).join('<br>') || '—'] : []),
            buttons(a),
          ]
        }),
      ) +
      '</div>'
    )
  }
  if (!u.projected && u.page === 'exchange' && !u.category) {
    const open = (name, key) => b(name + '  ›', () => u.analysis('exchange', key), 'link')
    const quotes = [...db.rates].sort((a, b) => b.date.localeCompare(a.date))
    return (
      '<section class="panel bookSettings"><div class="spread"><h2>收支分类</h2><div class="row">' +
      open('收入分类', 'income') +
      open('支出分类', 'expense') +
      '</div></div><details><summary>高级核对</summary><div class="row">' +
      open('权益分类', 'equity') +
      open('分录明细', 'journal') +
      open('借贷核对', 'trial') +
      '</div></details>' +
      '<details><summary>汇率设置 · ' +
      quotes.length +
      ' 条</summary>' +
      b('录入汇率', () => rate()) +
      b('查找日期', () =>
        modal('查找汇率', f('生效日期', 'date', today, 'date'), (v) => {
          const x = quotes.find((x) => x.date <= v.date)
          if (!x) throw Error('没有可用汇率')
          rate(x)
          return false
        }),
      ) +
      table(
        ['日期', '1 USD 折合人民币', '来源'],
        quotes
          .slice(0, 12)
          .map((x) => [b(x.date, () => rate(x), 'link'), Number(x.rate).toFixed(4), e(x.source || '已录入')]),
      ) +
      '<small>显示最近 12 条。点击日期可修改。</small></details></section>' +
      '<section class="panel bookSettings"><div class="spread"><h2>收支配色</h2><div class="tonePick" role="group" aria-label="收支配色">' +
      [['红色收入', false, '#c03842'], ['绿色收入', true, '#087b50']].map(([name, green, dot]) =>
        b(name, () => u.setTones(green)).replace('<button', '<button aria-pressed="' + (u.greenIncome === green) + '"').replace(name, '<i style="background:' + dot + '"></i>' + name)).join('') +
      '</div></div></section>' +
      '<section class="panel bookSettings"><div class="spread"><h2>家庭与长期规划</h2><div class="row">' +
      b('家庭成员与份额  ›', () => u.analysis('household', ''), 'link') +
      b('养老测算  ›', () => u.analysis('retirement', ''), 'link') +
      '</div></div></section>'
    )
  }
  if (resume==='new') return edit()
  if (resume) {
    const a=visible.find(x=>x.id===resume.id)
    if (a) return resume.check?reconcile(a,resume.check):history(a,resume.tab,resume.status)
    return ''
  }
  if (missingRate)
    return panel(
      '待补录汇率',
      note(e(missingRate)),
      u.projected ? '' : b('录入汇率', () => rate(), 'primary'),
    )

  const archivedBlock = (items, title) =>
    items.length
      ? '<details class="reportDetail"><summary>' +
        title +
        ' · ' +
        items.length +
        '</summary>' +
        list(items) +
        '</details>'
      : ''
  if (!u.projected && u.category) {
    const type = u.category
    const items = visible.filter((a) => a.type === type)
    const active = items.filter((a) => !a.archived)
    const title = type === 'expense' ? '支出分类' : types[type] + '分类'
    return (
      panel(
        title + ' · ' + active.length,
        list(active),
        b('新增分类', () => edit({ type, kind: kinds[type][0] }), 'primary'),
      ) +
      archivedBlock(
        items.filter((a) => a.archived),
        '已归档分类',
      )
    )
  }
  const funds = visible.filter((a) => a.type === 'asset' || a.type === 'liability')
  const unused = u.desktop?[]:funds.filter(
    (a) =>
      a.id === 'due' &&
      a.name === '应收款' &&
      !a.archived &&
      funds.some((x) => x.id !== a.id && x.kind === a.kind && x.currency === a.currency && !x.archived) &&
      !records(a).length &&
      !db.reconciliations.some((x) => x.account === a.id),
  )
  const assets = funds.filter((a) => a.type === 'asset' && !a.archived && !unused.includes(a))
  const debt = funds.filter((a) => a.type === 'liability' && !a.archived)

  if (!u.projected && u.page === 'investments') {
    const accounts = assets.filter((a) => isBroker(db, a) && (!u.selectedBroker || a.id===u.selectedBroker))
    if (!accounts.length) return ''
    const body = accounts
      .map(
        (a) =>
          '<div>' +
          b(accountTitle(a), () => history(a), 'link') +
          '<small>' +
          (a.currency !== currency ? (u.desktop?'':'原币 ')+money(nativeBalance(db,a.id,to),a.currency) : '') +
          '</small><b>' +
          money(r.balances[a.id], currency) +
          '</b></div>',
      )
      .join('')
    return (
      '<section class="panel brokerBalances"><div class="spread"><h2>投资账户现金 · 折合 ' +
      currency +
      '</h2>' +
      b('管理账户 ›', () => u.go('accounts'), 'link') +
      '</div><div class="brokerRows">' +
      body +
      '</div><small>截至 ' +
      e(to) +
      '，仅含账户现金，不含已买入的证券。</small></section>'
    )
  }
  const view = accountViews(u,r,active,pairs)
  const liquidItems=db.accounts.filter(a=>a.type==='asset' && !a.archived && groupKey(a,view.layout)==='asset0')
  if(u.partyType && !resume){
    const items=[...assets,...debt].filter(a=>a.kind===u.partyType)
    const tabs=['应收款','应付款'].map((kind,i)=>b(kind,()=>u.go(i?'payables':'receivables'),kind===u.partyType?'primary':'link',kind===u.partyType)).join('')
    return '<section class="panel partyPage"><div class="spread"><div class="row"><h1>应收应付款</h1>'+b('新增'+u.partyType,()=>newObligation(u,convertiblePlans(db,u.today,u.member,u.partyType==='应付款')),'secondary')+b('全部交易 ›',()=>u.openLedger('',u.partyType),'link partyTransactions')+'</div><div class="row">'+tabs+'</div></div><p class="muted">截至 '+e(to)+' · 原币全额</p>'+
      (items.length?parties(items).html:note('暂无'+u.partyType+'账户'))+'</section>'
  }
  if(u.desktop && !resume)queueMicrotask(()=>bindAccountOrder(u,liquidItems))
  const columns = {liability:[], asset:[]}
  const debtRows = debt.filter(a=>!pairs.has(a.id)).concat(Array.from(view.loans.keys()).filter(a=>!a.archived))
  const sum = rows=>rows.reduce((s,a)=>s+cents(view.report.balances[a.id]),0)/100
  const payablePanels=[]
  let fixedGroup=false
  for (const group of view.layout.groups) {
    const {type, key, name} = group
    const sortId=typeof key==='symbol'?(key===view.payableKey?'payable':'pending'):key
    let items = (type === 'asset' ? assets : debtRows).filter((a) => groupKey(a, view.layout) === key)
    if(key==='wallet'){
      const content=wallet(u,false,(count,action)=>{
        const extras=countMark(count)+action
        const caption=periodMode?periodSummary(name,'',items,group,false,extras):
          '<span class="accountCaption">'+e(name)+extras+'</span><b class="groupBalance'+owed(group,sum(items))+estimateClass(u.projected)+'">'+prefix+signed(group,sum(items))+'</b>'
        return '<summary'+(periodMode?' class="periodHead"':'')+'>'+caption+'</summary>'
      })
      columns.asset.push(content)
      continue
    }
    if (u.desktop && items.some(tracked)) {
      const groupItems=items.filter(tracked)
      const title=groupItems[0].kind
      const action=u.projected||u.hideBalances?'':b('查看全部 ›',()=>u.go(title==='应收款'?'receivables':'payables'),'link fixedAction')
      const caption=periodMode?periodSummary(title,'',groupItems,group,false,action):
        '<span class="accountCaption">'+title+action+'</span><b>'+colored(group,sum(groupItems))+'</b>'
      const list=!u.hideBalances && !u.projected ? parties(groupItems,true) : null
      const content=u.hideBalances?'':u.projected?b('查看预计变动',()=>accountChanges(groupItems,title),'link'):list.html
      const expanded=title!=='应付款' || list?.hasNamed
      const target=title==='应付款'?payablePanels:columns[type]
      target.push('<details class="panel accountGroup partyGroup" data-sort-id="party:'+e(title)+'"'+(expanded?' open':' data-default-closed')+'><summary'+(periodMode?' class="periodHead"':'')+'>'+
        caption+'</summary>'+content+'</details>')
      items=items.filter(a=>!tracked(a))
    }
    if(u.desktop) items=items.filter(a=>a.kind!=='分期未还本金' || a.principalFor || markedBalance(a) || view.report.balanceChanges[a.id])
    if (!items.length) continue
    const balance = sum(items)
    const fixed=u.desktop && key==='asset2'
    const action=fixed?u.fixedSummary({...u,fixedGroup:true},to):''
    const principals=items.filter(a=>a.principalFor && items.some(card=>card.id===a.principalFor)).length
    const shownCount=items.length-principals-items.filter(a=>view.loans.has(a) && items.some(card=>loanCard(card)&&a.name===card.name&&a.currency===card.currency)).length
    const summary = periodMode ? periodSummary(name,'',items,group,false,countMark(shownCount)+action) :
      (u.desktop?'<span class="accountCaption">'+e(name)+countMark(shownCount)+action+'</span>':e(name)+' <small>'+items.length+' 个账户</small>')+
      '<b class="groupBalance'+owed(group,balance)+estimateClass(u.projected)+'">'+
      prefix+signed(group,balance)+'</b>'
    columns[type].push('<details class="panel accountGroup" data-sort-id="'+e(sortId)+'" open><summary'+(periodMode?' class="periodHead"':'')+'>'+
      summary+'</summary>'+bankList(items)+'</details>')
    if (fixed) fixedGroup=true
  }
  if (u.desktop && !u.excludedAssets && !fixedGroup) columns.asset.push(u.fixedSummary({...u,netButton},to))
  if(u.desktop) columns.liability.push(installmentPanel(),...payablePanels)
  const groups = u.desktop
    ? '<div class="accountColumns'+(periodMode?' periodColumns':'')+'">'+Object.entries(columns).map(([type,rows]) => rows.length
        ? '<div class="'+type+'Column" role="group" aria-label="'+types[type]+'">'+rows.join('')+'</div>' : '').join('')+'</div>'
    : columns.asset.join('')+columns.liability.join('')

  const archived = [...funds,...view.loans.keys()].filter((a) => a.archived)
  const inactive = [...unused, ...archived].filter(a=>!pairs.has(a.id))
  const inactiveBlock = u.desktop
    ? (inactive.length ? '<details class="panel accountGroup inactiveAccounts">'+
        (periodMode ? '<summary class="periodHead">'+periodSummary('已归档',inactive.length+' 个账户 · 净额 '+currency,inactive,{type:'asset'}) :
          '<summary>已归档 <small>'+inactive.length+' 个账户</small>')+'</summary>'+bankList(inactive,true)+'</details>' : '')
    : archivedBlock(unused, '未使用的默认账户') + archivedBlock(archived, '归档账户')
  function reconciliationTable(account,legacy,limit) {
    const recs = db.reconciliations
      .filter(x=>!account || x.account===account || x.account===legacy)
      .filter((x) => (!historicalSnapshot || x.date<=limit) && visible.some((a) => a.id === x.account))
      .sort((a, b) => b.date.localeCompare(a.date))
    if (!recs.length) return account ? note('暂无对账记录') : ''
    return table(
      ['日期', '科目', '账单余额', '账面余额', '差额', '备注', ''],
      recs.map((x) => {
        const a = visible.find((a) => a.id === x.account)
        const actual = checkedCents(db,a,x)/100
        const diff = cents(x.balance) - cents(actual)
        return [
          e(x.date),
          e(accountTitle(a)),
          colored(a,+x.balance, a.currency),
          colored(a,actual, a.currency),
          diff ? colored(a,diff / 100, a.currency,true) : '已核对',
          e(x.memo),
          removeEntry('reconciliations', x),
        ]
      }),
    )
  }
  const recTable = u.desktop || u.projected ? '' : reconciliationTable(null,null,to)
  const due=u.desktop && !u.projected && u.currentBalance && to===today ? cardReminders(db,today,member) : []
  const reminder=due.length?'<aside class="panel cardDue"><strong>信用卡还款</strong><div>'+
    due.map(item=>b((item.review?'日期待核对 · ':item.estimated?'预计 · ':'')+(item.date===today?'今天':item.date.slice(5))+'　'+item.name,
      ()=>history(db.accounts.find(a=>a.id===item.id),'info'),'link')).join('')+
    '</div><small>请以银行账单的本期应还为准</small></aside>':''
  function continuePlan(v={}) {
    const choices=list=>[['','请选择'],...list.map(a=>[a.id,accountTitle(a)+' · '+a.currency])]
    const debt=visible.filter(a=>a.type==='liability' && !a.archived && a.kind!=='待入账' && !a.clearingFor)
    const cash=visible.filter(a=>availableForPlan(a,view.layout))
    modal('接续已有分期',note('适用于剩余本金已计入欠款的消费。仅建立还款计划，不补记支出或负债。')+
      '<div class="fields wide">'+f('消费名称','purchase',v.purchase)+f('下期还款日','due',v.due || today,'date')+
      f('总期数','total',v.total || 12,'number')+f('下期序号','first',v.first || 1,'number')+
      f('分期账户','debt',v.debt,'select',choices(debt))+f('还款账户','pay',v.pay,'select',choices(cash))+
      f('剩余本金 · 分期账户原币','principal',v.principal,'number')+
      f('现金预测','forecast',v.forecast,'select',[['yes','计入预测'],['no','其他计划已覆盖，排除']])+'</div>'+
      note('按月等分本金，余分从首期起分配，不含利息和手续费。还款日遇短月取月末。'),x=>{
        const a=debt.find(a=>a.id===x.debt),p=cash.find(a=>a.id===x.pay)
        if(!a || !p || a.currency!==p.currency) throw Error('请选择同币种的分期账户和可用现金账户')
        const name=x.purchase.trim()
        if(!name || !x.due) throw Error('请填写消费名称和下期还款日')
        const n=cents(x.principal)
        const parts=installmentSchedule(+x.total,+x.first,n,x.due,a.id,p.id,name)
        if(db.templates.some(t=>t.installmentOf && t.lines.some(l=>l.account===a.id) &&
            parts.some(r=>r.memo===t.memo && r.next===t.next))) throw Error('已有同名同日的分期计划，请先核对')
        const fmt=value=>currencyPrefix(a.currency)+money(value/100,a.currency)
        modal('核对剩余还款计划',note(e(name)+' · '+e(accountTitle(p))+' → '+e(accountTitle(a)))+
          '<h3>'+parts.length+' 期共 '+fmt(n)+'</h3>'+note(x.forecast==='no'?'不计入现金预测':'按还款日计入预测，逾期未确认另列。')+
          table(['期次','还款日','本金'],parts.map((t,i)=>[(+x.first+i)+' / '+(+x.total),e(t.next),fmt(cents(t.lines[0].amount))]))+
          b('返回修改',()=>continuePlan(x),'link'),()=>save(d=>{
            const key=id()
            for(const part of parts)d.templates.push({...part,id:id(),installmentOf:key,continuedName:name,excludeForecast:x.forecast==='no'})
          }),'确认建立计划')
        return false
      },'预览还款计划')
  }
  function installmentPlans() {
    const debts=new Map(visible.filter(a=>a.type==='liability').map(a=>[a.id,a]))
    const plans=new Map()
    for(const t of db.templates) {
      if(!t.installmentOf || !t.next) continue
      const line=t.lines.find(l=>debts.has(l.account) && cents(l.amount)>0)
      if(!line) continue
      const a=debts.get(line.account)
      if(a.archived) continue
      if(!plans.has(t.installmentOf)) plans.set(t.installmentOf,{a,parts:[]})
      plans.get(t.installmentOf).parts.push({t,date:t.next,n:shareCents(a,member,cents(line.amount))})
    }
    return {debts,plans,imports:reviewShopping(db,today,true).filter(plan=>debts.has(plan.card?.id))}
  }
  function installmentPanel() {
    if(u.hideBalances)return '<details class="panel accountGroup" data-default-closed data-sort-id="installments"><summary>分期购物</summary></details>'
    const {debts,plans,imports:shopping}=installmentPlans()
    const rows=[...plans].map(([id,{a,parts}])=>{
      parts.sort((x,y)=>x.date.localeCompare(y.date))
      const title=parts[0].t.continuedName || db.tx.find(t=>t.id===id)?.memo || '分期消费'
      const overdue=parts.filter(p=>p.date<today).length
      const included=parts.filter(p=>!p.t.excludeForecast && p.date>=today && p.t.lines.some(l=>
        cents(l.amount)<0 && visible.some(ac=>ac.id===l.account && availableForPlan(ac,view.layout)))).length
      const fmt=n=>currencyPrefix(a.currency)+money(n/100,a.currency)
      return [(db.tx.some(t=>t.id===id)?b(title,()=>u.detail(id),'link'):e(title))+(overdue?'<small class="loanNote"> · '+overdue+' 期逾期未确认</small>':''),e(accountTitle(a)),parts.length+' 期',fmt(parts.reduce((s,p)=>s+p.n,0)),e(parts[0].date),fmt(parts[0].n),included+' 期']
    })
    const byCard=new Map()
    for(const plan of shopping) {
      const a=debts.get(plan.card?.id)
      if(!a || a.archived) continue
      if(!byCard.has(a)) byCard.set(a,[])
      byCard.get(a).push(plan)
    }
    const imports=to!==today?'':[...byCard].map(([a,items])=>{
      const fmt=n=>currencyPrefix(a.currency)+money(n/100,a.currency)
      return '<h3>'+e(accountTitle(a))+' · 导入分期</h3>'+table(['消费','下期','剩余期数','待核对原币全额','状态'],items.map(({event,f,future,reason,past,delayed})=>{
        const n=future.reduce((s,t)=>s-cents(t.amount),0)
        const block=reason || (future[0].date<=today?'有到期提醒，请先核对':to!==today?'回到今天核对':'')
        const cancel=!past.length && f.date>today && to===today?b('取消提醒',()=>modal('取消整组分期提醒',
          '<p>'+e(accountTitle(a))+' · '+e(f.memo)+' · '+future.length+' 期 · '+fmt(n)+'</p><p>仅移除该组未来提醒，保留交易和账面余额。</p>',
          ()=>save(d=>cancelShoppingReminders(d,event,today)),'确认取消提醒'),'link'):''
        return [e(f.memo||f.sub),e(delayed?f.charge:f.date),future.length,fmt(n),block?e(block)+cancel:
          b('核对本金',()=>modal('确认未入账本金','<p>'+e(accountTitle(a))+' · '+e(f.memo)+' · '+fmt(n)+'</p>'+
            '<p>仅在以下各期均为本金、未含在卡余额或其他负债中时确认。今天增加负债并等额减少净资产，不改历史收支。到期转入卡账，不扣现金。</p>'+
            table(['入账日期','转入信用卡'],future.map(t=>[e(delayed?t.charge:t.date),fmt(-cents(t.amount))])),
            ()=>save(d=>recognizeRemaining(d,event,today,id)),'确认计入负债'),'link')]
      }))
    }).join('')
    const active=[],closed=[],totals=new Map()
    let count=0
    for(const a of debts.values()){
      if(a.archived || a.kind!=='分期未还本金' || !a.principalFor) continue
      const {rows:items,rest}=purchaseList(a,true)
      const running=items.filter(x=>x.n)
      const parent=debts.get(a.principalFor)
      const title=e(accountTitle(parent||a))
      const amount=cents(nativeBalance(db,a.id,to))
      if(amount) totals.set(a.currency,(totals.get(a.currency)||0)+amount)
      count+=running.length
      if(running.length || rest) {
        const card=parent?.id||a.id
        const extra=rest?b('',()=>openAccount(a),'link partPurchase').replace('</button>',()=>'<span>待核对本金</span><small></small><b>'+listAmount(u,-rest,a.currency)+'</b></button>'):''
        active.push(listGroup(u,{card,title,items:running,amount:listAmount(u,-amount,a.currency),
          render:x=>x.html,more:()=>u.openLedger(card,'分期'),extra}))
      }
      const complete=items.filter(x=>!x.n)
      if(complete.length) closed.push('<h4>'+title+'</h4>'+complete.map(x=>x.html).join(''))
    }
    const principals=[...debts.values()].filter(a=>!a.archived && a.kind==='分期未还本金' && a.principalFor)
    const pendingParts=imports?Array.from(byCard.values()).flat().length:0
    const label=[...totals].map(([code,n])=>'<span class="rowAmount">'+currencyPrefix(code)+colored({type:'liability'},n/100,code)+'</span>').join('　')
    const allParts=b('查看全部 ›',()=>u.openLedger('','分期'),'link fixedAction')
    const tools=to===today?b('＋',()=>u.edit({date:today},'installment'),'link partAdd').replace('<button','<button aria-label="新增分期" title="新增分期"'):''
    const managePlans=b('管理还款计划 ›',()=>{u.analysis('tx','plan')
      const list=document.querySelector('.planTemplates .planGroup')
      if(list){list.open=true;list.scrollIntoView({block:'start'})}
    },'link')
    const open=active.length || imports || rows.length
    const badge='<span class="accountCount" title="'+count+' 笔进行中'+(principals.length?' · 已计入信用卡':'')+'">'+count+'</span>'
    const menu=to===today?'<span class="partTools">'+tools+'<details class="accountManage"><summary aria-label="管理分期" title="管理分期">⚙</summary><div>'+
      b('接续已有分期',()=>continuePlan(),'link')+managePlans+'</div></details></span>':''
    const action=badge+allParts+menu
    const info=pendingParts?pendingParts+' 笔待核对':''
    return '<details class="panel accountGroup installmentPanel" data-sort-id="installments"'+(open?' open':' data-default-closed')+'><summary'+
      (periodMode?' class="periodHead">'+periodSummary('分期购物',info,principals,{type:'liability'},false,action):'><span class="accountCaption">分期购物'+action+(info?'<small>'+info+'</small>':'')+'</span><b>'+label+'</b>')+'</summary>'+
      '<div class="partyList partyPreview compactParts">'+
      (active.join('')||note('暂无未转入卡账的分期本金'))+
      (closed.length?'<details><summary>已全部转入卡账</summary>'+closed.join('')+'</details>':'')+
      (imports?'<details class="partReview"><summary>待核对的导入提醒 · '+shopping.filter(p=>!debts.get(p.card.id).archived).length+' 笔</summary><div class="partTable">'+imports+'</div></details>':'')+
      (rows.length && to===today?'<details><summary>待确认还款计划 · '+rows.length+' 笔</summary><div class="partTable">'+
        table(['消费','分期账户','待确认','待确认合计','最早待确认日','当期金额','待预测期数'],rows)+'</div>'+
        note('按原币列示'+(member?'个人份额':'')+'，不另计负债。仅可用现金账户参与还款预测。')+'</details>':'')+
      '</div></details>'
  }
  function toggleAccounts(){
    const rows=[...document.querySelectorAll('.accountColumns details.accountGroup,.accountColumns .bankCluster,.accountColumns .debtParts,.accountColumns details.partyRow')]
    const expand=!rows.every(row=>row.open)
    const reset=rows.every(row=>!row.open)
    for(const row of rows)row.open=reset?row.matches('.accountGroup:not([data-default-closed])'):expand
  }
  const expandControls=u.desktop?b('全部展开',toggleAccounts,'link expandAccounts'):''
  const settings=b(u.desktop?'⚙ 账户管理':'分组与可用现金',()=>manageGroups(u,[...assets.filter(a=>!a.pass),...debt.filter(a=>!pairs.has(a.id))],view.loans.size>0,liquidItems),'link')
  const manage=u.projected?'<small>预计至 '+e(to)+' · 只读</small>':
    settings+
    b('＋ 新增账户',()=>edit(),'primary')
  return (
    reminder + '<section class="panel balanceTop mergedBalance"><div class="spread"><h2>账户组成' +
    (u.desktop?'':' · '+currency) + '</h2><div class="row">' +
    (u.desktop || u.projected ? '' : b(
      comparing ? '收起对比' : '对比与导出',
      () => {
        comparing = !comparing
        u.render()
      },
      'link',
    )) +
    (u.desktop?'':manage) +
    '</div></div>' + composition(u,view.report,openAccount,view,colored) + currencyShares(u,view.report,openAccount,view,colored) + '</section>' +
    (!u.desktop && comparing && !u.projected ? reports(u, 'balance') : '') +
    (u.desktop?'<div class="spread accountToolbar"><h2>账户列表</h2><div class="row">'+expandControls+manage+'</div></div>':u.fixedSummary(u,to)) +
    groups + inactiveBlock +
    (recTable ? panel('对账记录', recTable) : '')
  )
}

function manageGroups(u, items,hasLoans,liquidItems) {
  const liquid=u.desktop?arrangeLiquid(u,liquidItems):null
  let rearranged=false
  const { db, esc: e, modal, save, id } = u
  const draft = structuredClone(accountLayout(db,u.desktop))
  const entries = items.map((a) => {
    let entry = assignment(a, draft)
    if (!entry) {
      entry = { id: a.id, type: a.type, key: groupKey(a, draft), cash: availableForPlan(a, draft) }
      draft.entries.push(entry)
    }
    return entry
  })
  modal(
    u.desktop?'账户管理':'分组与可用现金',
    '<div class="groupManager"><div class="groupTabs"><button type="button" data-tab="accounts">账户分组</button><button type="button" data-tab="groups">编辑分组名称和顺序</button></div><div class="groupBody"></div></div>',
    () => {
      if(root.querySelector('[data-bank-name]')?.value.trim())throw Error('请先创建机构或清空名称')
      const names = draft.groups.map((g) => g.name.trim())
      if (names.some((n) => !n) || new Set(names).size !== names.length) throw Error('分组名称不能为空或重复')
      if (root.querySelector('[data-new]')?.value.trim()) throw Error('请先点「添加」创建新分组')
      draft.groups.forEach((g, i) => (g.name = names[i]))
      save((d) => {
        if(rearranged)liquid.apply(d)
        const i = d.settings.findIndex((x) => x.id === draft.id)
        if (i < 0) d.settings.push(draft)
        else d.settings[i] = draft
      })
    },
  )
  const root = document.querySelector('dialog .groupManager')
  const body = root.querySelector('.groupBody')
  const error = root.closest('form').querySelector('.error')
  function display(tab) {
    for (const b of root.querySelectorAll('[data-tab]')) b.setAttribute('aria-pressed', b.dataset.tab === tab)
    if (tab === 'accounts') {
      const renderRow=(a,i)=>{
        const entry = entries[i],
          label = e(accountTitle(a)),
          title = e(a.name + ' · ' + a.currency)
        return (
          '<div class="groupLine" data-index="' +
          i +
          '"><span>' +
          label +
          (!['应收款', '应付款'].includes(a.kind) ? '<small> ' + a.currency + '</small>' : '') +
          '</span>' +
          '<select aria-label="' +
          title +
          ' 分组">' +
          draft.groups
            .filter((g) => g.type === a.type)
            .map(
              (g) =>
                '<option value="' +
                e(g.key) +
                '" ' +
                (g.key === entry.key ? 'selected' : '') +
                '>' +
                e(displayGroupName(a,g,u.desktop)) +
                '</option>',
            )
            .join('') +
          '</select>' +
          (a.type === 'asset'
            ? '<input aria-label="' +
              title +
              ' 计入可用现金" type="checkbox" ' +
              (a.clearingFor ? 'disabled title="待收款未到账，不能计入可用现金"' : entry.cash ? 'checked' : '') +
              '>'
            : '<small>负债</small>') +
          '</div>'
        )
      }
      body.innerHTML =
        '<p>所属分组决定账户列表和图表的位置。勾选「计入可用现金」后，余额会计入今天可用和未来现金预测。'+
        (hasLoans?'已识别的分期本金单列在贷款中。':'两项互不影响。')+
        '</p><input type="search" placeholder="搜索账户" aria-label="搜索账户">' +
        '<div class="groupScroll"><div class="groupLine groupHead"><span>账户</span><span>所属分组</span><span>计入可用现金</span></div>' +
        (liquid?'':items.map(renderRow).join('')) +
        '</div>'
      if(!liquid)return
      const tree=body.querySelector('.groupScroll')
      tree.classList.add('managedRows')
      const head=tree.firstElementChild
      head.firstElementChild.after(Object.assign(document.createElement('span'),{textContent:'所属机构'}))
      tree.before(Object.assign(document.createElement('div'),{className:'groupAdd bankAdd',innerHTML:'<input maxlength="24" data-bank-name aria-label="新机构名称" placeholder="新机构名称"><button type="button" data-create-bank>＋ 创建机构</button>'}))
      const field=body.querySelector('[data-bank-name]')
      const {groups,move}=liquid
      body.querySelector('p').textContent='拖动机构或流动资金账户调整顺序和归属。分组决定展示位置，勾选的账户参与可用现金预测。'
      const index=new Map(items.map((a,i)=>[a.id,i]))
      function refresh(){
        const top=tree.scrollTop
        const used=new Set()
        tree.replaceChildren(head)
        for(const [j,g] of groups.entries()){
          tree.insertAdjacentHTML('beforeend','<div class="bankSection" draggable="true" data-institution="'+e(g.name)+'">⠿　'+e(g.name||'独立账户')+'</div>')
          for(const a of g.rows){
            if(!index.has(a.id))continue
            used.add(a.id)
            const i=index.get(a.id)
            tree.insertAdjacentHTML('beforeend',renderRow(items[i],i))
            const row=tree.lastElementChild
            row.draggable=true
            row.dataset.liquid=a.id
            row.dataset.institution=g.name
            row.firstElementChild.prepend('⠿　')
            row.firstElementChild.insertAdjacentHTML('afterend','<select data-bank aria-label="'+e(a.name)+' 所属机构">'+groups.map((h,k)=>'<option value="'+k+'"'+(k===j?' selected':'')+'>'+e(h.name||'独立账户')+'</option>').join('')+'</select>')
          }
        }
        tree.insertAdjacentHTML('beforeend','<div class="bankSection">其他账户</div>')
        items.forEach((a,i)=>{
          if(used.has(a.id))return
          tree.insertAdjacentHTML('beforeend',renderRow(a,i))
          tree.lastElementChild.firstElementChild.insertAdjacentHTML('afterend','<small>—</small>')
        })
        body.querySelector('[type=search]').dispatchEvent(new Event('input',{bubbles:true}))
        tree.scrollTop=top
      }
      const apply=(...args)=>{move(...args);rearranged=true;refresh()}
      bindLiquidDrag(tree,apply)
      tree.onchange=ev=>{if(ev.target.matches('[data-bank]'))apply(liquidTarget(ev.target.parentElement),groups[ev.target.value],false)}
      body.querySelector('[data-create-bank]').onclick=ev=>{
        ev.stopPropagation()
        const name=field.value.trim()
        if(!name||name==='独立账户'||groups.some(g=>g.name===name)){error.textContent='请填写不重复的机构名称';return}
        groups.unshift({name,rows:[]})
        field.value=error.textContent=''
        rearranged=true
        refresh()
        tree.scrollTop=0
      }
      refresh()
    } else {
      body.innerHTML =
        '<p>用箭头调整账户目录和资产负债图的顺序。空分组只在这里显示。</p>' +
        '<div class="groupAdd"><select aria-label="新增分组类别"><option value="asset">资产</option><option value="liability">负债</option></select><input data-new maxlength="12" aria-label="新分组名称" placeholder="新分组名称"><button type="button" data-add>添加</button></div>' +
        '<div class="groupScroll">' +
        Object.keys(baseGroups)
          .map(
            (type) =>
              '<h3>' +
              types[type] +
              '</h3>' +
              draft.groups
                .map((g, i) => {
                  if (g.type !== type) return ''
                  const name = e(g.name)
                  const arrow = (n, title) =>
                    '<button type="button" data-move="' +
                    n +
                    '" aria-label="' +
                    title +
                    name +
                    '" ' +
                    (draft.groups[i + n]?.type === type ? '' : 'disabled') +
                    '>' +
                    (n < 0 ? '↑' : '↓') +
                    '</button>'
                  return (
                    '<div class="groupOrder" data-index="' +
                    i +
                    '"><input maxlength="12" aria-label="分组名称 ' +
                    name +
                    '" value="' +
                    name +
                    '">' +
                    '<small>'+entries.filter(x=>x.key===g.key).length+' 个账户</small>' +
                    arrow(-1, '上移') +
                    arrow(1, '下移') +
                    (!defaults.some((x) => x.key === g.key) && !draft.entries.some((x) => x.key === g.key)
                      ? '<button type="button" data-remove aria-label="移除空组 ' + name + '">移除</button>'
                      : '') +
                    '</div>'
                  )
                })
                .join(''),
          )
          .join('') +
        '</div>'
    }
  }
  root.oninput = ({ target: t }) => {
    const i = t.closest('[data-index]')?.dataset.index
    if (t.type === 'search') {
      const term = t.value.trim().toLowerCase()
      for (const row of body.querySelectorAll('[data-index]'))
        row.hidden = !row.firstElementChild.textContent.toLowerCase().includes(term)
    } else if (t.closest('.groupOrder')) draft.groups[i].name = t.value
    else if (t.closest('.groupLine') && !t.hasAttribute('data-bank')) {
      if (t.type === 'checkbox') entries[i].cash = t.checked
      else entries[i].key = t.value
    }
  }
  root.onclick = ({ target: t }) => {
    if (!t.matches('button')) return
    error.textContent = ''
    if(body.querySelector('[data-bank-name]')?.value.trim()){error.textContent='请先创建机构或清空名称';return}
    const input = body.querySelector('[data-new]')
    const name = input?.value.trim()
    const scroll = body.querySelector('.groupScroll').scrollTop
    if (t.hasAttribute('data-add')) {
      if (!name || draft.groups.some((g) => g.name.trim() === name)) {
        error.textContent = '请填写不重复的分组名称'
        return
      }
      const type = body.querySelector('.groupAdd select').value
      draft.groups.splice(draft.groups.findLastIndex((g) => g.type === type) + 1, 0, {
        type,
        key: id(),
        name,
      })
    } else if (name) {
      error.textContent = '请先点「添加」创建新分组'
      return
    } else if (t.dataset.tab) {
      display(t.dataset.tab)
      return
    } else {
      const i = Number(t.closest('[data-index]').dataset.index)
      const [g] = draft.groups.splice(i, 1)
      if (t.dataset.move) draft.groups.splice(i + Number(t.dataset.move), 0, g)
    }
    display('groups')
    body.querySelector('.groupScroll').scrollTop = scroll
  }
  root.onkeydown = (event) => {
    if (event.key === 'Enter' && event.target.matches('input')) {
      event.preventDefault()
      if(event.target.hasAttribute('data-bank-name'))body.querySelector('[data-create-bank]').click()
      if (event.target.hasAttribute('data-new')) body.querySelector('[data-add]').click()
    }
  }
  display('accounts')
}

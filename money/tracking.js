import { categoryPath, cents, decimal, isCash } from './ledger.js'

const prefix = 'tracking:'
const delta = (t, a) => (a.type === 'asset' ? 1 : -1) *
  t.lines.reduce((n,l)=>n+(l.account===a.id ? cents(l.amount) : 0),0)
const sum = (rows, get) => rows.reduce((n,x)=>n+get(x),0)
const eligible = (t, reversed) => t && !t.pending && !t.paidFor && !t.settlement &&
  !t.trade && !t.wealth && !t.wealthRef && !t.payableExpense && !t.reverses && !reversed.has(t.id)
const direction = a => a.kind==='应收款' && a.type==='asset' || a.kind==='应付款' && a.type==='liability'

// Called by the client and server. Each allocation is in the tracked account's integer minor units.
export function checkTracking(db) {
  for (const t of db.tx) if (t.payableExpense) {
    const account=db.accounts.find(x=>x.id===t.payableExpense)
    const debit=t.lines.find(l=>cents(l.amount)>0)
    const category=db.accounts.find(x=>x.id===debit?.account)
    if (account?.kind!=='应付款' || account.type!=='liability' || account.clearingFor ||
        category?.type!=='expense' || category.currency!==account.currency || t.flow!=='noncash' ||
        t.lines.length!==2 || delta(t,account)<=0)
      throw Error('溢付转支出只能使用原应付款账户和同币种支出分类。')
  }
  const records = db.settings.filter(s=>s.id.startsWith(prefix))
  if (!records.length) return
  const tx = new Map(db.tx.map(t=>[t.id,t]))
  const reversed = new Set(db.tx.map(t=>t.reverses).filter(Boolean))
  const used = new Map()
  for (const r of records) {
    const a = db.accounts.find(a=>a.id===r.account), origin = tx.get(r.origin)
    if (!a || !direction(a) || a.clearingFor || a.currency!==r.currency ||
        r.id!==prefix+r.origin || !eligible(origin,reversed) || delta(origin,a)<=0 ||
        !Array.isArray(r.payments) || typeof r.person!=='string' || typeof r.stopped!=='boolean')
      throw Error('请先解除原交易的追踪，再删除、冲销或更改往来账户。')
    let balance = delta(origin,a)
    if(r.schedule!==undefined){
      let prior=''
      if(!Array.isArray(r.schedule)||r.schedule.some(p=>{
        const bad=!Number.isSafeInteger(p.amount)||p.amount<=0||!/^\d{4}-\d\d-\d\d$/.test(p.date)||
          !Number.isFinite(Date.parse(p.date))||new Date(p.date).toISOString().slice(0,10)!==p.date||
          p.date<origin.date||p.date<=prior
        prior=p.date
        return bad
      })||sum(r.schedule,p=>p.amount)!==balance)throw Error('请按日期递增填写各期，日期不得早于确认日，各期金额合计须等于原额。')
    }
    const seen = new Set()
    for (const item of r.payments) {
      const payment = tx.get(item.tx)
      if (!eligible(payment,reversed) || payment.date<origin.date || seen.has(item.tx) ||
          !Number.isSafeInteger(item.amount) || item.amount<=0)
        throw Error('收还记录已关联，请核对日期或先解除关联。')
      seen.add(item.tx)
      const prior = used.get(item.tx)
      const total = (prior?.total || 0) + item.amount
      if ((prior && prior.account!==a.id) || total > -delta(payment,a))
        throw Error('分配金额超过本笔收还金额，请先核对关联。')
      used.set(item.tx,{account:a.id,total})
      balance -= item.amount
    }
    if (balance<0) throw Error('收还金额超过原额，请先核对关联。')
  }
}

function put(db, row, patch) {
  const updated = {...row.record,...patch}
  const index = db.settings.findIndex(s=>s.id===updated.id)
  if (index<0) db.settings.push(updated)
  else db.settings[index]=updated
}

export function trackingRows(db, a, include, today) {
  const records = new Map(db.settings.filter(s=>s.id.startsWith(prefix)).map(s=>[s.origin,s]))
  const reversed = new Set(db.tx.map(t=>t.reverses).filter(Boolean))
  const excluded=new Set(db.tx.filter(t=>t.date<=today && t.receivableCleanup?.account===a.id)
    .flatMap(t=>[t.id,...t.receivableCleanup.transactions]))
  const roots = [], payments = new Map(), references = new Map()
  let balance = 0
  for (const t of db.tx) {
    if (t.date>today) continue
    const n = delta(t,a)
    if (!n || !include(t)) continue
    balance+=n
    if (t.receivableCleanup || !eligible(t,reversed)) continue
    const party = t.original?.party
    if (n<0) {
      payments.set(t.id,{t,party,amount:-n,left:-n})
      continue
    }
    const record = records.get(t.id) || {id:prefix+t.id, origin:t.id, account:a.id,
      currency:a.currency, person:'', stopped:false, payments:[]}
    const root = {t,party,amount:n,left:n,record,history:[],tracked:records.has(t.id)}
    roots.push(root)
    if (t.original?.id)
      references.set(t.original.id,references.has(t.original.id) ? null : root)
  }
  // Only an explicit import reference can link a payment. A shared name, date or amount cannot.
  const linked = new Map()
  for (const row of roots) {
    row.name = row.record.person
    for (const allocation of row.record.payments) {
      const p = payments.get(allocation.tx)
      if (!p) continue
      row.left-=allocation.amount
      p.left-=allocation.amount
      row.history.push({t:p.t,amount:allocation.amount})
    }
  }
  for (const p of payments.values()) {
    const row = p.t.original?.related && references.get(p.t.original.related)
    if (!row || records.has(row.t.id) || p.left!==p.amount || p.t.date<row.t.date ||
        (row.party && p.party && row.party!==p.party)) continue
    if (!linked.has(row)) linked.set(row,[])
    linked.get(row).push(p)
  }
  for (const [row,group] of linked) {
    if (sum(group,p=>p.amount)>row.left) continue
    for (const p of group) {
      row.record.payments.push({tx:p.t.id,amount:p.amount})
      row.history.push({t:p.t,amount:p.amount})
      row.left-=p.amount
      p.left=0
    }
  }
  const recent = (a,b)=>b.t.date.localeCompare(a.t.date)
  for (const row of roots) row.history.sort(recent)
  return {balance, roots:roots.filter(r=>!excluded.has(r.t.id)).sort(recent), credits:[...payments.values()].filter(p=>p.left && !excluded.has(p.t.id)).sort(recent)}
}

// Link by transaction ID only. Existing books are never backfilled on read.
export function trackAdvance(db,t,id) {
  const a=db.accounts.find(x=>x.id===id)
  if (a?.kind!=='应收款' || a.clearingFor || a.type!=='asset') return
  db.settings.push({id:prefix+t.id,origin:t.id,account:id,currency:a.currency,
    person:t.merchant || '',stopped:false,payments:[]})
}

export function allocateSettlement(db,t,account,origin) {
  const a=db.accounts.find(x=>x.id===account)
  if(!a || !direction(a) || a.clearingFor) throw Error('请选择往来账户')
  const r=trackingRows(db,a,()=>true,t.date).roots.find(x=>x.t.id===origin)
  const amount=-delta(t,a)
  if(!r || !r.tracked || r.record.stopped || amount<=0 || amount>r.left)
    throw Error('请核对原交易、收还日期及剩余金额。')
  put(db,r,{payments:[...r.record.payments,{tx:t.id,amount}]})
}

export function receivableAction(u,t) {
  const {db,button:b}=u
  const origin=db.settings.find(s=>s.id.startsWith(prefix) && s.payments.some(p=>p.tx===t.id))
  if (origin && db.accounts.some(a=>a.id===origin.account && a.kind==='应收款'))
    return db.settings.filter(s=>s.account===origin.account && s.id.startsWith(prefix) && s.payments.some(p=>p.tx===t.id))
      .map(s=>b('原付款 · '+db.tx.find(x=>x.id===s.origin).memo,()=>u.detail(s.origin),'link')).join('')
  if (t.lines.length!==2 || t.date>u.today || db.settings.some(s=>s.id===prefix+t.id)) return ''
  const a=db.accounts.find(x=>x.kind==='应收款' && !x.archived && !x.clearingFor && delta(t,x)>0)
  if (!a || !t.lines.some(l=>cents(l.amount)<0 && db.accounts.some(x=>x.id===l.account && (isCash(x)||x.kind==='信用卡')))) return ''
  const row=trackingRows(db,a,()=>true,u.today).roots.find(x=>x.t===t)
  if (!row?.left) return ''
  return b('追踪这笔垫付',()=>u.modal('追踪这笔垫付',u.esc(t.memo)+' · '+u.money(row.left/100,a.currency)+
    '<p>关联原付款，不新增流水。</p>',()=>u.save(d=>put(d,row,{})),'确认追踪'),'link')
}

export function partyGroups(u,accounts,include) {
  const date=u.to, groups=new Map(), closed=[], future=[]
  function add(a,r,name,key,kind='origin') {
    if(!groups.has(key)) groups.set(key,{name,key,items:[],amounts:new Map()})
    const g=groups.get(key)
    g.items.push({a,r,kind})
    g.amounts.set(a.currency,(g.amounts.get(a.currency)||0)+r.left)
  }
  for(const a of accounts) {
    if(a.clearingFor) {
      for(const t of u.db.tx.filter(t=>t.pending?.clearing===a.id && t.date<=date)) {
        const paid=u.db.tx.find(p=>p.paidFor===t.id && p.date<=date)
        const value=delta(t,a)
        if(paid) closed.push({a,r:{t,amount:value,history:[{t:paid,amount:value}]}})
        else add(a,{t,left:value,name:t.merchant,tracked:true},t.merchant||t.memo||'待收付',t.merchant?'person:'+t.merchant:'person:pending:'+t.id,'pending')
      }
      continue
    }
    const {roots,credits,balance}=trackingRows(u.db,a,t=>include(t,a),date)
    for(const r of roots) {
      if(!r.left) closed.push({a,r})
      else add(a,r,r.name || '待确认对象',r.name?'person:'+r.name:'unknown')
    }
    for(const p of credits) add(a,{...p,left:-p.left},a.type==='asset'?'待关联收款':'待关联还款','credits','credit')
    const residue=balance-sum(roots,r=>r.left)+sum(credits,p=>p.left)
    if(residue) add(a,{left:residue},'其他账面调整','adjust','adjust')
    const scheduled=new Set(u.db.settings.filter(x=>x.id.startsWith(prefix)&&x.account===a.id&&!x.stopped).map(x=>x.origin))
    for(const t of u.db.tx) if(t.date>date && scheduled.has(t.id) && include(t,a)) future.push({a,r:{t,amount:delta(t,a)}})
  }
  return {groups:[...groups.values()],closed,future}
}

// Keep the original journal intact. Reconcile only the untracked net balance.
export function cleanupPreview(db,accounts,date) {
  const rows=[]
  for(const a of accounts) {
    if(a.kind!=='应收款'||a.type!=='asset'||a.archived||a.clearingFor) continue
    const {roots,credits,balance}=trackingRows(db,a,()=>true,date)
    const tracked=roots.filter(r=>r.tracked && !r.record.stopped && r.left)
    const other=roots.filter(r=>(!r.tracked || r.record.stopped) && r.left)
    const keep=sum(tracked,r=>r.left), amount=balance-keep
    if(amount<=0 || amount!==sum(other,r=>r.left)-sum(credits,p=>p.left)) continue
    rows.push({account:a.id,currency:a.currency,amount,keep,count:tracked.length,
      transactions:[...other,...credits].map(r=>r.t.id).sort(),
      remaining:Object.fromEntries([...other,...credits].map(r=>[r.t.id,r.record?r.left:-r.left]))})
  }
  return rows.sort((a,b)=>a.account.localeCompare(b.account))
}

export function applyCleanup(db,accounts,date,preview,id) {
  const rows=cleanupPreview(db,db.accounts.filter(a=>accounts.some(x=>x.id===a.id)),date)
  if(!rows.length || JSON.stringify(rows)!==JSON.stringify(preview)) throw Error('应收记录已变化，请重新核对')
  for(const {account,currency,amount,transactions,remaining} of rows) {
    const a=db.accounts.find(x=>x.id===account)
    let eq=db.accounts.find(x=>x.type==='equity' && x.kind==='余额调整' && !x.archived &&
      x.owner===a.owner && x.currency===currency && JSON.stringify(x.shares||{})===JSON.stringify(a.shares||{}))
    if(!eq) {
      eq={id:id(),type:'equity',kind:'余额调整',name:'余额调整 · '+currency,owner:a.owner,currency,shares:a.shares}
      db.accounts.push(eq)
    }
    db.tx.push({id:id(),date,flow:'adjustment',memo:'历史应收款调整 · '+currency,
      receivableCleanup:{account,transactions,remaining},
      lines:[{account,amount:decimal(-amount)},{account:eq.id,amount:decimal(amount)}]})
  }
}

export function listAmount(u,value,code) {
  const tone=value<0?' owed':value>0?' creditBalance':''
  return '<span class="rowAmount'+tone+'"><span class="unitCode">'+u.esc(code)+'</span> '+u.money(value/100,code)+'</span>'
}

export function listGroup(u,{card,key,title,amount,items,render,more,extra='',manage=''}) {
  const attrs=card?'class="partyRow partCard" data-card="'+u.esc(card)+'"':'class="partyRow" data-sort-id="'+u.esc(key)+'"'
  const count=items.length+' 笔'
  const badge=card?u.button(count,more,'link partFilter').replace('<button','<button title="查看该卡全部分期" aria-label="查看该卡全部分期"'):'<small>'+count+'</small>'
  const limit=more?3:items.length
  return '<details '+attrs+(more?'':' open')+'><summary><span>'+title+(items.length?badge:'')+'</span><b>'+amount+'</b></summary>'+
    items.slice(0,limit).map(render).join('')+extra+(items.length>limit?u.button('… 还有 '+(items.length-limit)+' 笔',more,'link partyMore'):manage)+'</details>'
}

export function partyList(u,accounts,include,manage,summary=false) {
  const {button:b,money,esc:e,modal,db}=u
  const {groups,closed}=partyGroups(u,accounts,include)
  const fmt=(n,c)=>c+' '+money(n/100,c)
  const link=t=>b(t.date+' · '+(t.memo||'查看原交易'),()=>u.detail(t.id),'link')
  const read=({a,r})=>'<article class="trEntry">'+link(r.t)+' · '+fmt(r.amount??r.left,a.currency)+
    (r.history||[]).map(p=>'<div>已关联 '+link(p.t)+' · '+fmt(p.amount,a.currency)+'</div>').join('')+'</article>'
  const open=(g,page=0)=>{
    const size=20, pages=Math.ceil(g.items.length/size)
    const navigation=pages>1?'<div class="spread">'+(page?b('上一页',()=>open(g,page-1),'link'):'<span></span>')+
      '<span>'+(page+1)+' / '+pages+'</span>'+(page+1<pages?b('下一页',()=>open(g,page+1),'link'):'<span></span>')+'</div>':''
    const editors=new Map()
    const rows=g.items.slice(page*size,(page+1)*size).map(({a,r,kind})=>{
      if(kind==='adjust') return b(a.currency+' · 查看账户明细',()=>u.openLedger(a.id),'link')
      if(u.to!==u.today || a.clearingFor) return read({a,r})
      if(!editors.has(a)) editors.set(a,accountTracking(u,a,t=>include(t,a),()=>open(g,page)))
      const editor=editors.get(a)
      return kind==='credit'?'<article class="trEntry">'+link(r.t)+' · '+fmt(r.left,a.currency)+
        b('分配',()=>editor.allocate({...r,left:-r.left}),'link')+'</article>':editor.entry(r)
    })
    modal(g.name,'<p class="muted">截至 '+u.to+' · 原币全额 · 点击摘要查看原交易</p>'+navigation+rows.join('')+[...editors.values()].map(x=>x.convert).join(''))
  }
  function archive(name,list){
    if(!list.length)return ''
    const entry=({a,r})=>u.today===u.to && r.record?
      b(r.t.date+' · '+(r.name||r.t.memo||'往来')+' · '+fmt(r.amount,a.currency),()=>open({name:r.name||'已结清',items:[{a,r,kind:'origin'}]}),'link'):read({a,r})
    if(!u.partyType)return '<details><summary>'+name+' · '+list.length+' 笔</summary>'+list.map(entry).join('')+'</details>'
    list.sort((a,b)=>b.r.t.date.localeCompare(a.r.t.date))
    return '<details class="settled partyRow"><summary>'+name+' · '+list.length+' 笔</summary>'+
      list.map(item=>line(item,true)).join('')+'</details>'
  }
  function balance(n,c){
    if(!u.desktop)return fmt(n,c)
    return listAmount(u,accounts[0].type==='liability'?-n:n,c)
  }
  const amounts=values=>[...values].map(([c,n])=>balance(n,c)).join('　')
  function line(item,settled=false){
    const {a,r}=item,t=r.t
    const title=settled?[r.name,t.memo].filter(Boolean).join(' · '):t.memo
    const click=()=>settled?open({name:r.name||'已结清',items:[{...item,kind:'origin'}]}):u.detail(t.id)
    if(r.record&&(r.tracked||r.record.schedule||r.history.length)){
      const parts=installments(r)
      const links=items=>items.map(p=>'<div>'+link(p.t)+'<b>'+fmt(p.amount,a.currency)+'</b></div>').join('')
      return '<details class="dueItem"><summary><span>'+e(title||'往来')+'<small>'+t.date+
        (parts.length?' · 已结 '+parts.filter(p=>!p.left).length+'/'+parts.length+' 期':'')+'</small></span><b>'+
        (settled?fmt(r.amount,a.currency):balance(r.left,a.currency))+'</b></summary>'+
        '<div>'+b('原交易',()=>u.detail(t.id),'link')+b('查看与结算',()=>open({name:r.name||t.memo,items:[{...item,kind:'origin'}]}),'link')+'</div>'+
        (parts.length?parts.map(p=>'<div><span>'+p.date+' · '+(!p.left?'已结清':p.left<p.amount?'部分结算':'待结算')+
          '</span><b>'+fmt(p.left||p.amount,a.currency)+'</b></div>'+links(p.links)).join(''):links(r.history))+'</details>'
    }
    return b('',click,'link partyLine').replace('</button>',()=>'<time>'+t.date+'</time><span>'+
      e(title||'查看原交易')+'</span><b>'+(settled?fmt(r.amount,a.currency):balance(r.left,a.currency))+'</b></button>')
  }
  const row=g=>{
    g.items.sort((a,b)=>(b.r.t?.date||'').localeCompare(a.r.t?.date||''))
    if(summary || (u.partyType && active.includes(g))){
      return listGroup(u,{key:g.key||'origin:'+g.items[0].r.t.id,title:e(g.name),amount:amounts(g.amounts),
        items:g.items,render:item=>line(item),more:summary?()=>u.go(receivable?'receivables':'payables'):null,
        manage:summary?'':b('管理',()=>open(g),'link partyMore')})
    }
    return b('',()=>open(g),'link partyRow').replace('<button ',()=>'<button data-sort-id="'+e(g.key||'origin:'+g.items[0].r.t.id)+'" ').replace('</button>',()=>
      '<span>'+e(g.name)+'<small>'+(summary?'':' · ')+g.items.length+' 笔</small></span><b>'+amounts(g.amounts)+(summary?'':' ›')+'</b></button>')
  }
  const allTransactions=!u.partyType && u.openLedger?b('全部交易 ›',()=>u.openLedger('',accounts[0].kind),'link'):''
  const receivable=accounts.every(a=>a.kind==='应收款')
  const active=[], totals=new Map(), available=[], other=[]
  const tracked=({r,kind})=>r.tracked&&!r.record?.stopped
  function subset(group,items){
    const values=new Map()
    for(const {a,r} of items)values.set(a.currency,(values.get(a.currency)||0)+r.left)
    return {...group,items,amounts:values}
  }
  for(const g of groups){
    const items=g.items.filter(tracked)
    for(const item of items){
      const {a,r}=item
      totals.set(a.currency,(totals.get(a.currency)||0)+r.left)
      if(!r.name&&item.kind==='origin')active.push({name:r.t.memo||r.t.date,items:[item],amounts:new Map([[a.currency,r.left]])})
    }
    if(items.length&&g.key.startsWith('person:'))active.push(subset(g,items))
    const remaining=g.items.filter(item=>!tracked(item))
    if(remaining.length)other.push(subset(g,remaining))
    available.push(...remaining.filter(({r,kind})=>kind==='origin'&&!r.tracked))
  }
  if(summary){
    return {html:'<div class="partyList partyPreview">'+
      (active.map(row).join('')||'<p class="muted">暂无'+accounts[0].kind+'</p>')+'</div>',hasNamed:!!active.length}
  }
  if(receivable) {
    const batch=()=>modal('从交易添加应收款',
      '<label>每行填写日期、币种、金额和可选的姓名，用空格分隔<textarea name="entries" rows="8" required placeholder="2026-01-01 USD 10.00"></textarea></label><p>仅关联唯一匹配的未追踪交易，不新增交易或修改余额。</p>',
      v=>{
        const seen=new Set()
        const rows=v.entries.trim().split(/\r?\n/).map(line=>{
          const [date,currency,amount,...name]=line.trim().split(/\s+/)
          const matches=available.filter(({a,r})=>a.currency===currency && r.t.date===date && r.left===cents(amount))
          if(matches.length!==1 || seen.has(matches[0].r.t.id)) throw Error('未找到唯一交易或重复选择，请核对 '+line)
          const {r,a}=matches[0]
          seen.add(r.t.id)
          return {r,a,person:name.join(' ')}
        })
        modal('核对追踪项目',rows.map(({r,a,person})=>'<p>'+e(r.t.date+' · '+r.t.memo+' '+person)+'　'+fmt(r.left,a.currency)+'</p>').join(''),
          ()=>u.save(d=>rows.forEach(({r,person})=>put(d,r,{person}))),'确认追踪 '+rows.length+' 笔')
      },'核对交易')
    const add=u.to===u.today && available.length?b('从交易添加',batch,'link'):''
    const preview=u.to===u.today?cleanupPreview(db,accounts,u.today):[]
    const history=db.tx.filter(t=>t.date<=u.to && t.receivableCleanup && accounts.some(a=>a.id===t.receivableCleanup.account))
    const details=x=>{
      const a=accounts.find(a=>a.id===x.account)
      const ids=new Set(x.transactions)
      const entries=db.tx.filter(t=>ids.has(t.id)).sort((a,b)=>b.date.localeCompare(a.date))
      return '<details><summary>查看涉及的 '+entries.length+' 笔交易</summary>'+
        entries.map(t=>'<div class="spread">'+link(t)+'<b>'+fmt(x.remaining[t.id],a.currency)+'</b></div>').join('')+'</details>'
    }
    const stopped=groups.flatMap(g=>g.items.filter(({r})=>r.record?.stopped))
    const reconcile=b('应收核对',()=>modal('应收核对',
      '<p>'+e(u.to)+' · 原币全额</p>'+accounts.map(a=>{
        if(a.clearingFor) {
          const n=sum(groups.flatMap(g=>g.items.filter(x=>x.a===a)),x=>x.r.left)
          return n?'<p>'+e(a.name)+' · 待收 '+fmt(n,a.currency)+'</p>':''
        }
        const {balance,roots}=trackingRows(db,a,t=>include(t,a),u.to)
        const keep=sum(roots.filter(r=>r.tracked && !r.record.stopped),r=>r.left)
        if(!balance && !keep) return ''
        return '<p>'+e(a.name)+' · 账面 '+fmt(balance,a.currency)+' · 追踪 '+fmt(keep,a.currency)+' · '+
          (balance===keep?'已一致':('差额 '+fmt(balance-keep,a.currency)))+'</p>'
      }).join('')+
      stopped.map(item=>b('已停止 · '+(item.r.t.memo||item.r.t.date),()=>open({name:'已停止',items:[item]}),'link')).join('')+
      (preview.length?'<h3>可调整差额</h3><p>保留追踪中的款项。调整减少资产和净资产，不产生收支或现金变动。</p>':'')+
      preview.map(x=>'<article class="trEntry"><strong>'+e(accounts.find(a=>a.id===x.account).name)+'</strong><p>账面 '+fmt(x.amount+x.keep,x.currency)+
        ' · 保留 '+x.count+' 笔 '+fmt(x.keep,x.currency)+'</p><b>核销 '+fmt(x.amount,x.currency)+'</b>'+details(x)+'</article>').join('')+
      (preview.length?'<p>原交易全部保留。请确认以上差额均无需继续追收。</p>':'')+
      (history.length?'<h3>调整记录</h3>'+history.map(t=>'<article class="trEntry">'+link(t)+' · '+
        fmt(-cents(t.lines[0].amount),accounts.find(a=>a.id===t.receivableCleanup.account).currency)+details(t.receivableCleanup)+'</article>').join(''):''),
      preview.length?()=>u.save(d=>applyCleanup(d,accounts,u.today,preview,u.id)):null,'确认调整应收款'),'link')
    const html='<div class="partyList"><div class="spread"><strong>追踪中　'+amounts(totals)+'</strong>'+add+reconcile+'</div>'+
      (active.map(row).join('')||'<p class="muted">暂无追踪中的应收款</p>')+
      archive('已结清',closed.filter(({a,r})=>a.clearingFor||r.tracked))+allTransactions+'</div>'
    return {html,hasNamed:active.length>0}
  }
  const reviewGroups=u.partyType?other:groups
  const known=reviewGroups.filter(g=>g.key.startsWith('person:'))
  const pending=reviewGroups.filter(g=>!g.key.startsWith('person:'))
  const net=new Map()
  for(const g of pending) for(const [c,n] of g.amounts) net.set(c,(net.get(c)||0)+n)
  const review=pending.length?'<details class="partyReview"><summary>待核对净额　'+amounts(net)+'</summary>'+
    '<small>以下原交易与收还款尚未完全匹配，已按净额计入余额。请先关联已有交易。</small>'+pending.map(row).join('')+'</details>':''
  const html='<div class="partyList">'+(u.partyType?'<h3>追踪中</h3>'+(active.map(row).join('')||'<p class="muted">暂无追踪中的应付款</p>')+'<h3>核对与管理</h3>':'')+(known.map(row).join('')+review||'<p class="muted">暂无待核对款项</p>')+
    archive('已结清',closed)+allTransactions+
    '<details><summary>账户管理与记账 · 原币全额</summary>'+accounts.map(manage).join('')+'</details></div>'
  return {html,hasNamed:known.length>0}
}

function accountTracking(u, a, include, reopen) {
  const {db,button:b,field:f,modal,save,esc:e,today} = u
  const receivable = a.type==='asset', action = receivable?'收款':'还款', done = receivable?'已收':'已还'
  const money = n=>a.currency+' '+u.money(n/100,a.currency)
  const detail = t=>b(t.memo || '查看流水',()=>u.detail(t.id),'link')
  const back=()=>'<span data-account-leave>'+b('返回追踪',reopen,'link')+'</span>'
  const {roots,credits,balance} = trackingRows(db,a,include,today)
  const open = row=>row.left && !row.record.stopped
  const context = row=>'<div class="trContext"><strong>'+e(row.name || row.t.memo)+'</strong><small>'+
    row.t.date+' · '+e(row.t.memo)+' · 剩余 '+money(row.left)+'</small></div>'
  let submitted=false
  function commit(change) {
    if (submitted) return false
    save(change)
    submitted=true
  }
  function nameRows(rows) {
    const first=rows[0]
    const names=[...new Set(roots.map(r=>r.record.person).filter(Boolean))]
    modal('设置对象',context(first)+(rows.length>1?'<p>同时修改该对象的 '+rows.length+' 笔原交易。</p>':'')+
      '<label>对象名称<input name="person" maxlength="60" required list="trNames" value="'+e(first.record.person)+'"></label>'+
      '<datalist id="trNames">'+names.map(n=>'<option value="'+e(n)+'"></option>').join('')+'</datalist>'+
      '<p class="muted">同名对象在同一状态下合并展示。'+
      (rows.some(r=>!r.tracked && r.left)?'保存后开始追踪未结清的款项。':'')+'原流水保留。</p>'+back(),
      v=>{
        const person=v.person.trim()
        if (!person) throw Error('请填写对象名称')
        return commit(d=>rows.forEach(row=>put(d,row,{person})))
      })
  }
  function stop(row) {
    const stopped=row.tracked && !row.record.stopped
    const label=!row.tracked?'开始追踪':stopped?'停止追踪':'恢复追踪'
    modal(label, context(row)+'<p>只修改追踪状态。余额和已关联的流水都会保留。</p>'+back(),
      ()=>commit(d=>put(d,row,{stopped})),label)
  }
  function detach(row,p) {
    modal('解除关联',context(row)+'<p>'+p.t.date+' · '+e(p.t.memo)+' · '+money(p.amount)+
      '</p><p>原流水保留，解除关联的金额可重新分配。</p>'+back(),
      ()=>commit(d=>put(d,row,{payments:row.record.payments.filter(x=>x.tx!==p.t.id)})),'解除关联')
  }
  function untrack(row) {
    modal('移除追踪信息',context(row)+'<p>清除这笔原交易的手动设置，保留全部原流水和导入关系。</p>'+back(),
      ()=>commit(d=>{d.settings=d.settings.filter(s=>s.id!==row.record.id)}),'确认移除')
  }
  function allocate(p, selected) {
    const options=roots.filter(r=>open(r) && r.t.date<=p.t.date && !r.history.some(x=>x.t.id===p.t.id))
    if (selected) options.sort((a,b)=>+(b===selected)- +(a===selected))
    modal('分配已有'+action,'<div class="trContext"><strong>'+e(p.t.memo)+'</strong><small>'+p.t.date+
      ' · 未分配 '+money(p.left)+'</small></div><p class="muted">可分给多笔往来。留空跳过，只关联原流水。</p>'+
      '<div class="trAllocate">'+options.map((r,i)=>'<label><span>'+e(r.name || '待指定对象')+
        '<small>'+r.t.date+' · '+e(r.t.memo)+' · 剩余 '+money(r.left)+'</small></span>'+
        '<input name="part'+i+'" type="number" min="0" value="'+(r===selected?decimal(Math.min(r.left,p.left)):'')+'" max="'+decimal(Math.min(r.left,p.left))+'" step="0.01" placeholder="0.00"></label>').join('')+
      '</div>'+(options.length?'':'<p>没有可分配的往来。请核对日期或恢复追踪。</p>')+back(),
      options.length?v=>{
        const split=options.map((r,i)=>({r,n:cents(v['part'+i] || '0')})).filter(x=>x.n)
        if (!split.length || sum(split,x=>x.n)>p.left) throw Error('请填写分配金额，合计不能超过 '+money(p.left))
        return commit(d=>{
          for (const {r,n} of split) put(d,r,{payments:[...r.record.payments,{tx:p.t.id,amount:n}]})
        })
      }:undefined,'确认关联')
  }
  function choosePayment(row) {
    const options=credits.filter(p=>p.t.date>=row.t.date && !row.history.some(x=>x.t.id===p.t.id))
    modal('关联已有'+action,context(row)+'<p class="muted">选择一笔已有流水，再分配金额。</p>'+
      options.map(p=>'<div class="trLine"><div>'+e(p.t.memo)+'<small>'+p.t.date+'</small></div><b>'+
        money(p.left)+'</b>'+b('分配',()=>allocate(p,row),'link')+'</div>').join('')+back())
  }
  function pay(row) {
    const banks=db.accounts.filter(x=>!x.archived && !x.wealth && !x.clearingFor &&
      (receivable ? isCash(x) || x.kind==='信用卡' : isCash(x) && !x.broker && x.currency===a.currency) &&
      (!u.member || x.owner===u.member || x.shares?.[u.member]))
    if (!banks.length) return modal('记录'+action,context(row)+'<p>请先添加可用的'+(receivable?'':' '+a.currency+' ')+'资金账户。</p>'+back())
    const id=u.id()
    modal('记录'+action,context(row)+'<div class="fields">'+
      f(receivable?'收款账户':'付款账户','bank','', 'select',[['','请选择账户'],...banks.map(x=>[x.id,x.name+' · '+x.currency])])+
      f('实际'+action+'日','date',today,'date')+
      f((receivable?'本次收回':action+'金额')+' · '+a.currency,'amount',decimal(installments(row).find(p=>p.left)?.left||row.left),'number')+
      (receivable?'<label hidden><span></span><input type="number" name="received" min="0.01" step="0.01" disabled><small></small></label>':'')+
      '<div class="trAfter"><small>本次后剩余</small><strong></strong></div></div>'+
      '<p class="muted">确认后新增一笔实际流水，不再计入收入或支出。已有流水请直接关联。</p>'+back(),
      (v,form)=>{
        const amount=cents(v.amount)
        const bank=banks.find(x=>x.id===v.bank)
        if (!bank) throw Error('请选择'+action+'账户')
        if (!v.date || v.date<row.t.date || v.date>today) throw Error('请选择从发生日到今天的日期')
        if (amount<=0 || amount>row.left) throw Error('金额须大于零且不能超过剩余金额')
        const cross=bank.currency!==a.currency
        const n=cross?cents(v.received):receivable?amount:-amount
        if (cross && n<=0) throw Error('请填写实际到账金额')
        const same=db.tx.some(t=>t.date===v.date && delta(t,a)===-amount &&
          t.lines.some(l=>l.account===v.bank && cents(l.amount)===n))
        if (same && !form.elements.separate?.checked) {
          if (!form.elements.separate) {
            form.querySelector('.error').insertAdjacentHTML('beforebegin',
              '<label><input name="separate" type="checkbox"> 确认是另一笔独立的'+action+'</label>')
            form.addEventListener('input',ev=>{
              if (ev.target!==form.elements.separate) form.elements.separate.checked=false
            })
          }
          throw Error('已有相同日期、账户和金额的流水。请先核对是否可以直接关联。')
        }
        return commit(d=>{
          d.tx.push({id,date:v.date,flow:receivable?'operating':'financing',memo:action+' · '+(row.record.person || row.t.memo),
            ...(cross?{fx:rate(amount,n),localFx:true}:{}),
            lines:[{account:v.bank,amount:decimal(n)},{account:a.id,amount:decimal(receivable?-amount:amount)}]})
          put(d,row,{payments:[...row.record.payments,{tx:id,amount}]})
        })
      },'确认'+action)
    const form=document.querySelector('dialog form')
    Object.assign(form.elements.date,{required:true,min:row.t.date,max:today})
    Object.assign(form.elements.amount,{required:true,min:'0.01',max:decimal(row.left),step:'0.01'})
    const rate=(amount,n)=>(a.currency==='USD'?n/amount:amount/n).toFixed(12)
    const received=form.elements.received
    const refresh=()=>{
      const amount=form.elements.amount
      if (received && !received.disabled) received.parentElement.querySelector('small').textContent=
        amount.validity.valid && received.validity.valid?'1 USD = '+Number(rate(cents(amount.value),cents(received.value)))+' CNY · 仅本笔':''
      form.querySelector('.trAfter strong').textContent=amount.validity.valid?money(row.left-Math.round(amount.valueAsNumber*100)):'—'
    }
    if (received) {
      received.oninput=refresh
      form.elements.bank.onchange=()=>{
        const bank=banks.find(x=>x.id===form.elements.bank.value)
        const cross=!!bank && bank.currency!==a.currency
        received.parentElement.hidden=received.disabled=!cross
        received.required=cross
        received.value=''
        received.parentElement.querySelector('span').textContent=cross?'实际到账 · '+bank.currency:''
        refresh()
      }
    }
    form.elements.amount.oninput=refresh
    refresh()
  }
  function entry(row) {
    const {t,record:r,left,history}=row
    const destination=p=>{
      if (!receivable) return ''
      const line=p.t.lines.find(l=>l.account!==a.id && cents(l.amount)>0)
      const target=db.accounts.find(x=>x.id===line?.account)
      return target?' · '+e(target.name)+(target.currency!==a.currency?' · 整笔到账 '+u.money(+line.amount,target.currency):''):''
    }
    const state=!left?'已结清':r.stopped?'已停止':action==='收款'?'待收':'待还'
    const links=credits.some(p=>p.t.date>=t.date && !history.some(x=>x.t.id===p.t.id))
    return '<article class="trEntry"><div class="trLine"><div>'+detail(t)+'<small>'+e(row.name?row.name+' · ':'')+t.date+' · 原额 '+money(row.amount)+
      ' · '+done+' '+money(row.amount-left)+'</small></div><b>'+state+' '+money(left)+'</b></div>'+
      (history.length?'<details class="trHistory"><summary>'+action+'历史 · '+history.length+' 笔</summary>'+
        history.map(p=>'<div class="trLine"><div>'+detail(p.t)+'<small>'+p.t.date+destination(p)+'</small></div><b>'+
          money(p.amount)+'</b>'+b('解除关联',()=>detach(row,p),'link')+'</div>').join('')+'</details>':'')+
      '<div class="row trTools">'+(!row.name?b('指定对象',()=>nameRows([row]),'secondary'):'')+
      (open(row)&&!a.archived?b('结算计划',()=>modal('结算计划',context(row)+scheduleField(r.schedule),
        v=>commit(d=>put(d,row,{schedule:parseSchedule(v.schedule)}))),'secondary'):'')+
      (open(row) && !a.archived?b('记录'+action+' / 结清',()=>pay(row),'secondary'):'')+
      (open(row) && links?b('关联已有'+action,()=>choosePayment(row),'link'):'')+
      (left?b(!row.tracked?'开始追踪':r.stopped?'恢复追踪':'停止追踪',()=>stop(row),'link'):'')+
      (row.name?b('修改对象',()=>nameRows([row]),'link'):'')+
      (row.tracked?b('移除追踪信息',()=>untrack(row),'link'):'')+
      '</div></article>'
  }
  const convert=!receivable && !a.archived && balance<0?
    '<div class="trConvert"><small>仅将已确认不退回的溢付计入支出。</small>'+
      b('转为支出',()=>convertCredit(u,a,include,-balance,commit,reopen),'secondary')+'</div>':''
  return {entry,allocate,convert}
}
// A backdated write-off cannot consume a credit that arose later or was already spent.
function creditLimit(tx, account, excluded, date, today) {
  let amount=0
  const later=new Map()
  for (const t of tx) {
    if (t.date>today || excluded.has(t.id)) continue
    const change=-delta(t,account)
    if (!change) continue
    if (t.date<=date) amount+=change
    else later.set(t.date,(later.get(t.date) || 0)+change)
  }
  let limit=amount
  for (const day of [...later.keys()].sort()) {
    amount+=later.get(day)
    limit=Math.min(limit,amount)
  }
  return {limit:Math.max(0,limit),current:amount}
}

function convertCredit(u, account, include, credit, commit, reopen) {
  const {db,esc:e,button:b,modal,field:f,today}=u
  const {currency}=account
  const money=n=>u.money(n/100,currency)
  // Account views filter loan principal by object identity. save() applies changes to a clone.
  const excluded=new Set(db.tx.filter(t=>!include(t)).map(t=>t.id))
  const categories=db.accounts.filter(a=>a.type==='expense' && a.currency===currency && !a.wealth && !a.broker)
  const options=categories.flatMap(a=>{
    const chain=categoryPath(db.accounts,a)
    return chain.some(x=>x.archived)?[]:[[a.id,chain.map(x=>x.name).join(' / ')]]
  })
  const parent=categories.find(a=>!a.parent && a.name==='其他支出')
  const create=u.id()
  const path='其他支出 / 结算差额'
  if (!parent || (!parent.archived && !categories.some(a=>a.parent===parent.id && a.name==='结算差额')))
    options.push([create,path+' · 新建'])
  const context='<div class="trContext"><strong>'+e(account.name)+' · '+currency+
    '</strong><small>当前溢付 '+money(credit)+' · 不含分期贷款本金</small></div>'
  function verify(data,v) {
    if (!v.date || v.date>today) throw Error('请选择今天或过去的日期。')
    const {limit,current}=creditLimit(data.tx,account,excluded,v.date,today)
    if (current!==credit) throw Error('溢付余额已变动，请重新打开追踪核对。')
    if (!limit) throw Error('该日期至今天没有持续可用的溢付，请核对日期。')
    const amount=cents(v.amount)
    if (amount<=0 || amount>limit) throw Error('从所选日期至今天，最多可转 '+money(limit)+'。')
    if (!options.some(([id])=>id===v.category)) throw Error('请选择支出分类。')
    return amount
  }
  function edit(values={date:today,amount:decimal(credit),category:''}) {
    modal('溢付转为支出',context+'<div class="fields">'+f('确认不退回的日期','date',values.date,'date')+
      f('本次支出 · '+currency,'amount',values.amount,'number')+
      '<div class="wide">'+f('支出分类','category',values.category,'select',[['','请选择分类'],...options])+
      '</div></div><p class="muted">原流水保留。仅减少溢付并记一笔非现金支出。</p>'+
      '<span data-account-leave>'+b('返回追踪',reopen,'link')+'</span>',v=>{
        const amount=verify(db,v)
        preview(v,amount)
        return false
      },'预览')
    const {date,amount,category}=document.querySelector('dialog form').elements
    Object.assign(date,{max:today,required:true})
    Object.assign(amount,{min:'0.01',max:decimal(credit),step:'0.01',required:true})
    category.required=true
  }
  function preview(v,amount) {
    const newCategory=v.category===create
    const label=newCategory ? path : options.find(([id])=>id===v.category)[1]
    const duplicate=db.tx.some(t=>t.date===v.date && delta(t,account)===amount &&
      (t.payableExpense===account.id || t.lines.some(l=>l.account===v.category && cents(l.amount)===amount)))
    const rows=[['记账日期',v.date],['支出分类',label+(newCategory?' · 确认后新建':'')],
      ['本次支出',money(amount)],['处理后溢付',money(credit-amount)],['银行余额','不变']]
    modal('确认转为支出',context+'<dl class="trConversion">'+rows.map(([k,value])=>
      '<div><dt>'+k+'</dt><dd>'+e(value)+'</dd></div>').join('')+'</dl>'+
      '<p class="muted">仅在确认这部分款项不再退回时记账。不会再次扣款或自动关联历史流水。</p>'+
      (duplicate?'<label><input type="checkbox" required name="another"> 当天已有相同金额的转支出，确认这是另一笔。</label>':'')+
      b('返回修改',()=>edit(v),'link'),answer=>{
        if (duplicate && !answer.another) throw Error('请核对当天的同额记录。')
        return commit(d=>{
          verify(d,v)
          const make=(name,parent='')=>{
            const id=u.id()
            d.accounts.push({id,name,parent,kind:'其他',currency,type:'expense',owner:u.member||''})
            return id
          }
          const category=newCategory ? make('结算差额',parent?.id || make('其他支出')) : v.category
          d.tx.push({id:u.id(),date:v.date,payableExpense:account.id,flow:'noncash',memo:'溢付转支出 · '+label,
            lines:[{account:category,amount:decimal(amount)},{account:account.id,amount:decimal(-amount)}]})
        })
      },'确认转为支出')
  }
  edit()
}

// Apply each linked payment once, oldest due date first, including early or partial payments.
export function installments(row){
  const parts=(row.record.schedule||[]).map(p=>({...p,left:p.amount,links:[]}))
  let i=0
  for(const payment of [...row.history].reverse()){
    let rest=payment.amount
    while(rest && i<parts.length){
      const part=parts[i], amount=Math.min(part.left,rest)
      part.links.push({t:payment.t,amount})
      rest-=amount
      part.left-=amount
      if(!part.left)i++
    }
  }
  return parts
}

export function settlementForecast(db,today,end,member,currency){
  const rows=[]
  const ids=new Set(db.settings.filter(r=>r.id.startsWith(prefix)&&r.schedule&&!r.stopped&&r.currency===currency).map(r=>r.account))
  for(const a of db.accounts.filter(a=>ids.has(a.id)&&(!member||a.owner===member))){
    for(const row of trackingRows(db,a,()=>true,today).roots){
      if(!row.left||row.record.stopped||!row.record.schedule)continue
      for(const p of installments(row)){
        if(!p.left||p.date>end)continue
        const value=a.type==='asset'?p.left:-p.left
        rows.push({date:p.date<today?today:p.date,value,scheduledDate:p.date,
          plan:{name:row.t.memo,origin:row.t.id,currency,owner:a.owner,nature:'principal',debt:a.id,amount:value}})
      }
    }
  }
  return rows
}

const scheduleText=parts=>parts.map(p=>p.date+' '+decimal(p.amount)).join('\n')
function scheduleField(parts=[]){
  return '<label class="dueEditor">结算计划 · 每行填写日期和金额<textarea name="schedule" rows="5" placeholder="2027-01-15 100.00">'+scheduleText(parts)+'</textarea></label>'+
    '<small>一次结算填一行，分期填多行。实际收还按最早到期顺序抵扣。留空不安排预测。</small>'
}
function parseSchedule(text){
  if(!text.trim())return undefined
  return text.trim().split(/\n/).map(line=>{
    const match=line.trim().match(/^(\d{4}-\d\d-\d\d)\s+(\d+(?:\.\d{1,2})?)$/)
    if(!match)throw Error('每行请填写日期和金额，例如 2027-01-15 100.00')
    return {date:match[1],amount:cents(match[2])}
  })
}

export function createObligation(d,id,{kind,owner,category,memo,date,person,amount,schedule,replace=[]}){
  const payable=kind==='应付款'
  const cat=d.accounts.find(a=>a.id===category&&a.type===(payable?'expense':'income')&&!a.archived)
  if(!cat||!memo||!date||!(amount>0))throw Error('请核对事项、日期、金额和分类')
  const currency=cat.currency
  let a=d.accounts.find(x=>x.kind===kind&&x.owner===owner&&x.currency===currency&&!x.clearingFor&&!x.archived)
  if(!a){
    a={id:id(),name:kind+' · '+currency,type:payable?'liability':'asset',kind,currency,owner}
    d.accounts.push(a)
  }
  const value=payable?-amount:amount
  if(d.tx.some(t=>t.date===date&&t.memo===memo&&t.lines.some(l=>l.account===a.id&&cents(l.amount)===value)))
    throw Error('已有同日同名同金额事项，请先核对')
  const origin=id()
  d.tx.push({id:origin,date,memo,flow:'noncash',lines:[{account:a.id,amount:decimal(value)},{account:category,amount:decimal(-value)}]})
  d.settings=d.settings.filter(s=>!replace.includes(s.id))
  d.settings.push({id:prefix+origin,account:a.id,origin,currency,person,payments:[],stopped:false,schedule})
  checkTracking(d)
}

export function newObligation(u,options){
  const {db,partyType:kind,field:f,member}=u, payable=kind==='应付款'
  const cats=db.accounts.filter(a=>a.type===(payable?'expense':'income')&&!a.wealth&&!a.broker&&
    (!member||a.owner===member)&&!categoryPath(db.accounts,a).some(x=>x.archived))
  u.modal('新增'+kind,'<div class="fields">'+f('对象（可选）','person')+f('事项','memo')+
    f('确认日期','date',u.today,'date')+f('总额','amount','','number')+
    f((payable?'支出':'收入')+'分类','category','','select',[['','请选择币种和分类'],...cats.map(a=>[a.id,a.currency+' · '+categoryPath(db.accounts,a).map(x=>x.name).join(' / ')])])+
    f('接替已有收付计划','replace','','select',[['','不替换'],...options.map((o,i)=>[String(i),o.label])])+'</div>'+
    scheduleField()+'<p class="muted">确认时一次计入'+(payable?'支出':'收入')+'，现金不变。选中的旧计划将由以下各期替代。</p>',
    v=>{
      const cat=cats.find(a=>a.id===v.category), option=options[v.replace]
      const schedule=parseSchedule(v.schedule)
      if(!cat||!v.date||v.date>u.today)throw Error('请选择分类和不晚于今天的确认日期')
      if(option&&(cat.currency!==option.currency||cat.owner!==option.owner||!schedule||scheduleText(schedule)!==scheduleText(option.parts)))
        throw Error('请核对原计划的币种、成员、日期和金额')
      return u.save(d=>createObligation(d,u.id,{kind,owner:cat.owner,category:cat.id,date:v.date,
        amount:cents(v.amount),memo:v.memo.trim(),person:v.person.trim(),schedule,replace:option?.ids}))
    },'确认新增')
  const form=document.querySelector('dialog form').elements
  form.replace.onchange=()=>{
    const option=options[form.replace.value]
    if(!option){
      form.schedule.value=''
      form.amount.value=''
      return
    }
    form.schedule.value=scheduleText(option.parts)
    form.amount.value=decimal(sum(option.parts,p=>p.amount))
    form.memo.value=option.name
  }
}

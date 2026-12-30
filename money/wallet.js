import {nativeBalance, cents, isCash, categoryPath} from './ledger.js'

export const title='储值卡与权益'
const motifs=[
  ['网球',/网球|tennis/i,'#2c5a1e','#eaf7d8','<ellipse cx="36" cy="30" rx="21" ry="25" transform="rotate(-32 36 30)" fill="#fff"/><path d="M22 18l31 21M18 28l27 19M30 11l25 17M26 47 46 12M36 52 55 21M20 38 34 9" stroke-width="1.5" opacity=".55"/><path d="M50 51l19 22" stroke-width="7"/><circle cx="68" cy="22" r="10" fill="#d5ea4a"/><path d="M60 17q8 4 5 14M76 27q-8-4-5-14" fill="none"/>'],
  ['滑雪',/滑雪|雪票|雪场|ski|snowboard/i,'#1d4f86','#e1f1ff','<path d="M4 66 32 20l14 20 12-14 26 40Z" fill="#9fcbf2"/><path d="M32 20 22 37l7-3 5 6 8-7ZM58 26l-7 9 6-1 5 5 4-3Z" fill="#fff"/><path d="M12 74q34 3 64-14M18 78q34 2 62-13" fill="none" stroke-width="3.5"/><circle cx="70" cy="13" r="6" fill="#ffd76a"/>'],
  ['钢琴',/钢琴|琴房|piano/i,'#2b2f52','#eceefb','<path d="M10 40Q12 12 42 12q20 0 21 15 1 9 14 10v13H10Z" fill="#5a63a8"/><rect x="10" y="46" width="68" height="16" rx="2" fill="#fff"/><path d="M20 46v16m9-16v16m10-16v16m10-16v16m9-16v16m10-16v16" stroke-width="1.5"/><path d="M18 46v9m13-9v9m10-9v9m19-9v9" stroke-width="4"/><path d="M16 62v12m56-12v12"/>'],
  ['川菜',/古月飘香|川菜|火锅|麻辣|sichuan/i,'#743112','#ffebda',
    '<path d="M35 24c-9-9 5-9 0-17m13 14c-6-7 6-9 1-16" fill="none" stroke="#e19058"/><path d="M18 41Q41 10 70 41" fill="#ffbe56"/><path d="M21 35q2-15 11-7t12 2q11-12 16 4" fill="#8bbc61"/><path d="M49 36Q65 32 68 18Q81 41 49 36M18 27q13 3 11 12Q18 36 18 27" fill="#ef5536"/><path d="M68 18q-1-7 6-7" stroke="#529546" fill="none"/><path d="M31 66v5h25v-5" fill="#ed7243"/><ellipse cx="44" cy="42" rx="34" ry="7" fill="#f77837"/><path d="M10 42q34 11 68 0C72 77 16 77 10 42" fill="#fffaf1"/><path d="M14 50q30 11 60 0" stroke="#eb6735" fill="none"/><path d="M37 56v2m14-2v2m-10 1q3 4 6 0" fill="none"/>'],
  ['镜片',/acuvue|隐形眼镜|contact lens/i,'#124679','#e2f3ff',
    '<path d="M59 6C54 18 42 28 42 38a17 17 0 0 0 34 0C76 28 65 18 59 6" fill="#65c9ff"/><path d="M69 35q3 7-4 11" stroke="white" stroke-width="4" fill="none"/><g transform="rotate(16 38 51)"><path d="M7 46c8 35 54 35 62 0" fill="#b3e4ff"/><ellipse cx="38" cy="46" rx="31" ry="10" fill="#f6fdff"/><path d="M18 44q14-6 33-1" stroke="#8cd5fa" fill="none"/></g><path d="M23 12v14m-7-7h14M76 56v10m-5-5h10"/>'],
  ['咖啡',/咖啡|coffee|starbucks/i,'#633823','#f6e8de','<path d="M60 33q31-5 11 20l-12 3M30 22q-7-6 0-14m15 14q-7-6 0-14" fill="none"/><path d="M12 30h51q0 37-25 37T12 30" fill="#fff"/><ellipse cx="37" cy="30" rx="25" ry="6" fill="#b47754"/><path d="M11 68h60"/>'],
  ['奶茶',/奶茶|boba|tea/i,'#852856','#ffeaf4','<path d="M42 29L57 7" stroke-width="6"/><path d="M21 24h45l-7 47H28Z" fill="#efbb91"/><rect x="17" y="20" width="53" height="8" rx="4" fill="white"/><path stroke-width="8" d="M34 59h1m10 4h1m7-10h1m-13-5h1"/>'],
  ['蛋糕',/蛋糕|cake|bakery/i,'#81431b','#fff2d5','<path d="M11 39l54-18 11 18v26H11Z" fill="#ffd289"/><path d="M11 39h65v10H11Z" fill="white"/><circle cx="50" cy="21" r="9" fill="#fb6459"/><path d="M50 13l6-7"/>'],
  ['购物篮',/超市|market|grocery|costco|target/i,'#155b41','#e2f6e9','<path d="M9 33h70L69 66H19Z" fill="#87d6a4"/><path d="M24 33l14-21m26 21L50 12M29 44l3 12m12-12v12m15-12-3 12" fill="none" stroke-width="4"/>'],
  ['巴士',/交通|clipper|公交|地铁/i,'#105969','#def5fa','<rect x="17" y="10" width="55" height="55" rx="11" fill="#67c7da"/><rect x="23" y="20" width="43" height="24" rx="5" fill="white"/><path d="M29 66v4m31-4v4" stroke-width="7"/><path d="M27 54h4m26 0h4" stroke="white" stroke-width="5"/>'],
  ['礼物',/礼品|gift/i,'#80334b','#ffecf1','<path d="M44 32C0 28 31-9 44 32C57-9 88 28 44 32" fill="#ff98a1"/><rect x="15" y="30" width="58" height="38" rx="5" fill="#fff"/><path d="M44 31v36M15 42h58" stroke="#ea7688" stroke-width="8"/>'],
  ['卡包',/.*/,'#51348c','#efeaff','<rect x="14" y="17" width="59" height="45" rx="9" fill="#c7b1ff" transform="rotate(-12 44 40)"/><rect x="12" y="26" width="65" height="42" rx="9" fill="#fff"/><rect x="52" y="39" width="28" height="16" rx="6" fill="#bfabff"/><circle cx="60" cy="47" r="2"/>']
]
function motif(a){
  const m=motifs.find(x=>x[0]===a.pass.art)||motifs.find(x=>x[1].test(a.name+' '+a.pass.kind))
  return m
}
function pattern(m){
  return '<svg aria-hidden="true" viewBox="0 0 88 80" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">'+m[4]+'</svg>'
}
const types=['返现卡','礼品卡','商户储值','交通卡','次卡']
const dayGap=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000

export function walletRows(db,member,date) {
  return [...db.accounts,...db.settings].filter(a=>a.pass && !a.archived && (!member||member===a.owner) && a.pass.start<=date).map(a=>{
    const p=a.pass
    const history=(p.count?p.events:db.tx.filter(t=>t.lines.some(l=>l.account===a.id))).filter(t=>t.date<=date).sort((x,y)=>y.date.localeCompare(x.date))
    const value=p.count?history.reduce((s,t)=>s+t.delta,0):nativeBalance(db,a.id,date)
    const days=p.until?dayGap(date,p.until):Infinity
    return {a,p,value,history,days,idle:dayGap(history[0]?.date||p.start,date)}
  }).sort((x,y)=>x.days-y.days||y.idle-x.idle)
}

export function passAlerts(u,add){
  for(const {a,value,days,idle,p} of walletRows(u.db,u.member,u.today)){
    if(value<=0)continue
    const amount=p.count?value+' 次':u.money(value,a.currency)
    const open=()=>u.go('wallet')
    if(days<=30)add(1,p.until,a.name+(days<0?' · 已到期':' · 即将到期'), '剩余 '+amount+(days<0?'，请核实能否延期或退款。':'，建议到期前使用。'),open)
    else if(idle>=90)add(1,u.today,a.name+' · '+idle+' 天未使用','剩余 '+amount+'，下次消费可优先使用。',open)
  }
}

export function postPass(d,a,other,change,date,memo,flow,id){
  if(!other || other.currency!==a.currency || other.id===a.id) throw Error('请选择同币种的对应科目')
  d.tx.push({id:id(),date,memo,flow,lines:[{account:a.id,amount:String(change/100)},{account:other.id,amount:String(-change/100)}]})
}
function units(v,count){
  if(!v.trim() || !Number.isFinite(+v) || +v<0 || (count&&!Number.isSafeInteger(+v)))throw Error('请填写有效的金额或整数次数')
  return count?+v:cents(v)
}
export function wallet(u,full=false,header){
  const {db,member,today,button:b,esc:e,field:f,modal,save,id,money}=u
  const date=full?today:u.to
  const rows=walletRows(db,member,date)
  const select=(label,key,list,v)=>f(label,key,v,'select',list.map(x=>[x,x]))
  const label=(a,n)=>a.pass.count?n+' 次':money(n,a.currency)
  const expiry=p=>p.until?p.until+' 到期':p.term||'有效期待确认'
  const form=body=>'<div class="passForm">'+body+'</div>'
  function setup(a,kind){
    const p=a?.pass||{},count=kind==='次卡'
    modal(a?'编辑卡片':'新增'+kind,form(
      f('名称','name',a?.name)+select('使用范围','scope',['指定商户','通用'],p.scope||(kind==='返现卡'?'通用':'指定商户'))+
      select('背景插画','art',['自动匹配',...motifs.map(x=>x[0])],p.art)+
      select('来源','source',['自行购买','商家返现','他人赠送','未指定'],p.source||(kind==='返现卡'?'商家返现':'未指定'))+
      (a?'':f('所属成员','owner',member,'select',db.members.map(m=>[m.id,m.name]))+
      (count?'':select('币种','currency',['USD','CNY'],u.currency))+
      f(count?'剩余次数':'当前余额','initial','','number'))+
      f(count?'原始次数（可留空）':'面值（可留空）','face',p.face,'number')+
      f('到期日（如有）','until',p.until,'date')+
      select('未填日期时','term',['有效期待确认','长期有效'],p.term))+
      (!a?'<p class="muted">'+(count?'仅追踪次数，不影响账面金额。':'已有卡按当前余额计入期初权益。新充值请填 0，建卡后点「充值」选择付款账户。')+'</p>':''),v=>save(d=>{
        const name=v.name.trim(),owner=a?.owner||v.owner
        if(!name||!owner)throw Error('请填写名称并选择成员')
        if([...d.accounts,...d.settings].some(x=>x.id!==a?.id&&x.name===name&&x.owner===owner))throw Error('已有同名账户，请先核对')
        if(v.face)units(v.face,count)
        const pass={...p,kind,count,art:v.art,scope:v.scope,source:v.source,face:v.face,term:v.term,until:v.until,start:p.start||today}
        const list=count?d.settings:d.accounts
        if(a){Object.assign(list.find(x=>x.id===a.id),{name,pass});return}
        const n=units(v.initial,count)
        const card={name,owner,id:id(),pass}
        list.push(card)
        if(count){pass.events=[{date:today,memo:'起始次数',delta:n}];return}
        Object.assign(card,{type:'asset',currency:v.currency,kind:'储值卡'})
        if(!n)return
        let equity=d.accounts.find(x=>x.type==='equity'&&x.kind==='期初'&&x.currency===v.currency&&x.owner===owner)
        if(!equity){
          equity={id:id(),name:'期初净资产 · '+v.currency,type:'equity',kind:'期初',currency:v.currency,owner}
          d.accounts.push(equity)
        }
        postPass(d,card,equity,n,today,name+' · 起始余额','opening',id)
      }))
  }
  function create(){
    modal('添加储值卡或权益','<div class="passActions">'+types.map(k=>b(k,()=>setup(null,k))).join('')+'</div><p>想在充值时一次记入消费？无需建卡，直接记支出。</p>'+b('直接记支出',()=>u.edit({date:today}),'link'))
  }
  function change(row,action){
    const {a,p,value}=row
    const check=action==='核对余额',top=action==='充值',gift=action==='赠送入账'
    const list=db.accounts.filter(x=>!x.archived&&x.currency===a.currency&&(!x.owner||x.owner===a.owner)&&
      (top?isCash(x)||x.kind==='信用卡':x.type===(gift?'income':'expense')))
    const field=check?'实际剩余':p.count?'次数':'金额'
    modal(a.name+' · '+action,form(f(field,'n',check?value:p.count?1:'','number')+
      (!check&&!p.count?f(top?'付款账户':gift?'收入分类':'支出分类','other','','select',[['','请选择'],...list.map(x=>[x.id,categoryPath(db.accounts,x).map(y=>y.name).join(' / ')])]):'')+
      f('备注','note'))+'<p>当前 '+label(a,value)+' · '+today+(check&&!p.count?'，仅保存核对记录，差异请查明后记账。':'')+'</p>',v=>save(d=>{
        const n=units(v.n,p.count)
        const memo=a.name+' · '+action+(v.note?' · '+v.note:'')
        if(check&&!p.count){
          if(d.reconciliations.some(x=>x.account===a.id&&x.date===today))throw Error("今日已有核对记录")
          d.reconciliations.push({id:id(),account:a.id,date:today,balance:String(n/100),memo})
          return
        }
        const current=p.count?value:cents(value)
        const delta=check?n-current:['消费','使用','到期核销'].includes(action)?-n:n
        if(!check&&!n || current+delta<0)throw Error('请核对可用余额和本次用量')
        if(p.count)d.settings.find(x=>x.id===a.id).pass.events.push({date:today,memo,delta})
        else{
          const other=list.find(x=>x.id===v.other)
          postPass(d,a,other,delta,today,memo,top?'transfer':'noncash',id)
        }
      }))
  }
  function show(row){
    const {a,p,value,history,days}=row
    const actions=p.count?['使用','增加次数','核对余额']:['消费','充值','退款','赠送入账','核对余额']
    if(days<0&&value>0)actions.push('到期核销')
    const records=history.map(t=>{
      const amount=p.count?t.delta:t.lines.filter(l=>l.account===a.id).reduce((s,l)=>s+Number(l.amount),0)
      const text=t.date+' · '+(t.memo||'交易')+'　'+label(a,amount)
      return p.count?'<p>'+e(text)+'</p>':b(text,()=>u.detail(t.id),'link passRecord')
    }).join('')
    const checks=db.reconciliations.filter(x=>x.account===a.id&&x.date<=date).map(x=>'<p>'+e(x.date)+' 核对余额 '+money(+x.balance,a.currency)+' · 账面 '+money(nativeBalance(db,a.id,x.date),a.currency)+'</p>').join('')
    modal(a.name,'<h2>'+label(a,value)+'</h2><p>'+e([p.kind,p.scope,p.source,expiry(p),p.face?'原始 '+label(a,+p.face):''].filter(Boolean).join(' · '))+'</p>'+
      (date===today?'<div class="passActions">'+actions.map(k=>b(k,()=>change(row,k))).join('')+b('编辑',()=>setup(a,p.kind),'link')+'</div>':'<p>截至 '+e(date)+'</p>')+
      '<h3>使用记录</h3>'+checks+(records||'暂无记录'))
  }
  const current=rows.filter(x=>x.value>0&&x.days>=0),rest=rows.filter(x=>x.value<=0||x.days<0)
  const grid=list=>'<div class="passGrid">'+list.map(row=>{
    const {p,a,value,days}=row,m=motif(a)
    const term=p.until||p.term==='长期有效'?expiry(p):''
    return b('',()=>show(row),'passTile').replace('<button','<button style="--ink:'+m[2]+';--paper:'+m[3]+'"').replace('</button>',()=>pattern(m)+'<span>'+e(a.name)+'</span><strong>'+label(a,value)+'</strong>'+(term?'<small'+(days<=30?' class="passSoon"':'')+'>'+e(term)+'</small>':'')+'</button>')
  }).join('')+'</div>'
  const add=date===today?b(header?'＋':'＋ 添加',create,'link fixedAction passAdd').replace('<button','<button aria-label="添加储值卡或权益" title="添加储值卡或权益"'):''
  const body=current.length?grid(full?current:current.slice(0,u.compact?4:10)):'<small>暂无使用中的卡片</small>'
  if(header)return '<details open class="panel accountGroup passPanel" data-sort-id="wallet">'+header(current.length,b('查看全部 ›',()=>u.go('wallet'),'link fixedAction')+add)+body+'</details>'
  return '<section class="panel passPanel"><div class="spread"><h2>'+title+'</h2>'+add+'</div>'+body+
    (rest.length?'<details><summary>已用完或到期 · '+rest.length+'</summary>'+grid(rest)+'</details>':'')+'</section>'
}

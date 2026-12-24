// 名單的日期是資料建檔日。忽略缺值，行政區只排序，不作硬性排除。
const val = name => document.querySelector('[name='+name+']:checked').value
const defaultCity='新北市'
const dateOf = v => Date.parse(v+'T00:00:00Z')
const localServer = document.body.hasAttribute('data-local')
let current, historyData, archive=false, page=0, changed=false, liveStatus=null
const progressKey='find-home.contact.v1'
let marks={}, stored=true
try { marks=JSON.parse(localStorage.getItem(progressKey)||'{}')||{} } catch {stored=false}
function saveMarks(){
  try{ localStorage.setItem(progressKey,JSON.stringify(marks)) }catch{ stored=false }
  if(!stored) $('#persist').textContent='瀏覽器未開放儲存，進度只在這個分頁保留。'
}
function wanted(){
  return {kind:val('kind'), sex:val('sex'), city:$('#city').value, area:$('#area').value.trim().replace(/^台/,'臺'),
    lost:$('#day').value, collar:$('#collar').value.trim(), ear:$('#ear').value,
    fur:[...document.querySelectorAll('#furs input:checked')].map(x=>x.value),wide:$('#wide').checked}
}
function conflict(a,o){
  if(a.kind!==o.kind||a.at<o.lost||(!o.wide&&a.city&&a.city!==o.city))return true
  if(a.sex&&o.sex!=='U'&&a.sex!==o.sex)return true
  if(a.fur.length&&o.fur.length&&!a.fur.some(f=>o.fur.includes(f)))return true
  if(a.ear&&o.ear==='no')return true
  return !!(o.collar&&a.collar&&a.collar!=='有'&&![...a.collar].some(c=>o.collar.includes(c)))
}
function link(t,href){
  const a=el('a','',t); a.href=href
  if(href.startsWith('http')){a.rel='noreferrer';a.target='_blank'}
  return a
}
async function copyText(t,b){
  const normal=b.dataset.copy||=b.textContent
  clearTimeout(b.copyTimer)
  try{
    await navigator.clipboard.writeText(t)
    b.textContent='已複製'
    b.copyTimer=setTimeout(()=>b.textContent=normal,1800)
  }catch{
    const box=el('textarea');box.value=t;box.readOnly=true;box.setAttribute('aria-label','請複製下列文字')
    b.after(box);box.focus();box.select()
    box.onblur=()=>box.remove()
  }
}
function areas(){
  const names=new Set(real.items.filter(a=>a.city===$('#city').value&&a.area).map(a=>a.area))
  $('#areas').replaceChildren(...[...names].sort().map(a=>new Option(a)))
}
function explainStatus(){
  const check=liveStatus?.busy?'正在更新…':liveStatus?.ok===false?'連線失敗，沿用上次名單。':localServer?'本機開啟時每日檢查。':'檔案內的固定版本。'
  $('#fresh').textContent=archive?'歷史演練，請勿依舊紀錄致電。':check+' 不會自動發送通知。'
  $('#refresh').hidden=!localServer||archive
  $('#refresh').disabled=!!liveStatus?.busy
}
function parseData(d){
  if(!d?.keys?.includes('photo')||!d.rows?.length||!d.snap) throw Error('資料格式不完整')
  return {...d,items:d.rows.map(r=>Object.fromEntries(d.keys.map((k,i)=>[k,r[i]])))}
}
function source(reset=true){
  real=archive?historyData:current
  for(const [id,on] of [['#recent',!archive],['#archive',archive]]) $(id).setAttribute('aria-pressed',String(on))
  explainStatus()
  if(reset){
    $('#form').reset()
    $('#city').replaceChildren(...real.cities.map(c=>new Option(c,c,c===defaultCity,c===defaultCity)))
    $('#furs').replaceChildren(...real.furs.map(f=>{
      const l=el('label'),i=el('input');i.type='checkbox';i.value=f;i.checked=f==='虎斑';l.append(i,f);return l
    }))
    $('#day').value=archive?'2026-08-01':iso(dateOf(real.snap)-13*DAY)
    page=0;changed=false
  }
  areas();plan()
}
function plan(){
  const o=wanted(),d=dateOf(o.lost)
  const describe=o.city+o.area+({M:'公',F:'母',U:''}[o.sex])+o.kind
  const step=(t,title,text,late=false)=>{
    const li=el('li',late?'late':'');li.append(el('time','',t),el('b','',title),el('span','',text));return li
  }
  $('#case').textContent=(changed?'查詢條件　':'示範情境　')+describe+'，'+(o.fur.join('、')||'不限毛色')+'。'+(o.wide?'搜尋全台。':'先看'+o.city+'。')+'同區拾獲的排在前面。'
  $('#stamp').textContent=(archive?'歷史回放':'農業部動物認領養')+'　'+real.snap.replaceAll('-','/')+' 存檔'
  $('#mode').textContent=archive?'回放':'條件篩選'
  $('#src').textContent='農業部資料最後異動 '+(real.sourceDate||real.snap)+'。日期採建檔日，只涵蓋存檔時仍在名單的動物，可能漏掉已離所或尚未建檔的個案。'
  $('#planlead').textContent=(changed?'依輸入條件':'示範')+'　'+describe+'　'+o.lost
  $('#plan').replaceChildren()
  $('#post').value='';$('#copy').disabled=!o.lost
  if(o.lost){
    $('#plan').append(step(md(d),'先聯絡','先問當地收容所與動物醫院，確認晶片登記電話可用。'),
      step(md(d+5*DAY)+' 前','申報走失','遺失後五天內，備妥寵物登記證明，向登記機構申報。',true),
      step('持續追蹤','核對收容編號','記下回覆，再向收容所確認晶片、特徵與認領期限。',true),
      step('申報後一年','留意登記狀態','一年內仍未尋獲，依規定視同死亡，由登記機構辦理註銷。'))
    $('#post').value=`【協尋】${describe}\n走失日期　${o.lost}\n毛色　${o.fur.join('、')||'（請填）'}\n${o.collar?'項圈　'+o.collar+'\n':''}${o.ear==='yes'?'耳朵剪過一角\n':''}看到請先拍照，不要追趕。聯絡電話（請填）`
  }
  daily(o,d)
}
const dial=a=>a.tel.replace(/\D/g,'')
const isTel=a=>/^0[2-8]\d{7,8}$/.test(dial(a))
const isNear=(a,o)=>!!o.area&&a.city===o.city&&a.area===o.area
function clues(a,o){
  const t=[a.at.slice(5).replace('-','/')+' 建檔',a.colour||'毛色未填',{F:'母',M:'公'}[a.sex]||'性別未填']
  if(a.area)t.push((isNear(a,o)?'同區 ':'')+a.area+'拾獲')
  if(a.collar)t.push(a.collar==='有'?'有項圈':a.collar+'色項圈')
  if(a.ear)t.push('剪耳')
  if(a.seek)t.push('備註提及協尋')
  if(a.due)t.push('備註日期 '+a.due+'，請核實')
  return t.join('，')
}
function groupByPhone(blind){
  const by=new Map()
  for(const a of blind){
    const k=isTel(a)?dial(a):'missing-'+a.shelter
    if(!by.has(k))by.set(k,[])
    by.get(k).push(a)
  }
  return [...by.values()]
}
function markID(g){
  return (archive?'aug':'current')+'/'+dial(g[0])+'/'+g.map(a=>a.id||a.no).sort().join(',')
}
function message(g,o){
  return [(archive?'【8 月回放練習，請勿致電】':'')+'您好，我的'+o.kind+'在 '+o.lost+' 於'+o.city+o.area+'走失。',
    '想請您協助核對以下 '+g.length+' 筆收容編號。',...g.map(a=>(a.no||'編號未填')+'　'+clues(a,o)),
    '請問可以如何核對晶片和外觀特徵？謝謝您。'].join('\n')
}
function groupCard(g,o,update){
  const first=g[0], key=markID(g), name=[...new Set(g.map(a=>a.shelter||'未列收容所'))].join('、')
  const node=el('article','group'),top=el('div','gtitle'),n=g.filter(a=>isNear(a,o)).length
  const tip=el('div','eyebrow',n?'同區 '+n+' 筆，優先詢問':'無照片 '+g.length+' 筆')
  top.append(el('h3','',name),el('span','number',g.length+' 筆'))
  node.append(tip,top)
  const ul=el('ul','rec')
  for(const a of g){
    const li=el('li','card ask')
    li.append(el('b','no',a.no||'未填收容編號'),el('span',isNear(a,o)?'near':'',clues(a,o)))
    ul.append(li)
  }
  node.append(ul)
  const actions=el('div','actions'), c=el('button','copy','複製詢問單')
  c.onclick=()=>copyText(message(g,o),c)
  const phone=isTel(first)?(archive?el('span','phone',first.tel+'（回放）'):link('撥 '+first.tel,'tel:'+dial(first))):link('查官方電話','https://www.pet.gov.tw/AnimalApp/AnnounceMent_Announce.aspx')
  actions.append(phone,c)
  const controls=el('div','controls')
  for(const [i,title] of ['未詢問','待回覆','已詢問'].entries()){
    const b=el('button','',title); b.setAttribute('aria-label',name+' '+title)
    b.onclick=()=>{
      if(i)marks[key]=i;else delete marks[key]
      saveMarks();update()
    }
    controls.append(b)
  }
  node.append(actions,controls);return node
}
function photoCard(a,o){
  const c=el('article','card pic')
  c.append(el('h3','',a.shelter),el('b','no',a.no),el('p',isNear(a,o)?'near':'',clues(a,o)))
  if(/^https?:\/\/(www\.pet\.gov\.tw|asms\.coa\.gov\.tw)\//i.test(a.photo))c.append(link('查看官方照片',a.photo))
  if(isTel(a)&&!archive)c.append(link('撥 '+a.tel,'tel:'+dial(a)))
  return c
}
function daily(o,start){
  const end=dateOf(real.snap),before=dateOf(real.from)
  const d=start+page*14*DAY,span=Math.min(14,Math.round((end-d)/DAY)+1)
  const valid=!!o.lost&&d>=before&&span>0
  $('#prev').disabled=page<=0;$('#next').disabled=!valid||d+14*DAY>end
  $('#dates').textContent=valid?iso(d)+' 至 '+iso(d+(span-1)*DAY):'本期無名單'
  $('#window').textContent=valid?md(d)+' 至 '+md(d+(span-1)*DAY)+' 建檔':'請調整日期'
  $('#strip').replaceChildren(); $('#sum').replaceChildren(); $('#groups').replaceChildren();$('#list').replaceChildren()
  $('#progress').textContent='';$('#storeline').hidden=true;$('#withphoto').hidden=true
  $('#jump').hidden=!valid
  if(!valid){
    $('#dh').textContent='日期超出這份名單'
    $('#dl').textContent=`名單只到 ${real.snap}，可查 ${real.from} 至 ${real.snap}。可切換版本，或更改日期。走失計畫仍可使用。`
    $('#calltitle').textContent='這個時段無法核對';$('#callnote').textContent='資料未涵蓋這段時間，請直接向收容所詢問。'
    $('#strip').removeAttribute('aria-label');return
  }
  const days=Array.from({length:span},(_,i)=>iso(d+i*DAY)), all=real.items.filter(a=>a.kind===o.kind&&days.includes(a.at))
  const hit=all.filter(a=>!conflict(a,o)).sort((a,b)=>isNear(b,o)-isNear(a,o)||a.at.localeCompare(b.at))
  const blind=hit.filter(a=>!a.photo), pics=hit.filter(a=>a.photo), groups=groupByPhone(blind)
  const numbers=groups.filter(g=>isTel(g[0])).length
  $('#dh').textContent=`${all.length} 隻${o.kind}裡，${hit.length} 隻符合條件`
  $('#strip').setAttribute('aria-label',days.map(t=>md(t)+' '+all.filter(a=>a.at===t).length+' 隻').join('，'))
  for(const t of days){
    const col=el('div','day'),dots=el('div','dots')
    for(const a of all.filter(a=>a.at===t).sort((a,b)=>hit.includes(b)-hit.includes(a)||!!a.photo-!!b.photo))dots.append(el('i',!hit.includes(a)?'':a.photo?'see':'ask'))
    col.append(dots,el('time','',md(t)));$('#strip').append(col)
  }
  for(const [cls,n,label] of [['ask',blind.length,'無照片'],['see',pics.length,'有照片'],['',all.length-hit.length,'其他']]){
    const p=el('p');p.append(el('i',cls),el('b','',n),label);$('#sum').append(p)
  }
  $('#dl').textContent='只計存檔時仍在名單上的動物。缺少性別或毛色的資料會保留。若沒看到牠，可放寬毛色或查看其他縣市。'
  $('#jump').textContent=blind.length?'看 '+groups.length+' 組聯絡資料':'查看候選'
  $('#calltitle').textContent=blind.length?`${blind.length} 隻沒有照片，${numbers} 個聯絡電話`:pics.length?'這次的候選都有照片':'這次沒有符合的候選'
  $('#callnote').textContent=blind.length?(archive?'8 月存檔只供練習，撥號已關閉。':'聯絡前請先核實編號。')+'同一支電話的編號可以一起問。'+(numbers<groups.length?'部分資料未列完整電話。':''):'調整選項或直接向收容所確認。'
  const update=()=>{
    const tally=[0,0,0]
    groups.forEach((g,j)=>{
      const v=marks[markID(g)]||0;tally[v]++
      const node=$('#groups').children[j];node.dataset.stage=v
      ;[...node.querySelectorAll('.controls button')].forEach((b,i)=>b.setAttribute('aria-pressed',String(i===v)))
    })
    $('#progress').textContent=groups.length?`未詢問 ${tally[0]}　待回覆 ${tally[1]}　已詢問 ${tally[2]}`:''
    $('#reset').disabled=!tally[1]&&!tally[2]
  }
  $('#groups').replaceChildren(...groups.map(g=>groupCard(g,o,update)));update()
  $('#reset').onclick=()=>{groups.forEach(g=>delete marks[markID(g)]);saveMarks();update()}
  $('#storeline').hidden=!groups.length
  $('#withphoto').hidden=!pics.length
  $('#photos').textContent=pics.length+' 隻有照片，可逐一查看'
  $('#list').replaceChildren(...pics.map(a=>photoCard(a,o)))
}
function listen(){
  $('#refresh').onclick=()=>monitor(true)
  $('#form').onsubmit=e=>e.preventDefault()
  $('#form').oninput=e=>{if(e.target.id==='city'){$('#area').value='';areas()} changed=true;page=0;plan()}
  $('#change').onclick=()=>{$('#conditions').open=true;$('#conditions').scrollIntoView();$('#day').focus({preventScroll:true})}
  $('#view').onclick=()=>{if(!$('#form').reportValidity())return;$('#conditions').open=false; ( $('#jump').hidden?$('#daily'):$('#calls')).scrollIntoView()}
  let selection=0
  $('#archive').onclick=async()=>{
    const id=++selection
    try{
      historyData??=parseData(await json('real.json'))
      if(id!==selection)return
      archive=true;source()
    }catch{if(id===selection)$('#fresh').textContent='8 月回放讀取失敗。'}
  }
  $('#recent').onclick=()=>{selection++;archive=false;source()}
  $('#clearForm').onclick=()=>source()
  $('#prev').onclick=()=>{if(page>0){page--;plan();$('#daily').scrollIntoView()}}
  $('#next').onclick=()=>{page++;plan();$('#daily').scrollIntoView()}
  $('#copy').onclick=()=>copyText($('#post').value,$('#copy'))
  const seen=new IntersectionObserver(entries=>entries.forEach(e=>{
    if(e.isIntersecting)document.querySelectorAll('nav a').forEach(a=>a.toggleAttribute('aria-current',a.hash==='#'+e.target.id))
  }),{rootMargin:'-24% 0px -65% 0px'})
  document.querySelectorAll('section').forEach(s=>seen.observe(s))
}
async function monitor(manual=false){
  try{
    clearTimeout(monitor.timer)
    if(manual){
      liveStatus={busy:true};explainStatus()
      const r=await fetch('refresh',{method:'POST',headers:{'X-Refresh':'1'}})
      if(!r.ok)throw Error('refresh failed')
      await r.json()
    }
    const status=await json('status.json')
    if(!status.busy&&status.ok&&(manual||!liveStatus||liveStatus.checked!==status.checked||liveStatus.busy)){
      current=parseData(await json('latest.json'))
      if(!archive)source(!changed)
    }
    liveStatus=status
  }catch{liveStatus={ok:false}}
  explainStatus()
  clearTimeout(monitor.timer)
  monitor.timer=setTimeout(()=>monitor(),liveStatus.busy?1500:300000)
}
;(async()=>{
  const keys=['#change','#recent','#archive','#next','#prev','#clearForm','#view']
  keys.forEach(id=>$(id).disabled=true)
  $('#conditions').inert=true
  json('info.json').then(data=>{info=data;$('#n0').textContent=info.items.length}).catch(()=>{})
  try{
    try{current=parseData(await json('latest.json'))}
    catch{
      historyData=parseData(await json('real.json'));archive=true
      $('#failure').hidden=false;$('#failure').textContent='目前名單讀取失敗，已改為 8 月歷史回放。請重新整理再試。'
    }
    keys.forEach(id=>$(id).disabled=false)
    $('#conditions').inert=false
    if(!current)$('#recent').disabled=true
    listen();source();document.body.dataset.ready=1
    if(!stored)saveMarks()
    if(localServer&&current)monitor()
  }catch{
    $('#failure').hidden=false;$('#failure').textContent='名單載入失敗，請重新整理。照片練習仍可使用。'
    $('#dh').textContent='暫時無法讀取名單';$('#stamp').textContent='未載入名單'
    $('#jump').hidden=true;$('#calls').hidden=true;$('#lost').hidden=true
  }
})()
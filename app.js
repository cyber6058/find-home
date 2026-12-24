const $ = s => document.querySelector(s), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e }
const json = async file => { const r = await fetch(file); if (!r.ok) throw Error('讀不到資料'); return r.json() }
const DAY = 86400000, iso = t => new Date(t).toISOString().slice(0,10), md = t => { const d = new Date(t); return `${d.getUTCMonth()+1}/${d.getUTCDate()}` }
let info, real, model, busy=false
// ---- 模型在背景執行緒跑，畫面不會卡住
function start() {
  return model ??= new Promise((ok, no) => {
    const w = new Worker('worker.js', { type: 'module' }), wait = new Map(); let n = 0
    const fail = error => {
      w.terminate(); model = null; no(error)
      for (const [,reject] of wait.values()) reject(error)
      wait.clear()
    }
    w.onmessage = ({ data: m }) => {
      if (m.part != null) { if (busy && !mock && !$('#say').classList.contains('bad')) say(`準備中，載入辨識模型 ${Math.round(m.part * 100)}%（共 ${info.mb} MB）`) }
      else if (m.ready) ok({ kind: m.ready, ask: (job, move) => new Promise((a, b) => { wait.set(++n, [a, b]); w.postMessage({ id: n, ...job }, move) }) })
      else if (m.fail) { fail(Error(m.fail)) }
      else { const [a, b] = wait.get(m.id); wait.delete(m.id); m.error ? b(Error(m.error)) : a(m) }
    }
    w.onerror = e => { fail(Error('這個瀏覽器跑不動辨識程式，請換新版 Chrome 或 Safari 再試。')) }
    w.postMessage({ load: true })
  })
}
const say = (t, bad) => { const p = $('#say'); p.textContent = t; p.className = bad ? 'bad' : '' }
async function pixels(src) {
  let b; try { b = await createImageBitmap(src, { imageOrientation: 'from-image' }) } catch { throw Error('讀不到這張照片，請改用 JPG 或 PNG。') }
  const r = Math.min(1, 1280 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * r); c.height = Math.round(b.height * r)
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0, c.width, c.height)
  return { canvas: c, ...pick(g.getImageData(0, 0, c.width, c.height)) }
}
const pick = d => ({ rgba: d.data, w: d.width, h: d.height })

// ---- 第一段：認得牠
const shots = {}; let mock = false
for (const k of 'ab') $('#f'+k).onchange = e => {
  const f=e.target.files[0]
  if (!f || busy) return
  if (mock) clearPhotos()
  put(k, f)
  $('#clearInput').hidden=false
}
function put(k, f) { shots[k] = f; const i = $(k === 'a' ? '#fa' : '#fb').parentElement.querySelector('img'); URL.revokeObjectURL(i.src); i.src = URL.createObjectURL(f); i.hidden = false; $('#try').disabled = !(shots.a && shots.b); $('#out').hidden = true; say('') }
function lock(on) {
  busy=on
  for (const id of ['#demo','#fa','#fb','#clearPhoto','#clearInput']) $(id).disabled=on
  $('#try').disabled=on||!(shots.a&&shots.b)
}
$('#clearPhoto').onclick=$('#clearInput').onclick=clearPhotos
function clearPhotos(){
  $('#clearInput').hidden=true
  for (const k of 'ab') {
    const f=$('#f'+k), i=f.parentElement.querySelector('img')
    URL.revokeObjectURL(i.src); i.hidden=true; i.removeAttribute('src');f.value=''; delete shots[k]
  }
  $('#out').hidden=true; $('#line').replaceChildren(); mock=false;lock(false);say('')
}
$('#demo').onclick=async()=>{
  if(busy)return
  lock(true);say('正在載入示範…')
  try{
    const [d,a,b] = await Promise.all([json('demo.json'),...['a','b'].map(k=>fetch('demo-'+k+'.jpg').then(r=>{if(!r.ok)throw Error();return r.blob()}))])
    for (const id of ['#fa','#fb']) $(id).value=''
    put('a',a);put('b',b);mock=true;$('#clearInput').hidden=true
    result(d.rank,d.seen,true)
    $('#line').replaceChildren(...d.items.map((x,n)=>tile(x.me,x.label,n+1,x.img)))
    finish(['本次兩張示範照相似度最高。可按「比對這兩張」在裝置上重新運算。'])
  }catch{say('示範載入失敗，請再試一次。',true)}
  finally{lock(false)}
}
$('#try').onclick = () => trial()

const sprite = () => sprite.p ??= createImageBitmap ? fetch('cats.jpg').then(r => r.blob()).then(createImageBitmap) : null
async function thumb(i) { const s = await sprite(), z = info.thumb, c = el('canvas'); c.width = c.height = z; c.getContext('2d').drawImage(s, i % info.cols * z, Math.floor(i / info.cols) * z, z, z, 0, 0, z, z); return c.toDataURL('image/jpeg', .9) }
const crop = (c, b) => { const o = el('canvas'), w = b[2] - b[0], h = b[3] - b[1], z = Math.max(w, h); o.width = o.height = 336; const g = o.getContext('2d'); g.fillStyle = '#7c7468'; g.fillRect(0, 0, 336, 336); const r = 336 / z; g.drawImage(c, b[0], b[1], w, h, (336 - w * r) / 2, (336 - h * r) / 2, w * r, h * r); return o }

async function same(a, b) { if (a.size !== b.size) return false; const [x, y] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]), p = new Uint8Array(x), q = new Uint8Array(y); return p.every((v, i) => v === q[i]) }
async function trial() {
  if (busy) return; lock(true); $('#out').hidden = true
  try {
    if (await same(shots.a, shots.b)) throw Error('兩張是同一張照片。請換一張不同天拍的，結果才有意義。')
    say('準備中…'); info ??= await json('info.json'); const m = await start(), slow = m.kind === 'cpu', two = []
    for (const [k, t] of [['a', '第一張'], ['b', '第二張']]) {
      say(`正在看${t}照片${slow ? '。這台裝置沒有可用的顯示卡加速，約需一分鐘' : '…'}`)
      const p = await pixels(shots[k]), r = await m.ask({ rgba: p.rgba, w: p.w, h: p.h }, [p.rgba.buffer]); if (!r.box) throw Error(`${t}照片裡找不到貓。請換一張看得到臉和身體的。`)
      if (r.cat < 0) throw Error(`${t}照片看起來是狗。狗的長相比對還沒測夠，先不開放。走失計畫和名單查詢可以選狗。`)
      two.push({ ...r, canvas: p.canvas, pic: crop(p.canvas, r.box) })
    }
    await show(two)
  } catch (e) { say(e.message, true) }
  lock(false)
}
async function show([a, b]) {
  const me = mock ? '示範' : '你家的', mine = a.vec.reduce((s, v, i) => s + v * b.vec[i], 0), all = a.scores, rank = 1 + all.filter(s => s > mine).length, seen = all.filter(s => s >= a.line).length + (mine >= a.line), caught = mine >= a.line
  result(rank,seen,caught,true)
  const top = all.map((s, i) => [s, i]).sort((x, y) => y[0] - x[0]).slice(0, 6), row = [...top.map(([s, i]) => ({ s, i })), { s: mine, me: 1 }].sort((x, y) => y.s - x.s), at = row.findIndex(x => x.me), list = at < 6 ? row.slice(0, 6) : [...row.slice(0, 5), row[at]]
  $('#line').replaceChildren(...await Promise.all(list.map(async (x,n)=>tile(x.me,x.me?me+'貓':info.items[x.i].no,x.me?rank:n+1,x.me?b.pic.toDataURL('image/jpeg',.9):await thumb(x.i)))))
  const tip = [], area = r => (r.box[2] - r.box[0]) * (r.box[3] - r.box[1]) / (r.canvas.width * r.canvas.height)
  if (caught && seen > 15) tip.push(`和牠長得像的貓比較多，一次要看 ${seen} 隻。再補一張看得到側面花紋的全身照，會更好找。`)
  else if (caught && rank <= 3) tip.push('這次排名靠前。可把這張照片和一張側面全身照存進手機備用。')
  else if (caught) tip.push(`本次排在門檻內，前面有 ${rank - 1} 隻更像。再補一張側面全身照，會更容易分辨。`)
  else tip.push('換一張看得到臉和身體花紋的照片再試一次。現在發現，總比走失那天才發現好。')
  if (a.light < 60) tip.push('拿來找的這張偏暗，花紋看不清楚，建議在白天窗邊重拍。')
  if (area(a) < .08) tip.push('牠在第一張照片裡很小，請靠近一點拍。')
  finish(tip)
}
function result(rank,seen,caught,live=false){
  $('#resultmode').textContent=live?'裝置即時計算　照片練習':'示範回放　同一組照片的實測結果'
  $('#verdict').textContent=`相似度排名第 ${rank}，共 334 隻測試貓`
  $('#why').textContent=(caught?`這次有 ${seen} 隻達到模擬門檻，包含第二張照片。`:'第二張照片未達模擬門檻。')+' 相似度僅供參考，請向收容所核對晶片。系統不會發送通知。'
}
function tile(mine,label,rank,url){
  const li=el('li',mine?'me':''),im=el('img'),d=el('div')
  im.src=url; im.alt=label; d.append(el('b','',label),'第 '+rank+' 像');li.append(im,d);return li
}
function finish(tips){
  $('#advice').replaceChildren(...tips.map(t=>el('p','',t)));$('#out').hidden=false
  $('#out').scrollIntoView({block:'nearest'});say('')
}

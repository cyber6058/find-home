const $ = s => document.querySelector(s), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e }
const unit = v => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return v.map(x => x / s) }
const DAY = 864e5, iso = d => new Date(d - new Date(d).getTimezoneOffset() * 6e4).toISOString().slice(0, 10), md = d => { d = new Date(d); return `${d.getMonth() + 1}/${d.getDate()}` }
let info, real, model, busy = false

// ---- 模型在背景執行緒跑，畫面不會卡住
function start() {
  return model ??= new Promise((ok, no) => {
    const w = new Worker('worker.js', { type: 'module' }), wait = new Map(); let n = 0
    w.onmessage = ({ data: m }) => {
      if (m.part != null) say(`準備中，下載辨識模型 ${Math.round(m.part * 100)}%（共 ${info.mb} MB，只要一次）`)
      else if (m.ready) ok({ kind: m.ready, ask: (job, move) => new Promise((a, b) => { wait.set(++n, [a, b]); w.postMessage({ id: n, ...job }, move) }) })
      else if (m.fail) { model = null; no(Error(m.fail)) }
      else { const [a, b] = wait.get(m.id); wait.delete(m.id); m.error ? b(Error(m.error)) : a(m) }
    }
    w.onerror = e => { model = null; no(Error('這個瀏覽器跑不動辨識程式，請換新版 Chrome 或 Safari 再試。')) }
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
for (const [k, id] of [['a', '#fa'], ['b', '#fb']]) $(id).onchange = e => { const f = e.target.files[0]; if (f) { mock = false; put(k, f) } }
function put(k, f) { shots[k] = f; const i = $(k === 'a' ? '#fa' : '#fb').parentElement.querySelector('img'); URL.revokeObjectURL(i.src); i.src = URL.createObjectURL(f); i.hidden = false; $('#try').disabled = !(shots.a && shots.b); $('#out').hidden = true; say('') }
$('#demo').onclick = async () => { if (busy) return; for (const k of 'ab') put(k, await (await fetch(`demo-${k}.jpg`)).blob()); mock = true; trial() }
$('#try').onclick = () => trial()

const sprite = () => sprite.p ??= createImageBitmap ? fetch('cats.jpg').then(r => r.blob()).then(createImageBitmap) : null
async function thumb(i) { const s = await sprite(), z = info.thumb, c = el('canvas'); c.width = c.height = z; c.getContext('2d').drawImage(s, i % info.cols * z, Math.floor(i / info.cols) * z, z, z, 0, 0, z, z); return c.toDataURL('image/jpeg', .9) }
const crop = (c, b) => { const o = el('canvas'), w = b[2] - b[0], h = b[3] - b[1], z = Math.max(w, h); o.width = o.height = 336; const g = o.getContext('2d'); g.fillStyle = '#7c7468'; g.fillRect(0, 0, 336, 336); const r = 336 / z; g.drawImage(c, b[0], b[1], w, h, (336 - w * r) / 2, (336 - h * r) / 2, w * r, h * r); return o }

async function same(a, b) { if (a.size !== b.size) return false; const [x, y] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]), p = new Uint8Array(x), q = new Uint8Array(y); return p.every((v, i) => v === q[i]) }
async function trial() {
  if (busy) return; busy = true; $('#try').disabled = $('#demo').disabled = true; $('#out').hidden = true
  try {
    if (await same(shots.a, shots.b)) throw Error('兩張是同一張照片。請換一張不同天拍的，結果才有意義。')
    say('準備中…'); const m = await start(), slow = m.kind === 'cpu', two = []
    for (const [k, t] of [['a', '第一張'], ['b', '第二張']]) {
      say(`正在看${t}照片${slow ? '。這台裝置沒有可用的顯示卡加速，約需一分鐘' : '…'}`)
      const p = await pixels(shots[k]), r = await m.ask({ rgba: p.rgba, w: p.w, h: p.h }, [p.rgba.buffer]); if (!r.box) throw Error(`${t}照片裡找不到貓。請換一張看得到臉和身體的。`)
      if (r.cat < 0) throw Error(`${t}照片看起來是狗。狗的長相比對還沒測夠，先不開放。下面的走失計畫和每日名單可以選狗。`)
      two.push({ ...r, canvas: p.canvas, pic: crop(p.canvas, r.box) })
    }
    await show(two); say('')
  } catch (e) { say(e.message, true) }
  busy = false; $('#demo').disabled = false; $('#try').disabled = !(shots.a && shots.b)
}
async function show([a, b]) {
  const me = mock ? '示範' : '你家的', mine = a.vec.reduce((s, v, i) => s + v * b.vec[i], 0), all = a.scores, rank = 1 + all.filter(s => s > mine).length, seen = all.filter(s => s >= a.line).length + (mine >= a.line), caught = mine >= a.line
  $('#verdict').textContent = caught ? `找到了。${all.length + 1} 隻裡，牠排第 ${rank}` : `這次沒認出來。牠排在第 ${rank}`
  $('#why').textContent = caught ? `如果這是真的走失，你會收到通知。${all.length + 1} 隻裡你只要看 ${seen} 隻，其他的不會打擾你。` : `相似度沒有到通知的標準。真的走失時，這張照片會漏掉牠。`
  const top = all.map((s, i) => [s, i]).sort((x, y) => y[0] - x[0]).slice(0, 6), row = [...top.map(([s, i]) => ({ s, i })), { s: mine, me: 1 }].sort((x, y) => y.s - x.s), at = row.findIndex(x => x.me), list = at < 6 ? row.slice(0, 6) : [...row.slice(0, 5), row[at]]
  $('#line').replaceChildren(...await Promise.all(list.map(async (x, n) => { const li = el('li', x.me ? 'me' : ''), im = el('img'), d = el('div'); im.src = x.me ? b.pic.toDataURL('image/jpeg', .9) : await thumb(x.i); im.alt = x.me ? me + '貓' : '名單裡的另一隻貓'; d.append(el('b', '', x.me ? me + '貓' : info.items[x.i].no), `第 ${x.me ? rank : n + 1} 像`); li.append(im, d); return li })))
  const tip = [], area = r => (r.box[2] - r.box[0]) * (r.box[3] - r.box[1]) / (r.canvas.width * r.canvas.height)
  if (caught && seen > 15) tip.push(`和牠長得像的貓比較多，一次要看 ${seen} 隻。再補一張看得到側面花紋的全身照，會更好找。`)
  else if (caught && rank <= 3) tip.push('這張照片夠用。現在就存進手機的「走失備用」相簿，走失那天直接拿出來找。')
  else if (caught) tip.push(`找得到，但前面有 ${rank - 1} 隻更像。再補一張側面全身照，會更容易分辨。`)
  else tip.push('換一張看得到臉和身體花紋的照片再試一次。現在發現，總比走失那天才發現好。')
  if (a.light < 60) tip.push('拿來找的這張偏暗，花紋看不清楚，建議在白天窗邊重拍。')
  if (area(a) < .08) tip.push('牠在第一張照片裡很小，請靠近一點拍。')
  $('#advice').replaceChildren(...tip.map(t => el('p', '', t))); $('#out').hidden = false; $('#out').scrollIntoView({ block: 'nearest' })
}
// ---- 第二、三段：走失那天與每天
const val = n => $(`[name=${n}]:checked`).value
const furs = () => [...document.querySelectorAll('#furs input:checked')].map(i => i.value)
function wanted() { return { kind: val('kind'), sex: val('sex'), city: $('#city').value, area: $('#area').value.trim().replace(/^台/, '臺'), fur: furs(), lost: $('#day').value, collar: $('#collar').value.trim(), ear: $('#ear').checked } }
export function conflict(a, o) {                    // 和 textmatch.py 相同的規則：只有明確矛盾才排除，空白不算
  if (a.kind !== o.kind || a.at < o.lost || a.city !== o.city) return true
  if (a.sex && a.sex !== o.sex) return true
  if (a.fur.length && o.fur.length && !a.fur.some(f => o.fur.includes(f))) return true
  if (a.ear && !o.ear) return true
  return !!(o.collar && a.collar && a.collar !== '有' && ![...a.collar].some(c => o.collar.includes(c)))
}
function plan() {
  const o = wanted(); if (!o.lost) return; const d = new Date(o.lost + 'T00:00').getTime(), year = new Date(o.lost + 'T00:00'); year.setFullYear(year.getFullYear() + 1)
  const step = (t, b, s, late) => { const li = el('li', late ? 'late' : ''); li.append(el('time', '', t), el('b', '', b), el('span', '', s)); return li }
  $('#plan').replaceChildren(step(md(d), '今天就打電話', `先問${o.city}的收容所和附近動物醫院，再貼協尋文。`), step(`${md(d + 5 * DAY)} 前`, '申報走失', '規定是五天內，帶寵物登記證明向登記機構申報。', true),
    step(`約第 ${info.open} 天起`, '可能開放認養', `備註有寫日期的 ${info.openN} 隻，一半在入所後 ${info.open} 天內就開放認養。`, true), step(`${year.getFullYear()}/${md(year)}`, '登記會被註銷', '申報後一年沒找到，依規定視同死亡。'))
  $('#post').value = `【協尋】${o.city}${o.area}走失${o.sex === 'F' ? '母' : '公'}${o.kind}\n走失日期：${o.lost}\n毛色：${o.fur.join('、') || '（請填）'}\n${o.collar ? `項圈：${o.collar}色\n` : '沒有戴項圈\n'}${o.kind === '貓' && o.ear ? '耳朵剪過一角\n' : ''}看到請先拍照，不要追趕。聯絡電話：（請填）`
  daily(o, d)
}
function daily(o, d) {
  const end = new Date(real.snap + 'T00:00').getTime(), span = Math.min(14, Math.floor((end - d) / DAY) + 1), box = $('#list'), strip = $('#strip')
  $('#src').textContent = `名單是農業部 ${real.snap.replaceAll('-', '/')} 的開放資料。當天已經離開的動物不在裡面，所以實際新進會更多。`
  if (span < 1 || d < new Date(real.from + 'T00:00').getTime()) { $('#dh').textContent = '每天替你看新進的動物'; $('#dl').textContent = `示範名單只到 ${real.snap.replaceAll('-', '/')}。請把走失日期改在 ${real.from.replaceAll('-', '/')} 到 ${real.snap.replaceAll('-', '/')} 之間。`; strip.hidden = true; $('#sum').replaceChildren(); box.replaceChildren(); return }
  const days = Array.from({ length: span }, (_, i) => iso(d + i * DAY)), into = real.items.filter(a => a.kind === o.kind && days.includes(a.at)), hit = into.filter(a => !conflict(a, o)), blind = hit.filter(a => !a.photo)
  $('#dh').replaceChildren(el('span', '', `${span} 天新進 ${into.length} 隻${o.kind}，`), el('span', '', `只請你看 ${hit.length} 隻`)); $('#dl').textContent = `這是真實的全國收容名單，用你填的條件排除明顯不是牠的。有照片的，正式上線後會再比一次長相。`
  strip.hidden = false; strip.setAttribute('aria-label', `${span} 天裡每天新進的${o.kind}，共 ${into.length} 隻，其中 ${hit.length} 隻要看`)
  strip.replaceChildren(...days.map(t => { const c = el('div', 'day'), p = el('div', 'dots'); p.append(...into.filter(a => a.at === t).map(a => [hit.includes(a) ? a.photo ? 1 : 2 : 0, a]).sort((x, y) => y[0] - x[0]).map(([k, a]) => { const i = el('i', ['', 'see', 'ask'][k]); i.title = `${a.city} ${a.colour || '毛色沒寫'}`; return i })); c.append(p, el('time', '', md(t + 'T00:00'))); return c }))
  $('#sum').replaceChildren(...[['ask', blind.length, blind.length ? `隻沒有照片，打 ${new Set(blind.map(a => a.tel)).size} 通電話就問得完` : '隻沒有照片'], ['see', hit.length - blind.length, '隻有照片，請你看'], ['', into.length - hit.length, '隻明顯不是，不打擾你']].map(([k, n, t]) => { const p = el('p'); p.append(el('i', k), el('b', '', n), t); return p }))
  const near = a => !!o.area && a.area === o.area; box.replaceChildren(...hit.sort((x, y) => near(y) - near(x) || (x.at < y.at ? -1 : x.at > y.at ? 1 : !!x.photo - !!y.photo)).map(a => card(a, near(a))))
}
function card(a, near) {
  const c = el('article', 'card' + (a.photo ? '' : ' ask')), p = (t, k) => { const e = el('p', k, t); c.append(e); return e }
  c.append(el('time', '', md(a.at + 'T00:00') + ' 入所'), el('h3', '', a.photo ? '有照片，請你看' : '沒有照片，打電話問')); p([a.colour || '毛色沒寫', { M: '公', F: '母' }[a.sex] || '性別沒寫', { SMALL: '小型', MEDIUM: '中型', BIG: '大型' }[a.size]].filter(Boolean).join('、')); p(a.shelter); p(`收容編號 ${a.no}`, 'no')
  const k = [a.area && [near ? `就在${a.area}撿到` : `在${a.area}撿到`, near ? 'near' : ''], a.collar && [a.collar === '有' ? '有戴項圈' : `${a.collar}色項圈`], a.ear && ['耳朵剪過'], a.seek && ['還在找飼主'], a.due && [`${md(a.due + 'T00:00')} ${a.seek ? '前要認領' : '開放認養'}`, 'due']].filter(Boolean); k.forEach(([t, d]) => c.append(el('span', 'clue ' + (d || ''), t))); if (k.length) c.append(el('br'))
  const link = (t, h) => { const e = el('a', '', t); e.href = h; if (h.startsWith('http')) { e.target = '_blank'; e.rel = 'noreferrer' } c.append(e) }
  if (a.photo) link('看官方照片', a.photo); if (a.tel) link(`打 ${a.tel}`, 'tel:' + a.tel.replace(/[^\d#,]/g, '')); return c
}

;(async () => {
  [info, real] = await Promise.all(['info.json', 'real.json'].map(async f => (await fetch(f)).json()))
  real.items = real.rows.map(r => Object.fromEntries(real.keys.map((k, i) => [k, r[i]]))); $('#n0').textContent = info.items.length
  $('#city').append(...real.cities.map(c => new Option(c, c, c === '新北市', c === '新北市'))); $('#day').value = '2026-08-01'; const local = () => $('#areas').replaceChildren(...[...new Set(real.items.filter(a => a.city === $('#city').value && a.area).map(a => a.area))].sort().map(a => new Option(a))); local(); $('#city').onchange = () => { $('#area').value = ''; local(); plan() }
  $('#furs').append(...real.furs.map((f, i) => { const l = el('label'), n = el('input'); n.type = 'checkbox'; n.value = f; n.checked = f === '虎斑'; l.append(n, f); return l }))
  $('#form').oninput = plan; $('#form').onsubmit = e => e.preventDefault(); plan()
  $('#copy').onclick = async () => { try { await navigator.clipboard.writeText($('#post').value); $('#copy').textContent = '已複製' } catch { $('#post').select() } setTimeout(() => $('#copy').textContent = '複製', 1600) }
  const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) document.querySelectorAll('nav a').forEach(a => a.toggleAttribute('aria-current', a.hash === '#' + e.target.id)) }), { rootMargin: '-40% 0px -55% 0px' }); document.querySelectorAll('section').forEach(s => seen.observe(s))
  document.body.dataset.ready = 1
})()

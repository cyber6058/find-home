// 背景執行緒：找出動物、算向量、和名單比對。只收像素，不連外。
import { load, run } from './engine.js'
let cfg, B
const floats = (at, n) => new Float32Array(B, at, n), bytes = (at, n) => new Int8Array(B, at, n)
const unit = v => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return v.map(x => x / s) }

function find(tok, mask, w, h) {                    // 和 locate.py 的 find 相同
  const W = floats(cfg.loc.w, 384), p = new Float64Array(256), on = [], seen = new Uint8Array(256); let best = [], bs = 0
  for (let i = 0; i < 256; i++) { let s = cfg.loc.b; for (let d = 0; d < 384; d++) s += tok[(i + 1) * 384 + d] * W[d]; p[i] = mask[i] / (1 + Math.exp(-s)); on[i] = p[i] > cfg.loc.th }
  for (let i = 0; i < 256; i++) { if (!on[i] || seen[i]) continue; const st = [i], c = []; seen[i] = 1; let s = 0
    while (st.length) { const k = st.pop(), x = k % 16, y = k >> 4; c.push(k); s += p[k]; for (const [a, b] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) { const j = b * 16 + a; if (a >= 0 && a < 16 && b >= 0 && b < 16 && on[j] && !seen[j]) { seen[j] = 1; st.push(j) } } }
    if (s > bs) { bs = s; best = c } }
  if (best.length < 5) return null
  const xs = best.map(k => k % 16), ys = best.map(k => k >> 4), r = 224 / Math.max(w, h), x0 = Math.floor((224 - Math.round(w * r)) / 2), y0 = Math.floor((224 - Math.round(h * r)) / 2), q = .35
  return [Math.max(0, ((Math.min(...xs) - q) * 14 - x0) / r), Math.max(0, ((Math.min(...ys) - q) * 14 - y0) / r), Math.min(w, ((Math.max(...xs) + 1 + q) * 14 - x0) / r), Math.min(h, ((Math.max(...ys) + 1 + q) * 14 - y0) / r)].map(Math.round)
}
function cut(px, w, [a, b, c, d]) { const W = c - a, H = d - b, o = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) o.set(px.subarray(((y + b) * w + a) * 4, ((y + b) * w + c) * 4), y * W * 4); return [o, W, H] }
const mirror = (px, w, h) => { const o = new Uint8ClampedArray(px.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) o[(y * w + x) * 4 + c] = px[(y * w + w - 1 - x) * 4 + c]; return o }

async function look({ rgba, w, h }) {
  const f = await run(rgba, w, h, 224, [12]), box = find(f.out[0], f.mask, w, h); if (!box) return { box: null }
  const [px, W, H] = cut(rgba, w, box); let light = 0; for (let i = 0; i < px.length; i += 4) light += .299 * px[i] + .587 * px[i + 1] + .114 * px[i + 2]
  const sum = new Float64Array(768)
  for (const im of cfg.flip ? [px, mirror(px, W, H)] : [px]) {
    const r = await run(im, W, H, 336, [12]), t = r.out[0]; let n = 0; const m = new Float64Array(384)
    for (let i = 0; i < 576; i++) if (r.mask[i]) { n++; for (let d = 0; d < 384; d++) m[d] += t[(i + 1) * 384 + d] }
    for (let d = 0; d < 384; d++) { sum[d] += t[d]; sum[384 + d] += m[d] / n }
  }
  const z = unit(Float64Array.from([...unit(sum.slice(0, 384)), ...unit(sum.slice(384))])), cw = floats(cfg.cat.w, 768), cat = z.reduce((s, v, i) => s + v * cw[i], cfg.cat.b), mean = floats(cfg.mean, 768), Q = floats(cfg.q, 768 * cfg.dim), vec = new Float64Array(cfg.dim)
  for (let i = 0; i < 768; i++) { const v = z[i] - mean[i]; for (let k = 0; k < cfg.dim; k++) vec[k] += v * Q[i * cfg.dim + k] }
  const v = unit(vec), dots = (at, n) => { const g = bytes(at, n * cfg.dim), o = []; for (let i = 0; i < n; i++) { let s = 0, l = 0; for (let k = 0; k < cfg.dim; k++) { const x = g[i * cfg.dim + k]; s += x * v[k]; l += x * x } o.push(s / Math.sqrt(l)) } return o }
  const ref = dots(cfg.ref, cfg.refN), mu = ref.reduce((a, b) => a + b) / ref.length, sd = Math.sqrt(ref.reduce((a, b) => a + (b - mu) ** 2, 0) / ref.length)
  return { box, cat, light: light / (W * H), vec: Array.from(v), scores: dots(cfg.gal, cfg.galN), line: cfg.own ? mu + cfg.th * sd : cfg.th }
}
onmessage = async ({ data: m }) => {
  if (m.load) try { const [params, weights, mode] = await Promise.all([fetch('match.json').then(r => r.json()), fetch('match.bin').then(r => {if(!r.ok) throw Error();return r.arrayBuffer()}), load('./', p => postMessage({ part: p }))]); cfg=params; B=weights; postMessage({ready:mode}) } catch (e) { postMessage({ fail: '模型沒有下載完成，請檢查網路後再試。' }) }
  else try { postMessage({ id: m.id, ...await look(m) }) } catch (e) { postMessage({ id: m.id, error: '這張照片處理失敗，請換一張再試。' }) }
}

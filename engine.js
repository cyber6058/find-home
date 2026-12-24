// 在瀏覽器裡執行 DINOv2-small。沒有使用任何推論套件：有 WebGPU 就用顯示卡，沒有就用 CPU 慢慢算。
// 以 module worker 載入。訊息：{load:網址} {run:{id,rgba,w,h,side,layers}}，照片只在這台裝置上計算。
const D = 384, H = 6, L = 12, MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225]
let W, at, gpu = null

// ---- 讀權重：int8 每列一個縮放係數，其餘 float32
function open(buf, meta) {
  at = {}
  for (const [name, m] of Object.entries(meta)) {
    if (m.type === 'f32') { at[name] = new Float32Array(buf.slice(m.at, m.at + m.n * 4)); continue }
    const [r, c] = m.shape, q = new Int8Array(buf, m.at, r * c), s = new Float32Array(buf.slice(m.scale, m.scale + r * 4)), o = new Float32Array(r * c)
    for (let i = 0, k = 0; i < r; i++) for (let j = 0; j < c; j++, k++) o[k] = q[k] * s[i]
    at[name] = o
  }
}

// ---- 和 Pillow 相同的 bicubic 縮放（縮小時會先平滑），結果才會和測試時一致
function taps(n, m) {
  const s = n / m, f = Math.max(s, 1), a = -0.5, sup = 2 * f, out = []
  const cub = x => (x = Math.abs(x), x < 1 ? ((a + 2) * x - (a + 3)) * x * x + 1 : x < 2 ? (((x - 5) * x + 8) * x - 4) * a : 0)
  for (let i = 0; i < m; i++) {
    const c = (i + .5) * s, lo = Math.max(0, Math.trunc(c - sup + .5)), hi = Math.min(n, Math.trunc(c + sup + .5)), w = []
    let t = 0
    for (let x = lo; x < hi; x++) { const v = cub((x + .5 - c) / f); w.push(v); t += v }
    out.push([lo, w.map(v => v / t)])
  }
  return out
}
function resize(src, w, h, W2, H2) {              // src: RGBA，回傳 RGB
  const X = taps(w, W2), Y = taps(h, H2), a = new Uint8ClampedArray(W2 * h * 3), b = new Uint8ClampedArray(W2 * H2 * 3)
  for (let y = 0; y < h; y++) for (let x = 0; x < W2; x++) { const [lo, k] = X[x]; for (let c = 0; c < 3; c++) { let v = 0; for (let i = 0; i < k.length; i++) v += k[i] * src[(y * w + lo + i) * 4 + c]; a[(y * W2 + x) * 3 + c] = v } }
  for (let y = 0; y < H2; y++) { const [lo, k] = Y[y]; for (let x = 0; x < W2 * 3; x++) { let v = 0; for (let i = 0; i < k.length; i++) v += k[i] * a[(lo + i) * W2 * 3 + x]; b[y * W2 * 3 + x] = v } }
  return b
}
// 等比例放滿 side×side，其餘補灰。回傳切塊後的輸入與「哪些格子是照片」
function prep(rgba, w, h, side) {
  const r = side / Math.max(w, h), w2 = Math.max(1, round(w * r)), h2 = Math.max(1, round(h * r)), im = resize(rgba, w, h, w2, h2)
  const x0 = Math.floor((side - w2) / 2), y0 = Math.floor((side - h2) / 2), g = side / 14, x = new Float32Array(g * g * 588), m = new Uint8Array(g * g), pad = [124, 116, 104]
  for (let gy = 0; gy < g; gy++) for (let gx = 0; gx < g; gx++) {
    const p = gy * g + gx, cy = (gy + .5) * 14, cx = (gx + .5) * 14
    m[p] = cy > y0 && cy < y0 + h2 && cx > x0 && cx < x0 + w2 ? 1 : 0
    for (let c = 0; c < 3; c++) for (let j = 0; j < 14; j++) for (let i = 0; i < 14; i++) {
      const yy = gy * 14 + j - y0, xx = gx * 14 + i - x0, inside = yy >= 0 && yy < h2 && xx >= 0 && xx < w2
      x[p * 588 + c * 196 + j * 14 + i] = ((inside ? im[(yy * w2 + xx) * 3 + c] : pad[c]) / 255 - MEAN[c]) / STD[c]
    }
  }
  return { x, m, g, box: [x0, y0, w2, h2] }
}
const round = v => { const f = Math.floor(v), d = v - f; return d > .5 || (d === .5 && f % 2) ? f + 1 : f }  // Python 的四捨六入五成雙

// ---- CPU 版
function linear(x, T, dIn, w, b, dOut) {
  const o = new Float32Array(T * dOut)
  for (let k = 0; k < dOut; k += 4) {
    const K = Math.min(4, dOut - k)
    for (let t = 0; t < T; t++) {
      const p = t * dIn
      if (K === 4) {
        let a = 0, c = 0, e = 0, f = 0, i0 = k * dIn, i1 = i0 + dIn, i2 = i1 + dIn, i3 = i2 + dIn
        for (let d = 0; d < dIn; d++) { const v = x[p + d]; a += v * w[i0 + d]; c += v * w[i1 + d]; e += v * w[i2 + d]; f += v * w[i3 + d] }
        const q = t * dOut + k; o[q] = a + b[k]; o[q + 1] = c + b[k + 1]; o[q + 2] = e + b[k + 2]; o[q + 3] = f + b[k + 3]
      } else for (let j = 0; j < K; j++) { let a = b[k + j]; for (let d = 0; d < dIn; d++) a += x[p + d] * w[(k + j) * dIn + d]; o[t * dOut + k + j] = a }
    }
  }
  return o
}
function norm(x, T, w, b) {
  const o = new Float32Array(x.length)
  for (let t = 0; t < T; t++) {
    let m = 0, s = 0; const p = t * D
    for (let d = 0; d < D; d++) m += x[p + d]; m /= D
    for (let d = 0; d < D; d++) { const v = x[p + d] - m; s += v * v }
    s = 1 / Math.sqrt(s / D + 1e-6)
    for (let d = 0; d < D; d++) o[p + d] = (x[p + d] - m) * s * w[d] + b[d]
  }
  return o
}
const erf = v => { const s = v < 0 ? -1 : 1, x = Math.abs(v), t = 1 / (1 + .3275911 * x); return s * (1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - .284496736) * t + .254829592) * t * Math.exp(-x * x)) }
function attend(q, T) {                            // q: T×1152（query、key、value 並排）
  const o = new Float32Array(T * D), s = new Float32Array(T)
  for (let h = 0; h < H; h++) for (let i = 0; i < T; i++) {
    const a = i * 1152 + h * 64; let mx = -1e9, z = 0
    for (let j = 0; j < T; j++) { const b = j * 1152 + 384 + h * 64; let v = 0; for (let d = 0; d < 64; d++) v += q[a + d] * q[b + d]; v /= 8; s[j] = v; if (v > mx) mx = v }
    for (let j = 0; j < T; j++) z += s[j] = Math.exp(s[j] - mx)
    const r = i * D + h * 64
    for (let j = 0; j < T; j++) { const k = s[j] / z, c = j * 1152 + 768 + h * 64; if (k > 1e-7) for (let d = 0; d < 64; d++) o[r + d] += k * q[c + d] }
  }
  return o
}
function embed(x, g) {                             // 切塊投影＋位置
  const T = g * g + 1, y = linear(x, g * g, 588, at.patch_w, at.patch_b, D), o = new Float32Array(T * D), pos = at['pos' + g]
  o.set(at.cls); o.set(y, D)
  for (let i = 0; i < o.length; i++) o[i] += pos[i]
  return o
}
function cpu(x, g, layers) {
  const T = g * g + 1, out = []; x = embed(x, g)
  for (let l = 0; l < L; l++) {
    const p = `l${l}.`
    let y = linear(attend(linear(norm(x, T, at[p + 'n1w'], at[p + 'n1b']), T, D, at[p + 'qkv'], at[p + 'qkvb'], 1152), T), T, D, at[p + 'o'], at[p + 'ob'], D), s = at[p + 's1']
    for (let i = 0; i < x.length; i++) x[i] += y[i] * s[i % D]
    y = linear(norm(x, T, at[p + 'n2w'], at[p + 'n2b']), T, D, at[p + 'f1'], at[p + 'f1b'], 1536)
    for (let i = 0; i < y.length; i++) y[i] *= .5 * (1 + erf(y[i] * Math.SQRT1_2))
    y = linear(y, T, 1536, at[p + 'f2'], at[p + 'f2b'], D); s = at[p + 's2']
    for (let i = 0; i < x.length; i++) x[i] += y[i] * s[i % D]
    if (layers.includes(l + 1)) out.push(norm(x, T, at.nw, at.nb))
  }
  return out
}

// ---- WebGPU 版
const HEAD = `struct P{T:u32,I:u32,O:u32,f:u32} @group(0) @binding(0) var<uniform> p:P;`
const SHADER = {
  linear: HEAD + `@group(0) @binding(1) var<storage,read> x:array<vec4f>;@group(0) @binding(2) var<storage,read> w:array<vec4f>;@group(0) @binding(3) var<storage,read> b:array<f32>;@group(0) @binding(4) var<storage,read_write> o:array<f32>;
fn e(v:f32)->f32{let a=abs(v);let t=1./(1.+.3275911*a);return sign(v)*(1.-((((1.061405429*t-1.453152027)*t+1.421413741)*t-.284496736)*t+.254829592)*t*exp(-a*a));}
@compute @workgroup_size(64) fn main(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) l:u32){
 let t=g.x;let k=g.y*64u+l;if(k>=p.O){return;}let n=p.I/4u;var s=0.;let a=t*n;let c=k*n;
 for(var i=0u;i<n;i++){s+=dot(x[a+i],w[c+i]);}
 s+=b[k];if(p.f==1u){s=s*.5*(1.+e(s*.70710678));}o[t*p.O+k]=s;}`,
  norm: HEAD + `@group(0) @binding(1) var<storage,read> x:array<vec4f>;@group(0) @binding(2) var<storage,read> w:array<vec4f>;@group(0) @binding(3) var<storage,read> b:array<vec4f>;@group(0) @binding(4) var<storage,read_write> o:array<vec4f>;
@compute @workgroup_size(1) fn main(@builtin(workgroup_id) g:vec3u){let a=g.x*96u;var m=vec4f();for(var i=0u;i<96u;i++){m+=x[a+i];}let u=dot(m,vec4f(1.))/384.;
 var s=0.;for(var i=0u;i<96u;i++){let v=x[a+i]-u;s+=dot(v,v);}let r=inverseSqrt(s/384.+1e-6);for(var i=0u;i<96u;i++){o[a+i]=(x[a+i]-u)*r*w[i]+b[i];}}`,
  attend: HEAD + `@group(0) @binding(1) var<storage,read> q:array<vec4f>;@group(0) @binding(4) var<storage,read_write> o:array<vec4f>;
var<workgroup> s:array<f32,640>;var<workgroup> mx:array<f32,16>;var<workgroup> z:f32;
@compute @workgroup_size(16) fn main(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) l:u32){
 let h=g.y;let a=g.x*288u+h*16u;var m=-1e9;
 for(var j=l;j<p.T;j+=16u){let b=j*288u+96u+h*16u;var v=0.;for(var d=0u;d<16u;d++){v+=dot(q[a+d],q[b+d]);}v*=.125;s[j]=v;m=max(m,v);}
 mx[l]=m;workgroupBarrier();
 if(l==0u){var t=-1e9;for(var i=0u;i<16u;i++){t=max(t,mx[i]);}var y=0.;for(var j=0u;j<p.T;j++){let v=exp(s[j]-t);s[j]=v;y+=v;}z=1./y;}
 workgroupBarrier();
 var r=vec4f();for(var j=0u;j<p.T;j++){r+=s[j]*q[j*288u+192u+h*16u+l];}o[g.x*96u+h*16u+l]=r*z;}`,
  add: HEAD + `@group(0) @binding(1) var<storage,read> x:array<vec4f>;@group(0) @binding(2) var<storage,read> w:array<vec4f>;@group(0) @binding(4) var<storage,read_write> o:array<vec4f>;
@compute @workgroup_size(32) fn main(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) l:u32){let i=g.y*32u+l;let k=g.x*96u+i;o[k]+=x[k]*w[i];}`
}
async function startGpu() {
  const ad = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }); if (!ad) return null
  const dev = await ad.requestDevice(), pipe = {}, buf = {}
  let lost = false; dev.lost.then(() => { lost = true; gpu = null })
  for (const k in SHADER) pipe[k] = await dev.createComputePipelineAsync({ layout: 'auto', compute: { module: dev.createShaderModule({ code: SHADER[k] }), entryPoint: 'main' } })
  const U = GPUBufferUsage, make = (n, extra = 0) => dev.createBuffer({ size: n * 4, usage: U.STORAGE | U.COPY_SRC | U.COPY_DST | extra })
  for (const k in at) if (!k.startsWith('patch') && !k.startsWith('pos') && k !== 'cls') { buf[k] = make(at[k].length); dev.queue.writeBuffer(buf[k], 0, at[k]) }
  const state = {}, uni = {}
  const param = (T, I, O, f) => uni[[T, I, O, f]] ??= (() => { const b = dev.createBuffer({ size: 16, usage: U.UNIFORM | U.COPY_DST }); dev.queue.writeBuffer(b, 0, new Uint32Array([T, I, O, f])); return b })()
  return async (x, g, layers) => {
    const T = g * g + 1, s = state[g] ??= { x: make(T * D), a: make(T * D), b: make(T * D), q: make(T * 1152), m: make(T * 1536) }
    dev.queue.writeBuffer(s.x, 0, embed(x, g))
    const enc = dev.createCommandEncoder(), reads = []
    let ps = enc.beginComputePass()
    const go = (k, u, b, gx, gy = 1) => { ps.setPipeline(pipe[k]); ps.setBindGroup(0, dev.createBindGroup({ layout: pipe[k].getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: u } }, ...Object.entries(b).map(([i, v]) => ({ binding: +i, resource: { buffer: v } }))] })); ps.dispatchWorkgroups(gx, gy) }
    const u0 = param(T, D, D, 0), lin = (i, w, b, o, I, O, f = 0) => go('linear', param(T, I, O, f), { 1: i, 2: buf[w], 3: buf[b], 4: o }, T, Math.ceil(O / 64)), nor = (i, w, b, o) => go('normx', u0, { 1: i, 2: buf[w], 3: buf[b], 4: o }, T)
    pipe.normx = pipe.norm; pipe.addx = pipe.add
    // norm、add 沒有用到參數，版面配置裡就沒有 0 號，另外綁定
    const go2 = (k, b, gx, gy = 1) => { ps.setPipeline(pipe[k]); ps.setBindGroup(0, dev.createBindGroup({ layout: pipe[k].getBindGroupLayout(0), entries: Object.entries(b).map(([i, v]) => ({ binding: +i, resource: { buffer: v } })) })); ps.dispatchWorkgroups(gx, gy) }
    for (let l = 0; l < L; l++) {
      const p = `l${l}.`
      go2('norm', { 1: s.x, 2: buf[p + 'n1w'], 3: buf[p + 'n1b'], 4: s.a }, T)
      lin(s.a, p + 'qkv', p + 'qkvb', s.q, D, 1152); go('attend', u0, { 1: s.q, 4: s.a }, T, H); lin(s.a, p + 'o', p + 'ob', s.b, D, D)
      go2('add', { 1: s.b, 2: buf[p + 's1'], 4: s.x }, T, 3)
      go2('norm', { 1: s.x, 2: buf[p + 'n2w'], 3: buf[p + 'n2b'], 4: s.a }, T)
      lin(s.a, p + 'f1', p + 'f1b', s.m, D, 1536, 1); lin(s.m, p + 'f2', p + 'f2b', s.b, 1536, D)
      go2('add', { 1: s.b, 2: buf[p + 's2'], 4: s.x }, T, 3)
      if (layers.includes(l + 1)) {
        go2('norm', { 1: s.x, 2: buf.nw, 3: buf.nb, 4: s.a }, T); ps.end()
        const r = dev.createBuffer({ size: T * D * 4, usage: U.MAP_READ | U.COPY_DST }); enc.copyBufferToBuffer(s.a, 0, r, 0, T * D * 4); reads.push(r); ps = enc.beginComputePass()
      }
    }
    ps.end(); dev.queue.submit([enc.finish()])
    const out = []
    for (const r of reads) { await r.mapAsync(GPUMapMode.READ); out.push(new Float32Array(r.getMappedRange().slice(0))); r.destroy() }
    if (lost) throw Error('gpu lost')
    return out
  }
}

export async function load(base, tell = () => {}) {
  const [meta,r] = await Promise.all([fetch(base+'model.json').then(r=>r.json()),fetch(base+'model.bin')]); if (!r.ok) throw Error('讀不到模型')
  const all = new Uint8Array(meta.bytes), rd = r.body.getReader(); let n = 0
  for (;;) { const { done, value } = await rd.read(); if (done) break; all.set(value, n); n += value.length; tell(n / meta.bytes) }
  if(n !== meta.bytes) throw Error('辨識模型下載不完整')
  open(all.buffer, meta.tensors)
  try { gpu = meta.forceCpu ? null : await startGpu() } catch (e) { gpu = null }
  return gpu ? 'gpu' : 'cpu'
}
export async function run(rgba, w, h, side, layers, forceCpu) {
  const p = prep(rgba, w, h, side); let out
  if (gpu && !forceCpu) try { out = await gpu(p.x, p.g, layers) } catch (e) { gpu = null }
  return { out: out || cpu(p.x, p.g, layers), mask: p.m, g: p.g, box: p.box }
}

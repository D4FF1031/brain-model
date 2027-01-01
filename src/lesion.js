'use strict'
// 病巣を塗り、部位・線維との重なりを調べる。画像とラベルはすべて同じ格子(193×229×193、1mm)
const DIM = [193, 229, 193]
const SPACE = 'MNI152NLin2009cSym-1mm'
const DRAFT = '\u0000下書き' // 自動保存の保存名(利用者の付ける名前と重ならない)
const PLANE = DIM[0] * DIM[1]
const MAX_GAP = 20 // これより離れた断面の間は推定しない(mm)
const isNarrow = matchMedia('(max-width:760px)')
let tool = 'brush'
let pane = 'paint'
let gap = 5 // 断面の間隔(mm)
let bitmap // 画面に出す範囲(0=なし、1=塗った、2=推定)
let inside // 脳の中か
// 塗った断面。断面番号 → {half: 厚みの半分(mm), px: その断面の塗り(0/1), n: マス数}。中身は書き換えず、必ず新しく作る
let drawn = new Map()
let undoStack = []
let lesionHits = [] // {s:構造, d:側, 割合:%, 量:mm³ または 線の数}
let totals = {}
const lineVox = {} // 線維の1本ごとに通る格子の番号
const pct = (v) => (v > 0 && v < 1 ? '1%未満' : `${Math.round(v)}%`)
const vox = (i, j, k) => i + DIM[0] * (j + DIM[1] * k)
const org = (k) => nv.volumes[0].matRAS[4 * k + 3] // 格子の番号0の位置(mm)

// 断面 z0〜z1 だけを画像処理装置へ送る(全体を送ると塗るときに引っかかるため)
function upload(z0, z1) {
  const gl = nv.gl
  gl.activeTexture(gl.TEXTURE7)
  gl.bindTexture(gl.TEXTURE_3D, nv.drawTexture)
  const old = gl.getParameter(gl.UNPACK_ALIGNMENT)
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, z0, DIM[0], DIM[1], z1 - z0 + 1, gl.RED, gl.UNSIGNED_BYTE, bitmap.subarray(z0 * PLANE, (z1 + 1) * PLANE))
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, old)
  nv.drawScene()
}

// ---- 断面の間の推定 ----
// 断面ごとに「ふちからの距離」(内側は正、外側は負)を求め、2枚の間でなめらかに混ぜる
const distCache = new WeakMap()
function signedDist(px) {
  if (distCache.has(px)) return distCache.get(px)
  const [nx, ny] = DIM
  const edt = (on) => { // 値が on のマスまでの距離の2乗
    const f = new Float64Array(PLANE)
    for (let i = 0; i < PLANE; i++) f[i] = px[i] === on ? 0 : 1e9
    const line = (n, at) => {
      const g = new Float64Array(n); const v = new Int32Array(n); const z = new Float64Array(n + 1)
      for (let q = 0; q < n; q++) g[q] = f[at(q)]
      let k = 0
      z[0] = -Infinity; z[1] = Infinity
      for (let q = 1; q < n; q++) {
        let s
        do { const p = v[k]; s = (g[q] + q * q - g[p] - p * p) / (2 * (q - p)) } while (s <= z[k] && --k >= 0)
        k++; v[k] = q; z[k] = s; z[k + 1] = Infinity
      }
      k = 0
      for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; f[at(q)] = (q - v[k]) ** 2 + g[v[k]] }
    }
    for (let x = 0; x < nx; x++) line(ny, (q) => x + q * nx)
    for (let y = 0; y < ny; y++) line(nx, (q) => y * nx + q)
    return f
  }
  const a = edt(0); const b = edt(1)
  const d = new Float32Array(PLANE)
  for (let i = 0; i < PLANE; i++) d[i] = Math.sqrt(a[i]) - Math.sqrt(b[i])
  distCache.set(px, d)
  return d
}

// 塗った断面から、画面に出す範囲(bitmap)を作り直す
function build() {
  bitmap.fill(0)
  const keys = [...drawn.keys()].sort((a, b) => a - b)
  const est = $('est').checked
  for (let z = 0; z < DIM[2]; z++) {
    // 塗った断面は、断面の厚みの分だけ同じ形とみなす
    const near = keys.filter((k) => Math.abs(k - z) <= drawn.get(k).half).sort((a, b) => Math.abs(a - z) - Math.abs(b - z))[0]
    const o = z * PLANE
    if (near !== undefined) {
      const { px } = drawn.get(near)
      for (let i = 0; i < PLANE; i++) if (px[i] && inside[o + i]) bitmap[o + i] = 1
      continue
    }
    const b = keys.findIndex((k) => k > z)
    if (!est || b < 1) continue
    const [k1, k2] = [keys[b - 1], keys[b]]; const [A, B] = [drawn.get(k1), drawn.get(k2)]
    if (k2 - k1 > MAX_GAP || !A.n || !B.n) continue
    const t = (z - k1 - A.half) / (k2 - B.half - k1 - A.half)
    const d1 = signedDist(A.px); const d2 = signedDist(B.px)
    for (let i = 0; i < PLANE; i++) if ((1 - t) * d1[i] + t * d2[i] > 0 && inside[o + i]) bitmap[o + i] = 2
  }
  upload(0, DIM[2] - 1)
}

// 変更を記録し、推定と結果を作り直す
function commit(next) {
  undoStack.push(drawn)
  if (undoStack.length > 50) undoStack.shift()
  drawn = next
  afterChange()
}

let timer
function afterChange() {
  build()
  renderMarks()
  $('undo').disabled = !undoStack.length; $('clear').disabled = !drawn.size
  clearTimeout(timer)
  timer = setTimeout(() => { measure(); store.set('lesions', DRAFT, encode()) }, 120)
}

// ---- 重なりの計算 ----
function measure() {
  const vols = Object.entries(labelVols)
  const count = Object.fromEntries(vols.map(([k]) => [k, new Uint32Array(256)]))
  let all = 0; let free = 0; let guess = 0
  for (let i = 0; i < bitmap.length; i++) {
    if (!bitmap[i]) continue
    all++
    if (bitmap[i] === 2) guess++
    let any = false
    for (const [k, v] of vols) { const n = v.img[i]; if (n) { count[k][n]++; if (!VESSEL.includes(k)) any = true } }
    if (!any) free++
  }
  lesionHits = []
  for (const s of parts()) {
    for (const d of SIDES) {
      if (s.番号) {
        const n = count[s.出典][s.番号[d]]
        if (n) lesionHits.push({ s, d, 割合: (100 * n) / totals[s.出典][s.番号[d]], 量: n })
      } else if (lineVox[key(s, d)]) {
        const L = lineVox[key(s, d)]
        const n = L.filter((l) => l.some((i) => bitmap[i])).length
        if (n) lesionHits.push({ s, d, 割合: (100 * n) / L.length, 量: n, 本: L.length })
      }
    }
  }
  lesionHits.sort((a, b) => b.割合 - a.割合)
  renderHits(all, free, guess)
  renderArteries(all, count)
  updateCandidates()
}

function renderHits(all, free, guess) {
  const cm = (n) => `${(n / 1000).toFixed(n < 1000 ? 2 : 1)}cm³`
  $('artHead').hidden = !all
  $('amount').textContent = all ? cm(all) : ''
  $('estOut').textContent = guess ? `(いまは${pct((100 * guess) / all)})` : ''
  if (!all) { $('hits').innerHTML = '<p class="hint">まだ塗っていません</p>'; return }
  const thr = +$('thr').value
  const row = (h) => `<div class="hit"><span><b>${h.d}</b> ${h.s.名前}${h.s.種類 === '模式図' ? '【模式図】' : ''}${h.本 ? ' <small>線維</small>' : ''}</span><span>${pct(h.割合)}</span><i><b style="width:${Math.max(1, h.割合)}%"></b></i></div>`
  // 視床の核と、追加した線維は、件数が増えるため、それぞれ別の1行にまとめる
  const over = lesionHits.filter((h) => h.割合 >= thr); const few = lesionHits.filter((h) => h.割合 < thr)
  const nuclei = over.filter((h) => h.s.分類 === '視床の核'); const lines = over.filter((h) => h.s.線維 && h.s.初期非表示)
  // 脳幹は、中脳・橋・延髄の区分が出るときは、全体の行を省く
  const main = over.filter((h) => !nuclei.includes(h) && !lines.includes(h) && !(h.s.id === 'brainstem' && over.some((o) => o.s.親 === 'brainstem' && o.d === h.d)))
  const fn = funcs.働き.filter((w) => over.some((h) => w.部位.includes(h.s.id)))
  const group = (name, a) => (a.length ? `<details><summary>${name}(${a.length}件):${a[0].d} ${a[0].s.名前} ${pct(a[0].割合)}${a.length > 1 ? 'など' : ''}</summary>${a.map(row).join('')}</details>` : '')
  const rest = main.slice(5)
  $('hits').innerHTML = (main.slice(0, 5).map(row).join('') || `<p class="hint">重なりが${thr}%以上の部位はありません。</p>`) +
    group('視床の核', nuclei) +
    group('ほかの線維', lines) +
    (rest.length || few.length || free ? `<details><summary>もっと見る(あと${rest.length + few.length}件)</summary>${rest.map(row).join('')}${few.length ? `<p class="hint">${thr}%未満(候補には使いません)</p>${few.map(row).join('')}` : ''}${free ? `<p class="hint">塗った量のうち${pct((100 * free) / all)}は、部位の割り当てがない場所です。</p>` : ''}</details>` : '') +
    (fn.length ? `<details><summary>関連する働き(${fn.length}件)</summary><ul class="ds-rows">${fn.map((w) => `<li><button class="ds-row" data-func="${w.id}">${w.名前}</button></li>`).join('')}</ul></details>` : '')
}

// 塗った範囲が、どの血管の領域に入るか(部位の重なりとは逆に、塗った範囲を100%とする)
function renderArteries(all, count) {
  const every = regions().filter((s) => s.血管).flatMap((s) => SIDES.map((d) => ({ s, d, v: all ? (100 * count[s.出典][s.番号[d]]) / all : 0 }))).filter((h) => h.v).sort((x, y) => y.v - x.v)
  const est = every.filter((h) => h.s.推定); const a = every.filter((h) => !h.s.推定)
  const row = (h) => `<div class="hit art"><span><b>${h.d}</b> ${h.s.名前}</span><span>${pct(h.v)}</span><i><b style="width:${Math.max(1, h.v)}%"></b></i></div>`
  const none = 100 - a.reduce((t, h) => t + h.v, 0)
  $('arts').innerHTML = !all ? '' : (a.slice(0, 3).map(row).join('') || '<p class="hint">血管の領域の割り当てがない場所です。</p>') +
    (a.length > 3 ? `<details><summary>もっと見る(あと${a.length - 3}件)</summary>${a.slice(3).map(row).join('')}</details>` : '') +
    (a.length && none > 0.5 ? `<p class="hint">ほかの${pct(none)}は、割り当てがない場所です。</p>` : '') +
    (est.length ? `<p><b>前脈絡叢動脈の可能性</b> <span class="tag un">推定</span></p>${est.map(row).join('')}` : '')
}

// 線維の1本ごとに、通る格子を1mm未満の間隔で調べておく
async function prepareLines(s, d) {
  await load(s, d)
  const { pts, offsetPt0 } = meshes[key(s, d)]
  const m = nv.volumes[0].matRAS
  const out = []
  for (let l = 0; l < offsetPt0.length; l++) {
    const e = offsetPt0[l + 1] ?? pts.length / 3
    const set = new Set()
    for (let i = offsetPt0[l]; i < e; i++) {
      const p = [pts[3 * i], pts[3 * i + 1], pts[3 * i + 2]]
      const q = i + 1 < e ? [pts[3 * i + 3], pts[3 * i + 4], pts[3 * i + 5]] : p
      const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) / 0.5))
      for (let t = 0; t < n; t++) {
        const v = p.map((c, k) => Math.round(c + ((q[k] - c) * t) / n - m[4 * k + 3]))
        if (v.every((c, k) => c >= 0 && c < DIM[k])) set.add(vox(...v))
      }
    }
    if (set.size) out.push([...set])
  }
  lineVox[key(s, d)] = out
}

// ---- 塗る操作(塗れるのは軸位断だけ) ----
const ratio = () => $('gl').width / $('gl').clientWidth
function tileAt(x, y) {
  const r = ratio()
  return nv.screenSlices.findIndex((s) => { const [l, t, w, h] = s.leftTopWidthHeight; return x * r >= l && x * r < l + w && y * r >= t && y * r < t + h })
}
function voxAt(x, y) {
  const r = ratio()
  const f = nv.canvasPos2frac([x * r, y * r])
  return f[0] < 0 ? null : [0, 1, 2].map((i) => f[i] * DIM[i] - 0.5)
}
const isAxial = (t) => nv.screenSlices[t]?.axCorSag === SLICE_TYPE.AXIAL
const mmAt = (x, y) => voxAt(x, y)?.map((v, i) => v + org(i))
const canPaint = () => !(isNarrow.matches && pane !== 'paint')

// 断面の位置を、選んだ間隔に合わせて移動する
function goTo(p) {
  const z = Math.max(-70, Math.min(80, Math.round(p[2] / gap) * gap))
  moveTo([Math.round(p[0]), Math.round(p[1]), z])
  $('lz').value = z
  $('lzOut').value = `${z}mm`
}
const step = (n) => goTo([pos[0], pos[1], pos[2] + n * gap])

function renderMarks() {
  const at = (z) => (100 * (z + org(2) + 70)) / 150
  const out = []
  for (let z = 0; z < DIM[2]; z++) {
    let v = 0
    for (let i = z * PLANE; i < (z + 1) * PLANE && v !== 1; i++) if (bitmap[i]) v = bitmap[i]
    const last = out.at(-1)
    if (last && last.v === v) last.b = z
    else out.push({ v, a: z, b: z })
  }
  $('marks').innerHTML = out.filter((o) => o.v).map((o) => `<i class="${o.v === 2 ? 'e' : ''}" style="--a:${at(o.a - 0.5)}%;--n:${(100 * (o.b - o.a + 1)) / 150}%"></i>`).join('')
}

function setPan(p, z) {
  nv.setPan2Dxyzmm(z <= 1.02 ? [0, 0, 0, 1] : [...p, z])
  $('zoom').textContent = z <= 1.02 ? '拡大' : `${Math.round(z * 10) / 10}倍`
}

function bindPad() {
  const pad = $('pad')
  const fingers = new Map()
  let st = null // 塗っている最中の情報
  let pinch = null // 2本指の操作
  const at = (e) => { const b = pad.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] }
  const cursor = ([x, y]) => {
    if (!canPaint() || !isAxial(tileAt(x, y))) { pad.innerHTML = ''; return }
    const a = voxAt(x, y); const b = voxAt(x + 4, y)
    const mm = a && b ? Math.hypot(...a.map((v, i) => v - b[i])) / 4 : 0
    pad.innerHTML = mm ? `<circle cx="${x}" cy="${y}" r="${$('bs').value / 2 / mm}"/>` : ''
  }
  // test に当てはまるマスを、いまの断面だけ塗る(または消す)
  const fill = (x0, x1, y0, y1, test, value) => {
    const o = st.z * PLANE
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(DIM[1] - 1, Math.ceil(y1)); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(DIM[0] - 1, Math.ceil(x1)); x++) {
        const i = x + y * DIM[0]
        if (st.px[i] !== value && inside[o + i] && test(x, y)) { st.px[i] = value; bitmap[o + i] = value; st.changed = true }
      }
    }
    upload(st.z, st.z)
  }
  // 前の点からいまの点までの線分から、半径の内側にあるマスを塗る
  const dab = (v) => {
    const r = $('bs').value / 2
    const p = st.last ?? v
    const dx = v[0] - p[0]; const dy = v[1] - p[1]; const len = dx * dx + dy * dy
    const near = [Math.round(v[0]), Math.round(v[1])] // 細いブラシでも、中心の1マスは必ず塗る
    fill(Math.min(p[0], v[0]) - r, Math.max(p[0], v[0]) + r, Math.min(p[1], v[1]) - r, Math.max(p[1], v[1]) + r, (x, y) => {
      const t = len ? Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / len)) : 0
      return (x - p[0] - t * dx) ** 2 + (y - p[1] - t * dy) ** 2 <= r * r || (x === near[0] && y === near[1])
    }, tool === 'erase' ? 0 : 1)
    st.last = v
  }
  const cancel = () => { if (st) { st = null; build() } pad.innerHTML = '' }
  const mid = () => { const [a, b] = [...fingers.values()]; return { c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d: Math.hypot(a[0] - b[0], a[1] - b[1]) } }

  pad.addEventListener('pointerdown', (e) => {
    if (e.button) return
    const p = at(e); const tile = tileAt(...p); const v = voxAt(...p)
    e.preventDefault()
    pad.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, p)
    if (fingers.size === 2) {
      cancel()
      const m = mid()
      const p0 = mmAt(...m.c); const p1 = mmAt(m.c[0] + 10, m.c[1] + 10)
      if (!p0 || !p1 || !isAxial(tileAt(...m.c))) return
      const [px, py, , z] = nv.scene.pan2Dxyzmm
      // 拡大していないときの画像での、指の位置(mm)と、1画素あたりの移動量
      pinch = { d: m.d, c: m.c, m: p0, z, b: [p0[0] * z + px, p0[1] * z + py], k: [((p1[0] - p0[0]) * z) / 10, ((p1[1] - p0[1]) * z) / 10] }
      return
    }
    if (fingers.size > 1 || tile < 0 || !v) return
    if (!canPaint() || !isAxial(tile)) return goTo(mmAt(...p)) // 冠状断・矢状断は、押した位置へ移るだけ
    const z = pos[2] - org(2)
    // 推定した断面に手を入れるときは、推定の形から始める
    const px = drawn.has(z) ? drawn.get(z).px.slice() : bitmap.slice(z * PLANE, (z + 1) * PLANE).map((q) => (q ? 1 : 0))
    st = { id: e.pointerId, tile, z, px, changed: false, last: null }
    dab(v)
    cursor(p)
  })
  pad.addEventListener('pointermove', (e) => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, at(e))
    if (pinch && fingers.size === 2) {
      const m = mid(); const b = [0, 1].map((i) => pinch.b[i] + (m.c[i] - pinch.c[i]) * pinch.k[i])
      const z = Math.max(1, Math.min(6, (pinch.z * m.d) / pinch.d))
      setPan([b[0] - pinch.m[0] * z, b[1] - pinch.m[1] * z, pos[2] * (1 - z)], z)
      return
    }
    if (st && e.pointerId !== st.id) return
    for (const ev of (st && e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e])) {
      const p = at(ev)
      if (st && tileAt(...p) === st.tile) {
        const v = voxAt(...p)
        if (v) dab(v)
      }
    }
    cursor(at(e))
  })
  const end = (e) => {
    fingers.delete(e.pointerId)
    if (fingers.size < 2) pinch = null
    if (!st || e.pointerId !== st.id) return
    const s = st
    st = null
    pad.innerHTML = ''
    if (!s.changed) return
    const next = new Map(drawn)
    const n = s.px.reduce((a, b) => a + b, 0)
    next.delete(s.z)
    // 全部消した断面は、上下の塗りにはさまれているときだけ「病巣なし」として残す(残さないと推定がまた埋めるため)
    const ks = [...next.keys()].filter((k) => next.get(k).n)
    const lo = Math.max(...ks.filter((k) => k < s.z)); const hi = Math.min(...ks.filter((k) => k > s.z))
    if (n || hi - lo <= MAX_GAP) next.set(s.z, { half: gap === 5 ? 2 : 0, px: s.px, n })
    commit(next)
    const c = s.last
    moveTo([Math.round(c[0] + org(0)), Math.round(c[1] + org(1)), pos[2]]) // 塗った場所を、冠状断と矢状断にも出す
  }
  pad.addEventListener('pointerup', end)
  pad.addEventListener('pointercancel', (e) => { fingers.delete(e.pointerId); pinch = null; cancel() })
  pad.addEventListener('pointerleave', () => { if (!st) pad.innerHTML = '' })
  let turn = 0
  pad.addEventListener('wheel', (e) => {
    e.preventDefault()
    turn += e.deltaY
    if (Math.abs(turn) < 40) return // タッチパッドで進みすぎないように
    step(-Math.sign(turn)); turn = 0
    cursor(at(e))
  }, { passive: false })
}

// ---- 保存と読み込み ----
function encode() {
  const runs = []; const planes = []
  for (const [z, { half, px }] of [...drawn].sort((a, b) => a[0] - b[0])) {
    planes.push([z, half])
    for (let i = 0; i < PLANE; i++) if (px[i]) { const s = i; while (i < PLANE && px[i]) i++; runs.push(z * PLANE + s, i - s) }
  }
  return { 種類: 'brain-model病巣', 座標: SPACE, 断面: planes, 範囲: runs }
}

// 断面の記録がない古い保存は、塗りのある断面をすべて1mmの厚みで読み込む
function unpackLesion(o) {
  const bad = () => { throw new Error('病巣ファイルの中身が壊れています。') }
  if (o?.種類 !== 'brain-model病巣' || o.座標 !== SPACE || !Array.isArray(o.範囲)) throw new Error('このアプリの病巣ファイルではありません。')
  const out = new Map()
  const add = (z, half) => { if (!out.has(z)) out.set(z, { half, px: new Uint8Array(PLANE), n: 0 }); return out.get(z) }
  for (const [z, half] of o.断面 ?? []) { if (!(Number.isInteger(z) && z >= 0 && z < DIM[2] && [0, 2].includes(half))) bad(); add(z, half) }
  for (let i = 0; i < o.範囲.length; i += 2) {
    let [s, n] = [o.範囲[i], o.範囲[i + 1]]
    if (!(Number.isInteger(s) && Number.isInteger(n) && s >= 0 && n > 0 && s + n <= bitmap.length)) bad()
    while (n > 0) { // 断面をまたぐ範囲は分ける
      const z = Math.floor(s / PLANE); const len = Math.min(n, (z + 1) * PLANE - s); const p = add(z, 0)
      p.px.fill(1, s - z * PLANE, s - z * PLANE + len); p.n += len
      s += len; n -= len
    }
  }
  return out
}
const openLesion = (o) => {
  commit(unpackLesion(o)) // 「戻す」で、読み込む前に戻せる
  const k = [...drawn].filter(([, v]) => v.n).map(([z]) => z).sort((a, b) => a - b)
  if (k.length) goTo([pos[0], pos[1], k[k.length >> 1] + org(2)])
}

function renderLesions() {
  const names = [...store.mem.lesions.keys()].filter((k) => k !== DRAFT)
  $('lesions').innerHTML = (store.ok ? '' : '<p class="warn">このブラウザには保存できません。ページを閉じると、病巣は消えます。</p>') + names.map((n, i) => `<div class="tbl"><label>${esc(n)}</label><button data-get="${i}">読み込む</button><button data-del="${i}">削除</button></div>`).join('')
}

function bindSave() {
  const names = () => [...store.mem.lesions.keys()].filter((k) => k !== DRAFT)
  $('lesSave').addEventListener('click', async () => {
    const n = $('lesName').value.trim()
    if (!n) { $('lesNote').textContent = '保存する名前を入れてください。'; return }
    if (store.mem.lesions.has(n) && await ask(`<h2>上書きの確認</h2><p>「${esc(n)}」はすでにあります。上書きしますか?</p>`, [['ok', '上書きする'], ['', 'やめる']]) !== 'ok') return
    await store.set('lesions', n, encode())
    $('lesNote').textContent = store.ok ? `「${n}」を保存しました。` : 'このブラウザには保存できません。ページを閉じると消えます。'
    renderLesions()
  })
  $('lesions').addEventListener('click', async (e) => {
    const { get, del } = e.target.dataset
    const n = names()[get ?? del]
    if (get !== undefined) { openLesion(store.mem.lesions.get(n)); $('lesName').value = n; $('lesNote').textContent = `「${n}」を読み込みました。「戻す」で前の状態に戻せます。` }
    if (del === undefined || await ask(`<h2>病巣の削除</h2><p>「${esc(n)}」を削除しますか?</p>`, [['ok', '削除する'], ['', 'やめる']]) !== 'ok') return
    await store.del('lesions', n)
    renderLesions()
  })
  if (/claude/.test(location.hostname)) { $('lesOut').disabled = true; $('lesNote').textContent = 'この確認用ページでは、ファイルへの書き出しは使えません。' }
  $('lesOut').addEventListener('click', () => {
    const t = new Date(); const day = `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}`
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(encode())], { type: 'application/json' }))
    a.download = `病巣_${$('lesName').value.trim().replace(/[\\/:*?"<>|]/g, '_') || '名前なし'}_${day}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  })
  $('lesIn').addEventListener('click', () => { $('lesFile').value = ''; $('lesFile').click() })
  $('lesFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]
    if (!f) return
    try { openLesion(JSON.parse(await f.text())); $('lesNote').textContent = `${f.name} を読み込みました。` } catch (err) { $('lesNote').textContent = '読み込めませんでした。' + (err instanceof SyntaxError ? 'このアプリの病巣ファイルではありません。' : err.message) }
  })
}

// ---- 観察と病巣の切り替え ----
function setMode(m) {
  mode = m
  showCandidates(false)
  document.body.dataset.mode = m
  for (const b of $('tabs').children) b.setAttribute('aria-pressed', b.dataset.mode === m)
  $('pad').toggleAttribute('hidden', m !== 'lesion')
  nv.drawOpacity = m === 'lesion' ? 0.6 : 0
  nv.opts.crosshairWidth = m === 'lesion' ? 0.3 : 1 // 塗った場所が十字で隠れないように
  setPan([0, 0, 0], 1)
  startFlow()
  if (m === 'lesion') nv.opts.sliceType = SLICE_TYPE.MULTIPLANAR // 「3Dだけ」のままだと、断面の並びが使われない
  if (m === 'lesion') { setPane('paint'); goTo(pos) } else { nv.customLayout = []; $('layout').querySelector('[aria-pressed=true]').click() }
  paintSlices()
  document.querySelector('aside').scrollTop = 0
}

function setPane(p) {
  pane = p
  showCandidates(false)
  document.body.dataset.pane = p
  for (const b of $('panes').children) b.setAttribute('aria-pressed', b.dataset.pane === p)
  arrange()
}

// 軸位断を大きく置く。スマホで塗るときは軸位断だけ、それ以外は冠状断・矢状断も小さく並べる
function arrange() {
  // スマホでは、軸位断を動かすバーを画像の右はしに縦に置く
  const bar = document.querySelector('.nav')
  if (isNarrow.matches) $('view').append(bar); else $('tool').after(bar)
  if (mode !== 'lesion') return
  const { AXIAL, CORONAL, SAGITTAL } = SLICE_TYPE
  const w = isNarrow.matches ? 0.55 : 0.68
  nv.setCustomLayout(isNarrow.matches && pane === 'paint'
    ? [{ sliceType: AXIAL, position: [0, 0, 1, 1] }]
    : [{ sliceType: AXIAL, position: [0, 0, w, 1] }, { sliceType: CORONAL, position: [w, 0, 1 - w, 0.5] }, { sliceType: SAGITTAL, position: [w, 0.5, 1 - w, 0.5] }])
}

async function initLesion() {
  document.body.dataset.mode = 'view'
  const t1 = nv.volumes[0].img
  const vols = Object.entries(labelVols)
  if ([nv.volumes[0], ...vols.map(([, v]) => v)].some((v) => DIM.some((n, i) => v.dimsRAS[i + 1] !== n) || v.img.length !== DIM[0] * DIM[1] * DIM[2])) throw new Error('画像と部位の格子が一致しません')
  inside = new Uint8Array(t1.length)
  totals = Object.fromEntries(vols.map(([k]) => [k, new Uint32Array(256)]))
  for (let i = 0; i < t1.length; i++) {
    inside[i] = t1[i] > 0 ? 1 : 0
    for (const [k, v] of vols) if (v.img[i]) { totals[k][v.img[i]]++; inside[i] = 1 }
  }
  nv.createEmptyDrawing()
  bitmap = nv.drawBitmap
  nv.setDrawColormap({ R: [0, 255, 255], G: [0, 50, 224], B: [0, 50, 130], A: [0, 255, 170], I: [0, 1, 2], labels: ['', '塗った', '推定'] })
  nv.drawOpacity = 0
  await store.open()
  await loadPapers()
  await Promise.all(regions().filter((s) => s.線維).flatMap((s) => SIDES.map((d) => prepareLines(s, d))))
  const draft = store.mem.lesions.get(DRAFT)
  if (draft) try { drawn = unpackLesion(draft) } catch { /* 壊れた下書きは使わない */ }
  build(); renderMarks()
  $('undo').disabled = true; $('clear').disabled = !drawn.size
  measure(); renderLesions(); bindPad(); bindSave()

  $('tabs').addEventListener('click', (e) => { if (e.target.dataset.mode) setMode(e.target.dataset.mode) })
  $('panes').addEventListener('click', (e) => { if (e.target.dataset.pane) { setPane(e.target.dataset.pane); document.querySelector('aside').scrollTop = 0 } })
  isNarrow.addEventListener('change', arrange)
  $('vpanes').addEventListener('click', (e) => {
    const v = e.target.dataset.vpane
    if (!v) return
    if ($('find').value) { $('find').value = ''; $('find').dispatchEvent(new Event('input')) }
    document.body.dataset.vpane = v
    for (const b of $('vpanes').children) b.setAttribute('aria-pressed', b === e.target)
    document.querySelector('aside').scrollTop = 0
  })
  $('tool').addEventListener('click', (e) => {
    if (!e.target.dataset.t) return
    tool = e.target.dataset.t
    for (const b of $('tool').querySelectorAll('[data-t]')) b.setAttribute('aria-pressed', b === e.target)
  })
  $('up').addEventListener('click', () => step(1))
  $('down').addEventListener('click', () => step(-1))
  $('lz').addEventListener('input', () => goTo([pos[0], pos[1], +$('lz').value]))
  $('zoom').addEventListener('click', () => {
    const z = { 1: 2, 2: 3 }[Math.round(nv.scene.pan2Dxyzmm[3])] ?? 1
    setPan(pos.map((v) => (1 - z) * v), z)
  })
  $('gap').addEventListener('click', (e) => {
    if (!e.target.dataset.g) return
    gap = +e.target.dataset.g
    $('lz').step = gap
    for (const b of $('gap').children) b.setAttribute('aria-pressed', b === e.target)
    goTo(pos)
  })
  $('ovl').addEventListener('change', paintSlices)
  $('est').addEventListener('change', afterChange)
  $('undo').addEventListener('click', () => { if (undoStack.length) { drawn = undoStack.pop(); afterChange() } })
  $('clear').addEventListener('click', () => { if (drawn.size) commit(new Map()) })
  $('hits').addEventListener('click', (e) => { if (e.target.dataset.func) openFunction(e.target.dataset.func) })
  const show = () => { $('bsOut').value = `${$('bs').value}mm`; $('thrOut').value = `${$('thr').value}%以上` }
  for (const k of ['bs', 'thr']) $(k).addEventListener('input', () => { show(); if (k === 'thr') measure() })
  show()
}

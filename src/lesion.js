'use strict'
// 病巣を塗り、部位・線維との重なりを調べる。画像とラベルはすべて同じ格子(193×229×193、1mm)
const DIM = [193, 229, 193]
const AXIS = { x: 0, y: 1, z: 2 }
const SPACE = 'MNI152NLin2009cSym-1mm'
const DRAFT = '\u0000下書き' // 自動保存の保存名(利用者の付ける名前と重ならない)
let tool = 'brush'
let plane = 'z'
let zoom = 1
let bitmap // 塗った範囲(1=塗った)
let inside // 脳の中か
let undoStack = []
let lesionHits = [] // {s:構造, d:側, 割合:%, 量:mm³ または 線の数}
let totals = {}
const lineVox = {} // 線維の1本ごとに通る格子の番号
const pct = (v) => (v > 0 && v < 1 ? '1%未満' : `${Math.round(v)}%`)
const vox = (i, j, k) => i + DIM[0] * (j + DIM[1] * k)

// 変わった範囲だけを画像処理装置へ送る(全体を送ると塗るときに引っかかるため)
function upload(lo, hi) {
  const gl = nv.gl
  gl.activeTexture(gl.TEXTURE7)
  gl.bindTexture(gl.TEXTURE_3D, nv.drawTexture)
  const set = (a, r, h, p, y, z) => { [[gl.UNPACK_ALIGNMENT, a], [gl.UNPACK_ROW_LENGTH, r], [gl.UNPACK_IMAGE_HEIGHT, h], [gl.UNPACK_SKIP_PIXELS, p], [gl.UNPACK_SKIP_ROWS, y], [gl.UNPACK_SKIP_IMAGES, z]].forEach(([k, v]) => gl.pixelStorei(k, v)) }
  const old = gl.getParameter(gl.UNPACK_ALIGNMENT)
  set(1, DIM[0], DIM[1], lo[0], lo[1], lo[2])
  gl.texSubImage3D(gl.TEXTURE_3D, 0, lo[0], lo[1], lo[2], hi[0] - lo[0] + 1, hi[1] - lo[1] + 1, hi[2] - lo[2] + 1, gl.RED, gl.UNSIGNED_BYTE, bitmap)
  set(old, 0, 0, 0, 0, 0)
  nv.drawScene()
}
const uploadAll = () => upload([0, 0, 0], DIM.map((n) => n - 1))

// 平面 ax の上の形 test(a,b) を、厚みの分だけ塗る(または消す)。変えた格子を changed に入れる
function stamp(ax, c, box, test, value, changed) {
  const [a, b] = [0, 1, 2].filter((i) => i !== ax)
  const half = (+$('th').value - 1) / 2
  const clip = (v, i) => Math.max(0, Math.min(DIM[i] - 1, v))
  const lo = []; const hi = []
  lo[ax] = clip(c - half, ax); hi[ax] = clip(c + half, ax)
  lo[a] = clip(Math.floor(box[0]), a); hi[a] = clip(Math.ceil(box[1]), a)
  lo[b] = clip(Math.floor(box[2]), b); hi[b] = clip(Math.ceil(box[3]), b)
  const p = []
  for (p[b] = lo[b]; p[b] <= hi[b]; p[b]++) {
    for (p[a] = lo[a]; p[a] <= hi[a]; p[a]++) {
      if (!test(p[a], p[b])) continue
      for (p[ax] = lo[ax]; p[ax] <= hi[ax]; p[ax]++) {
        const i = vox(p[0], p[1], p[2])
        if (bitmap[i] !== value && (!value || inside[i])) { bitmap[i] = value; changed.push(i) }
      }
    }
  }
  upload(lo, hi)
}

function commit(changed) {
  if (!changed.length) return
  undoStack.push(Uint32Array.from(changed)) // 値は0か1なので、戻すときは反転する
  if (undoStack.length > 50) undoStack.shift()
  afterChange()
}

let timer
function afterChange() {
  $('undo').disabled = !undoStack.length
  clearTimeout(timer)
  timer = setTimeout(() => { measure(); store.set('lesions', DRAFT, encode()) }, 120)
}

// ---- 重なりの計算 ----
function measure() {
  const vols = Object.entries(labelVols)
  const count = Object.fromEntries(vols.map(([k]) => [k, new Uint32Array(256)]))
  let all = 0; let free = 0
  for (let i = 0; i < bitmap.length; i++) {
    if (!bitmap[i]) continue
    all++
    let any = false
    for (const [k, v] of vols) { const n = v.img[i]; if (n) { count[k][n]++; any = true } }
    if (!any) free++
  }
  lesionHits = []
  for (const s of regions()) {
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
  renderHits(all, free)
  updateCandidates()
}

function renderHits(all, free) {
  if (!all) { $('hits').innerHTML = '<p class="hint">まだ塗られていません。</p>'; return }
  const thr = +$('thr').value
  const cm = (n) => `${(n / 1000).toFixed(n < 1000 ? 2 : 1)}cm³`
  const row = (h) => `<div class="hit"><span><b>${h.d}</b> ${h.s.名前}${h.s.種類 === '模式図' ? '【模式図】' : ''}</span><span>${pct(h.割合)}</span><small>${h.本 ? `線維 ${h.本}本のうち${h.量}本が通る` : cm(h.量)}</small><i><b style="width:${Math.max(1, h.割合)}%"></b></i></div>`
  const part = (t, a) => (a.length ? `<h2>${t}</h2>${a.map(row).join('')}` : '')
  const main = lesionHits.filter((h) => h.割合 >= thr); const few = lesionHits.filter((h) => h.割合 < thr)
  const fn = funcs.働き.filter((w) => main.some((h) => w.部位.includes(h.s.id)))
  $('hits').innerHTML = `<p>塗った量:${cm(all)}</p>` +
    part('線維', main.filter((h) => h.本)) + part('部位', main.filter((h) => !h.本)) +
    (main.length ? '' : `<p class="hint">重なりが${thr}%以上の部位はありません。</p>`) +
    (few.length ? `<details><summary>わずかな重なり(${thr}%未満)${few.length}件</summary>${few.map(row).join('')}</details>` : '') +
    (free ? `<p class="hint">塗った量のうち${pct((100 * free) / all)}は、部位の割り当てがない場所です。</p>` : '') +
    (fn.length ? `<p class="hint">重なった部位を含む働き(障害されるという意味ではありません):</p><div class="row">${fn.map((w) => `<button data-func="${w.id}">${w.名前}</button>`).join('')}</div>` : '')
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

// ---- 塗る操作 ----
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
const tileAxis = (t) => ({ [SLICE_TYPE.AXIAL]: 2, [SLICE_TYPE.CORONAL]: 1, [SLICE_TYPE.SAGITTAL]: 0 }[nv.screenSlices[t]?.axCorSag])

function bindPad() {
  const pad = $('pad')
  let st = null // 塗っている最中の情報
  const at = (e) => { const b = pad.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] }
  const cursor = ([x, y]) => {
    if (tool === 'lasso') { pad.innerHTML = st ? `<polyline points="${st.scr.map((p) => p.join()).join(' ')}"/>` : `<circle cx="${x}" cy="${y}" r="3"/>`; return }
    const a = voxAt(x, y); const b = voxAt(x + 8, y)
    const mm = a && b ? Math.hypot(...a.map((v, i) => v - b[i])) / 8 : 0
    pad.innerHTML = mm ? `<circle cx="${x}" cy="${y}" r="${$('bs').value / 2 / mm}"/>` : ''
  }
  // 前の点からいまの点までの線分から、半径の内側にあるマスを塗る
  const dab = (v) => {
    const [a, b] = [0, 1, 2].filter((i) => i !== st.ax)
    const r = $('bs').value / 2
    const p = st.last ?? v
    const dx = v[a] - p[a]; const dy = v[b] - p[b]; const len = dx * dx + dy * dy
    const near = [Math.round(v[a]), Math.round(v[b])] // 細いブラシでも、中心の1マスは必ず塗る
    const test = (i, j) => {
      const t = len ? Math.max(0, Math.min(1, ((i - p[a]) * dx + (j - p[b]) * dy) / len)) : 0
      return (i - p[a] - t * dx) ** 2 + (j - p[b] - t * dy) ** 2 <= r * r || (i === near[0] && j === near[1])
    }
    stamp(st.ax, st.c, [Math.min(p[a], v[a]) - r, Math.max(p[a], v[a]) + r, Math.min(p[b], v[b]) - r, Math.max(p[b], v[b]) + r], test, tool === 'erase' ? 0 : 1, st.changed)
    st.last = v
  }
  pad.addEventListener('pointerdown', (e) => {
    if (e.button || st) return
    const p = at(e); const tile = tileAt(...p); const ax = tileAxis(tile); const v = voxAt(...p)
    if (ax === undefined || !v) return
    e.preventDefault()
    pad.setPointerCapture(e.pointerId)
    st = { id: e.pointerId, tile, ax, c: Math.round(pos[ax] - nv.volumes[0].matRAS[4 * ax + 3]), changed: [], last: null, scr: [p], poly: [v] }
    if (tool !== 'lasso') dab(v)
    cursor(p)
  })
  pad.addEventListener('pointermove', (e) => {
    if (st && e.pointerId !== st.id) return
    for (const ev of (st && e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e])) {
      const p = at(ev)
      if (st && tileAt(...p) === st.tile) {
        const v = voxAt(...p)
        if (v && tool === 'lasso') { st.scr.push(p); st.poly.push(v) } else if (v) dab(v)
      }
    }
    cursor(at(e))
  })
  const end = (e) => {
    if (!st || e.pointerId !== st.id) return
    const s = st
    st = null
    if (tool === 'lasso' && s.poly.length > 2 && e.type === 'pointerup') {
      const [a, b] = [0, 1, 2].filter((i) => i !== s.ax)
      const P = s.poly.map((v) => [v[a], v[b]])
      const X = P.map((q) => q[0]); const Y = P.map((q) => q[1])
      const inPoly = (x, y) => { let r = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) r = !r; return r }
      stamp(s.ax, s.c, [Math.min(...X), Math.max(...X), Math.min(...Y), Math.max(...Y)], inPoly, 1, s.changed)
    }
    pad.innerHTML = ''
    commit(s.changed)
    if (plane === 'all') moveTo(s.poly[0].map((v, i) => Math.round(v) + nv.volumes[0].matRAS[4 * i + 3])) // 3断面のときは、塗った場所をほかの断面にも出す
  }
  pad.addEventListener('pointerup', end)
  pad.addEventListener('pointercancel', end)
  pad.addEventListener('pointerleave', () => { if (!st) pad.innerHTML = '' })
  pad.addEventListener('wheel', (e) => { e.preventDefault(); step(Math.sign(e.deltaY) * -1, tileAxis(tileAt(...at(e)))) }, { passive: false })
}

function step(n, ax = AXIS[plane] ?? 2) {
  const p = [...pos]
  const el = $('xyz'[ax])
  p[ax] = Math.max(+el.min, Math.min(+el.max, Math.round(p[ax]) + n))
  moveTo(p)
}

function setZoom(z) {
  zoom = z
  for (const b of $('zoom').children) b.setAttribute('aria-pressed', +b.dataset.z === z)
  nv.setPan2Dxyzmm([...pos.map((v) => (1 - z) * v), z])
}

// ---- 保存と読み込み ----
function encode() {
  const runs = []
  for (let i = 0; i < bitmap.length; i++) if (bitmap[i]) { const s = i; while (bitmap[i]) i++; runs.push(s, i - s) }
  return { 種類: 'brain-model病巣', 座標: SPACE, 範囲: runs }
}

// 読み込みも1回の操作として記録し、「元に戻す」で戻せるようにする
function decodeInto(o) {
  if (o?.種類 !== 'brain-model病巣' || o.座標 !== SPACE || !Array.isArray(o.範囲)) throw new Error('このアプリの病巣ファイルではありません。')
  const next = new Uint8Array(bitmap.length)
  for (let i = 0; i < o.範囲.length; i += 2) {
    const [s, n] = [o.範囲[i], o.範囲[i + 1]]
    if (!(Number.isInteger(s) && Number.isInteger(n) && s >= 0 && n > 0 && s + n <= next.length)) throw new Error('病巣ファイルの中身が壊れています。')
    next.fill(1, s, s + n)
  }
  const changed = []
  for (let i = 0; i < next.length; i++) if (next[i] !== bitmap[i]) { bitmap[i] = next[i]; changed.push(i) }
  uploadAll()
  commit(changed)
}

function renderLesions() {
  const names = [...store.mem.lesions.keys()].filter((k) => k !== DRAFT)
  $('lesions').innerHTML = names.map((n, i) => `<div class="tbl"><label>${esc(n)}</label><button data-get="${i}">読み込む</button><button data-del="${i}">削除</button></div>`).join('')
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
    if (get !== undefined) { decodeInto(store.mem.lesions.get(n)); $('lesName').value = n; $('lesNote').textContent = `「${n}」を読み込みました。「元に戻す」で前の状態に戻せます。` }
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
    try { decodeInto(JSON.parse(await f.text())); $('lesNote').textContent = `${f.name} を読み込みました。` } catch (err) { $('lesNote').textContent = '読み込めませんでした。' + (err instanceof SyntaxError ? 'このアプリの病巣ファイルではありません。' : err.message) }
  })
}

// ---- 観察と病巣の切り替え ----
function setMode(m) {
  mode = m
  document.body.dataset.mode = m
  for (const b of $('tabs').children) b.setAttribute('aria-pressed', b.dataset.mode === m)
  $('pad').toggleAttribute('hidden', m !== 'lesion' || tool === 'move')
  nv.drawOpacity = m === 'lesion' ? 0.6 : 0
  nv.opts.crosshairWidth = m === 'lesion' ? 0.3 : 1 // 塗った場所が十字で隠れないように
  if (m === 'lesion') setPlane(plane)
  else { setZoom(1); $('layout').querySelector('[aria-pressed=true]').click() }
  paintSlices()
  document.querySelector('aside').scrollTop = 0
}

function setPlane(p) {
  plane = p
  for (const b of $('plane').children) b.setAttribute('aria-pressed', b.dataset.p === p)
  nv.opts.multiplanarShowRender = SHOW_RENDER.NEVER
  nv.setSliceType({ x: SLICE_TYPE.SAGITTAL, y: SLICE_TYPE.CORONAL, z: SLICE_TYPE.AXIAL }[p] ?? SLICE_TYPE.MULTIPLANAR)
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
  nv.setDrawColormap({ R: [0, 255], G: [0, 60], B: [0, 60], A: [0, 255], I: [0, 1], labels: ['', '病巣'] })
  nv.drawOpacity = 0
  await store.open()
  await Promise.all(regions().filter((s) => s.線維).flatMap((s) => SIDES.map((d) => prepareLines(s, d))))
  const draft = store.mem.lesions.get(DRAFT)
  if (draft) try { decodeInto(draft); undoStack = [] } catch { /* 壊れた下書きは使わない */ }
  $('undo').disabled = true
  measure(); renderTables(); renderLesions(); bindTables(); bindPad(); bindSave()

  $('tabs').addEventListener('click', (e) => { if (e.target.dataset.mode) setMode(e.target.dataset.mode) })
  $('tool').addEventListener('click', (e) => {
    if (!e.target.dataset.t) return
    tool = e.target.dataset.t
    for (const b of $('tool').children) b.setAttribute('aria-pressed', b === e.target)
    $('pad').toggleAttribute('hidden', tool === 'move')
  })
  $('plane').addEventListener('click', (e) => { if (e.target.dataset.p) setPlane(e.target.dataset.p) })
  $('slice').addEventListener('click', (e) => { if (e.target.dataset.n) step(+e.target.dataset.n) })
  $('zoom').addEventListener('click', (e) => { if (e.target.dataset.z) setZoom(+e.target.dataset.z) })
  $('ovl').addEventListener('change', paintSlices)
  $('undo').addEventListener('click', () => {
    const u = undoStack.pop()
    if (!u) return
    for (const i of u) bitmap[i] ^= 1
    uploadAll(); afterChange()
  })
  $('clear').addEventListener('click', () => {
    const changed = []
    for (let i = 0; i < bitmap.length; i++) if (bitmap[i]) { bitmap[i] = 0; changed.push(i) }
    uploadAll(); commit(changed)
  })
  $('hits').addEventListener('click', (e) => { if (e.target.dataset.func) { setMode('view'); openFunction(e.target.dataset.func) } })
  const show = () => { $('bsOut').value = `${$('bs').value}mm`; $('thOut').value = `${$('th').value}mm`; $('thrOut').value = `${$('thr').value}%以上` }
  for (const k of ['bs', 'th', 'thr']) $(k).addEventListener('input', () => { show(); if (k === 'thr') measure() })
  show()
}

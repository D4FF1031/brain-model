'use strict'
// 信号の流れ。3Dの上に重ねた層に、線維に沿って動く粒を描く(3D自体は描き直さないので軽い)
// 向きは structures.json の「流れ」に書いた線維だけ。速さは見やすさで決めた値で、実際の速さではない
const FLOW = { 速さ: 45, 間隔: 65, 尾: 11, 本数: 36 } // mm/秒、mm、mm、片側の本数
const flowOn = new Set() // 流れを出している構造ID
const flowPaths = {} // 「構造ID_L / _R」→ 線ごとの点と、始まりからの距離
let flowRun = false

// 始まりの側から並べ直し、間引いた線を作る
function flowPath(s, d) {
  const k = key(s, d)
  if (flowPaths[k]) return flowPaths[k]
  const { pts, offsetPt0 } = meshes[k]
  const step = Math.max(1, offsetPt0.length / FLOW.本数)
  const out = []
  for (let n = 0; n < offsetPt0.length; n += step) {
    const l = Math.floor(n)
    const p = []
    for (let i = offsetPt0[l]; i < (offsetPt0[l + 1] ?? pts.length / 3); i++) p.push([pts[3 * i], pts[3 * i + 1], pts[3 * i + 2]])
    if (p.length < 2) continue
    if (s.流れ === '上から下' && p[0][2] < p.at(-1)[2]) p.reverse()
    const at = [0]
    for (let i = 1; i < p.length; i++) at.push(at[i - 1] + Math.hypot(...p[i].map((v, a) => v - p[i - 1][a])))
    out.push({ p, at, len: at.at(-1), shift: ((out.length * 0.618) % 1) * FLOW.間隔 }) // 粒がそろわないように、始まりをずらす
  }
  return (flowPaths[k] = out)
}

function drawFlow(t) {
  const c = $('flow'); const g = c.getContext('2d')
  const list = mode === 'view' ? conf.構造.filter((s) => flowOn.has(s.id) && shown.has(s.id)).flatMap((s) => SIDES.filter((d) => sideOn(d) && meshes[key(s, d)]).map((d) => [s, d])) : []
  if (c.width !== $('gl').width || c.height !== $('gl').height) { c.width = $('gl').width; c.height = $('gl').height }
  g.clearRect(0, 0, c.width, c.height)
  if (!list.length) { flowRun = false; return }
  requestAnimationFrame(drawFlow)
  const tile = nv.screenSlices.find((s) => s.axCorSag === SLICE_TYPE.RENDER)
  if (!tile) return
  const [L, T, w, h] = tile.leftTopWidthHeight
  const [m] = nv.calculateMvpMatrix(null, [L, T, w, h], nv.scene.renderAzimuth, nv.scene.renderElevation)
  const xy = ([x, y, z]) => [L + ((m[0] * x + m[4] * y + m[8] * z + m[12] + 1) / 2) * w, T + ((1 - (m[1] * x + m[5] * y + m[9] * z + m[13])) / 2) * h]
  const r = c.width / c.clientWidth
  const size = Math.max(0.5, Math.min(1, Math.min(w, h) / r / 420)) // 3Dが小さいときは、粒を小さく、少なくする
  g.save()
  g.beginPath(); g.rect(L, T, w, h); g.clip()
  g.strokeStyle = g.fillStyle = getComputedStyle(c).color
  g.lineCap = 'round'; g.lineWidth = 1.6 * r * size
  const dot = 2.2 * r * size
  const tails = new Path2D(); const heads = new Path2D()
  for (const [s, d] of list) {
    for (const { p, at, len, shift } of flowPath(s, d).filter((_, i) => size > 0.7 || i % 2 === 0)) {
      const point = (q, i) => { const f = (q - at[i]) / (at[i + 1] - at[i] || 1); return xy(p[i].map((v, a) => v + (p[i + 1][a] - v) * f)) }
      for (let q = ((t / 1000) * FLOW.速さ + shift) % FLOW.間隔; q < len + FLOW.尾; q += FLOW.間隔) {
        const a = Math.max(0, q - FLOW.尾); const b = Math.min(len, q)
        let i = 0
        while (i < at.length - 2 && at[i + 1] <= a) i++
        tails.moveTo(...point(a, i))
        while (i < at.length - 2 && at[i + 1] < b) tails.lineTo(...xy(p[++i]))
        const e = point(b, i)
        tails.lineTo(...e)
        if (q <= len) { heads.moveTo(e[0] + dot, e[1]); heads.arc(...e, dot, 0, 7) }
      }
    }
  }
  g.globalAlpha = 0.45; g.stroke(tails)
  g.globalAlpha = 1; g.fill(heads)
  g.restore()
}

function toggleFlow(id) {
  if (!flowOn.delete(id)) {
    flowOn.add(id)
    if ($('layout').querySelector('[data-v=slices]').getAttribute('aria-pressed') === 'true') $('layout').querySelector('[data-v=multi]').click() // 3Dが出ていないと見えないため
  }
  for (const b of document.querySelectorAll('[data-flow]')) b.setAttribute('aria-pressed', flowOn.has(b.dataset.flow))
  startFlow()
}

// 線維を選び直したときや、観察に戻ったときにも呼ぶ。出すものがなければ、1回で止まる
function startFlow() {
  if (flowRun || !flowOn.size) return
  flowRun = true
  requestAnimationFrame(drawFlow)
}

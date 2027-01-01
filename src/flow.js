'use strict'
// 信号の流れ。3Dの上に重ねた層に、経路をめぐる粒を描く(3D自体は描き直さないので軽い)
// 経路は functions.json の「動き」に書く。線維のデータがある区間はデータに沿って、ない区間は点線(模式図)で結ぶ
// 速さは見やすさで決めた値で、実際の速さではない
const FLOW = { 速さ: 42, 本数: 14, 粒: 3, 広がり: 0.9, 尾: 0.22, 休み: 0.9 } // mm/秒、線の数、1本の粒、粒の前後の幅(秒)、尾(秒)、1周ごとの間(秒)
let route = null // 動かしている経路
let flowRun = false
let routeAsk = 0 // 何回めの頼みか。読み込みの間に押し直したら、古いほうはやめる
let sideBefore = null // 経路を出す前の「両側・左だけ・右だけ」

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

// 線維のデータから、向きをそろえた線を n 本取り出す
function fiberLines(ids, d, up, n) {
  const out = []
  ids.forEach((id, j) => {
    const { pts, offsetPt0 } = meshes[key({ id }, d)]
    const count = Math.floor((n + j) / ids.length)
    for (let i = 0; i < count; i++) {
      const l = Math.floor(((i + 0.5) * offsetPt0.length) / count)
      const p = []
      for (let k = offsetPt0[l]; k < (offsetPt0[l + 1] ?? pts.length / 3); k++) p.push([pts[3 * k], pts[3 * k + 1], pts[3 * k + 2]])
      if ((p[0][2] < p.at(-1)[2]) !== up) p.reverse()
      out.push(p)
    }
  })
  return out
}

// 点をなめらかに結ぶ(Catmull-Rom)
function smooth(q) {
  const out = [q[0]]
  for (let i = 0; i < q.length - 1; i++) {
    const [a, b, c, d] = [q[i - 1] ?? q[i], q[i], q[i + 1], q[i + 2] ?? q[i + 1]]
    for (let k = 1; k <= 10; k++) {
      const t = k / 10
      out.push(b.map((v, x) => 0.5 * (2 * v + (c[x] - a[x]) * t + (2 * a[x] - 5 * v + 4 * c[x] - d[x]) * t * t + (3 * v - a[x] - 3 * c[x] + d[x]) * t * t * t)))
    }
  }
  return out
}

// 段ごとの線を作る。座標は「左の大脳から」で書いてあるので、右のときは左右を返す
function buildRoute(w, d) {
  const m = ([x, y, z]) => [d === '左' ? x : -x, y, z]
  const n = FLOW.本数
  const real = w.動き.段.map((s) => {
    if (!s.線維) return null
    const lines = fiberLines(s.線維, d, s.向き === '下から上', n)
    if (!s.区切り) return lines
    const c = m(s.区切り)
    return lines.map((p) => {
      let k = 0
      p.forEach((v, i) => { if (dist(v, c) < dist(p[k], c)) k = i })
      return s.部分 === '前' ? p.slice(0, k + 1) : p.slice(k)
    })
  })
  const lines = []
  for (let i = 0; i < n; i++) {
    const parts = real.map((r) => r?.[i])
    w.動き.段.forEach((s, k) => {
      if (parts[k]) return
      const to = s.行き先 ? m(s.行き先[i % s.行き先.length]) : parts[k + 1][0]
      parts[k] = smooth([parts[k - 1].at(-1), ...(s.途中 ?? []).map(m), to])
    })
    lines.push(parts.map((p) => {
      const at = [0]
      for (let j = 1; j < p.length; j++) at.push(at[j - 1] + dist(p[j], p[j - 1]))
      return { p, at, len: at.at(-1) }
    }))
  }
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length
  const start = [0]
  w.動き.段.forEach((_, k) => start.push(start[k] + Math.max(1.1, mean(lines.map((l) => l[k].len)) / FLOW.速さ)))
  // 各段の着く先。名前を出す位置
  const goal = w.動き.段.map((_, k) => [0, 1, 2].map((a) => mean(lines.map((l) => l[k].p.at(-1)[a]))))
  return { w, d, lines, start, goal, t0: null, step: -1 }
}

// 始まりから t 秒後の位置
function routePoint(line, start, t) {
  let k = 0
  while (k < line.length - 1 && t >= start[k + 1]) k++
  const { p, at, len } = line[k]
  const q = Math.min(1, Math.max(0, (t - start[k]) / (start[k + 1] - start[k]))) * len
  let i = 0
  while (i < at.length - 2 && at[i + 1] < q) i++
  const f = Math.min(1, (q - at[i]) / (at[i + 1] - at[i] || 1))
  return p[i].map((v, a) => v + (p[i + 1][a] - v) * f)
}

function drawFlow(now) {
  const c = $('flow'); const g = c.getContext('2d')
  if (c.width !== $('gl').width || c.height !== $('gl').height) { c.width = $('gl').width; c.height = $('gl').height }
  g.clearRect(0, 0, c.width, c.height)
  if (!route || mode !== 'view') { flowRun = false; return }
  requestAnimationFrame(drawFlow)
  const { w: work, lines, start, goal } = route
  route.t0 ??= now
  const total = start.at(-1)
  const t = ((now - route.t0) / 1000) % (total + FLOW.広がり + FLOW.休み)
  const mid = t - FLOW.広がり / 2
  let step = start.findIndex((v) => mid < v) - 1
  if (step < 0) step = mid < 0 ? 0 : goal.length - 1
  if (step !== route.step) { route.step = step; markStep() }

  const tile = nv.screenSlices.find((s) => s.axCorSag === SLICE_TYPE.RENDER)
  if (!tile) return
  const [L, T, w, h] = tile.leftTopWidthHeight
  const [m] = nv.calculateMvpMatrix(null, [L, T, w, h], nv.scene.renderAzimuth, nv.scene.renderElevation)
  const xy = ([x, y, z]) => [L + ((m[0] * x + m[4] * y + m[8] * z + m[12] + 1) / 2) * w, T + ((1 - (m[1] * x + m[5] * y + m[9] * z + m[13])) / 2) * h]
  const r = c.width / c.clientWidth
  const dot = 1.5 * r * Math.max(0.6, Math.min(1, Math.min(w, h) / r / 420)) // 3Dが小さいときは、粒も小さく
  const css = getComputedStyle(c)
  const ink = css.color
  g.save()
  g.beginPath(); g.rect(L, T, w, h); g.clip()
  g.lineCap = 'round'

  // データのない区間
  const dots = new Path2D()
  work.動き.段.forEach((s, k) => {
    if (s.線維) return
    for (const l of lines) l[k].p.forEach((v, i) => (i ? dots.lineTo(...xy(v)) : dots.moveTo(...xy(v))))
  })
  g.strokeStyle = css.getPropertyValue('--action'); g.globalAlpha = 0.45; g.lineWidth = r * 0.9
  g.setLineDash([r, 3.5 * r]); g.stroke(dots); g.setLineDash([])

  const tails = new Path2D(); const heads = new Path2D()
  lines.forEach((l, i) => {
    for (let k = 0; k < FLOW.粒; k++) {
      const q = t - ((k + ((i * 0.618) % 1)) / FLOW.粒) * FLOW.広がり
      if (q < 0 || q > total) continue
      for (let b = 4; b >= 0; b--) tails[b === 4 ? 'moveTo' : 'lineTo'](...xy(routePoint(l, start, Math.max(0, q - (FLOW.尾 * b) / 4))))
      const e = xy(routePoint(l, start, q))
      heads.moveTo(e[0] + dot, e[1]); heads.arc(...e, dot, 0, 7)
    }
  })
  g.strokeStyle = g.fillStyle = ink; g.lineWidth = dot
  g.globalAlpha = 0.5; g.stroke(tails)
  g.globalAlpha = 1; g.fill(heads)

  // いま向かっている先の名前
  const [x, y] = xy(goal[step])
  g.font = `700 ${14 * r}px ${css.fontFamily}`
  g.textBaseline = 'middle'
  const text = work.動き.段[step].着く先
  const width = g.measureText(text).width
  const tx = Math.min(L + w - width - 4 * r, Math.max(L + 4 * r, x + (x > L + w / 2 ? 14 * r : -14 * r - width)))
  g.lineWidth = 4 * r; g.lineJoin = 'round'; g.strokeStyle = css.getPropertyValue('--flow-edge')
  g.strokeText(text, tx, y); g.fillText(text, tx, y)
  g.restore()
}

// 動いている間だけ、毎回描く
function startFlow() {
  // 線維や左右を自分で選び直したら、経路は終わりにする
  if (route && (side !== route.d || !route.w.動き.段.every((s) => (s.線維 ?? []).every((id) => shown.has(id))))) { sideBefore = null; stopRoute() }
  if (flowRun || !route) return
  flowRun = true
  requestAnimationFrame(drawFlow)
}

function markStep() {
  for (const [i, li] of [...$('route').querySelectorAll('li')].entries()) li.toggleAttribute('aria-current', i === route.step)
}

function pickSide(d) {
  side = d
  for (const b of $('side').children) b.setAttribute('aria-pressed', b.dataset.s === d)
}

async function startRoute(id, d = '左') {
  const w = funcs.働き.find((v) => v.id === id)
  const ids = w.動き.段.flatMap((s) => s.線維 ?? [])
  const first = $('route').hidden
  const ask = ++routeAsk
  route = null
  $('fdlg').close()
  if (mode !== 'view') setMode('view')
  sideBefore ??= side
  pickSide(d)
  shown.clear()
  for (const v of ids) shown.add(v)
  await apply()
  if (ask !== routeAsk) return
  if (side !== d || !ids.every((v) => shown.has(v))) sideBefore = null // 読み込みの間に、自分で選び直した
  if (!sideBefore || !ids.every((v) => meshes[key({ id: v }, d)])) return stopRoute()
  route = buildRoute(w, d)
  $('route').innerHTML = `<h2>${w.名前}<button data-stop>止める</button></h2>
    <div class="row">${SIDES.map((v) => `<button data-from="${v}" aria-pressed="${v === d}">${v}の大脳から</button>`).join('')}</div>
    <ol>${w.動き.段.map((s) => `<li>${s.名前}</li>`).join('')}</ol><p class="hint">点線は模式図</p>`
  $('route').hidden = false
  $('vpanes').querySelector('[data-vpane=fn]').click()
  if (first) {
    $('layout').querySelector('[data-v=render]').click()
    $('route').scrollIntoView({ block: 'nearest' })
  }
  const [az, el] = w.動き.見る向き
  nv.setRenderAzimuthElevation(d === '左' ? az : 360 - az, el)
  startFlow()
}

function stopRoute() {
  route = null
  $('route').hidden = true
  if (!sideBefore) return
  pickSide(sideBefore)
  sideBefore = null
  apply()
}

function bindRoute() {
  $('route').addEventListener('click', (e) => {
    const { stop, from } = e.target.dataset
    if (stop !== undefined) stopRoute()
    if (from && from !== route.d) startRoute(route.w.id, from)
  })
}

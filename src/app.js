'use strict'
const { Niivue, SLICE_TYPE, MULTIPLANAR_TYPE, SHOW_RENDER } = niivue
const $ = (id) => document.getElementById(id)
const status = $('status')
const meshes = {} // 構造ID → NiiVueのメッシュ
const labelVols = {} // 出典ID → 断面で塗りつぶすラベル画像
const isPhone = matchMedia('(pointer: coarse)').matches
let conf
let dragging = null // 操作中のスライダー
let pos = [-24, -14, 8] // 表示中の位置 mm(x正=本人の右, y正=前, z正=上)

const nv = new Niivue({
  isRadiologicalConvention: true,
  isOrientationTextVisible: false, // 左右は日本語で自前表示する
  isColorbar: false,
  dragAndDropEnabled: false,
  isResizeCanvas: true,
  backColor: [0, 0, 0, 1],
  crosshairColor: [1, 0.85, 0.3, 0.8],
  crosshairWidth: 1,
  clipPlaneColor: [0, 0, 0, 0],
  meshThicknessOn2D: 1.5,
  multiplanarShowRender: SHOW_RENDER.ALWAYS,
  multiplanarLayout: MULTIPLANAR_TYPE.GRID,
  sagittalNoseLeft: true,
  forceDevicePixelRatio: isPhone ? Math.min(devicePixelRatio, 1.5) : 0, // スマホは解像度を抑えて軽くする
  logLevel: 'error'
})

function showPos() {
  const [x, y, z] = pos.map(Math.round)
  // 操作中のつまみには値を書き戻さない(ドラッグの邪魔になるため)
  for (const [k, v] of [['x', x], ['y', y], ['z', z]]) if (dragging !== $(k)) $(k).value = v
  $('xOut').value = x === 0 ? '正中' : `${x < 0 ? '左' : '右'} ${Math.abs(x)}mm`
  $('yOut').value = `${y}mm`
  $('zOut').value = `${z}mm`
}

function moveTo(p) {
  pos = p
  nv.scene.crosshairPos = nv.mm2frac(p)
  showPos()
  updateCut()
  nv.drawScene()
}

// 3Dの中の平均脳画像。オフのときは全体を隠し、オンのときは軸位断の高さより上を切り取る
function updateCut() {
  nv.setClipPlane($('cut').checked ? [nv.mm2frac(pos)[2] - 0.5, 0, 90] : [-2, 0, 90])
}

// 3Dで画面の右側にくる方向(方位角から計算)
function renderSides(az) {
  const a = (az * Math.PI) / 180
  const x = Math.cos(a); const y = -Math.sin(a) // 画面右向きの単位ベクトル(x=本人の右, y=前)
  const right = Math.abs(x) >= Math.abs(y) ? (x > 0 ? '右' : '左') : (y > 0 ? '前' : '後')
  const opp = { 右: '左', 左: '右', 前: '後', 後: '前' }
  return [opp[right], right]
}

const NAMES = { [SLICE_TYPE.AXIAL]: '軸位断', [SLICE_TYPE.CORONAL]: '冠状断', [SLICE_TYPE.SAGITTAL]: '矢状断', [SLICE_TYPE.RENDER]: '3D' }

// 画面の各区画に、日本語の断面名と左右・前後を重ねる
function drawLabels() {
  const box = $('labels')
  const r = $('gl').width / $('gl').clientWidth
  const rad = nv.opts.isRadiologicalConvention
  let h = ''
  const put = (t, x, y, c = '') => { h += `<span class="${c}" style="left:${x}px;top:${y}px">${t}</span>` }
  for (const s of nv.screenSlices) {
    const [l, t, w, ht] = s.leftTopWidthHeight.map((v) => v / r)
    if (!(w > 0)) continue
    put(NAMES[s.axCorSag] ?? '', l + 6, t + 4, 'name')
    const sag = s.axCorSag === SLICE_TYPE.SAGITTAL
    const lr = s.axCorSag === SLICE_TYPE.RENDER ? renderSides(nv.scene.renderAzimuth) : sag ? ['前', '後'] : rad ? ['右', '左'] : ['左', '右']
    put(lr[0], l + 6, t + ht / 2 - 12)
    put(lr[1], l + w - 22, t + ht / 2 - 12)
  }
  if (box.dataset.h !== h) { box.innerHTML = h; box.dataset.h = h }
}

// 表示中の部位だけ、断面で塗りつぶす
function paintSlices() {
  for (const [src, vol] of Object.entries(labelVols)) {
    const cm = { R: [0], G: [0], B: [0], A: [0], I: [0] }
    const add = (i, c, a) => { cm.I.push(i); cm.R.push(c[0]); cm.G.push(c[1]); cm.B.push(c[2]); cm.A.push(a) }
    for (const s of conf.構造) {
      if (s.断面ラベル?.画像 === src && meshes[s.id].visible) add(s.断面ラベル.番号, s.色, 255)
    }
    add(255, [0, 0, 0], 0)
    vol.setColormapLabel(cm)
  }
  nv.updateGLVolume()
}

function setVisible(ids, on) {
  for (const id of ids) {
    meshes[id].visible = on
    document.querySelector(`#list input[data-id="${id}"]`).checked = on
  }
}

function centerOf(m) {
  const p = m.pts; const s = [0, 0, 0]
  for (let i = 0; i < p.length; i++) s[i % 3] += p[i]
  return s.map((v) => (v * 3) / p.length)
}

function buildList() {
  for (const s of conf.構造) {
    if (s.透明度操作) continue
    const li = document.createElement('li')
    li.innerHTML = `<label><input type="checkbox" data-id="${s.id}"><span class="chip" style="background:rgb(${s.色})"></span>${s.側}${s.名前}${s.種類 === '模式図' ? '【模式図】' : ''}</label>
      <button data-solo="${s.id}">これだけ</button><button data-go="${s.id}">位置へ</button>`
    li.querySelector('input').checked = !s.初期非表示
    $('list').append(li)
  }
  $('list').addEventListener('change', (e) => { setVisible([e.target.dataset.id], e.target.checked); paintSlices() })
  $('list').addEventListener('click', (e) => {
    const { solo, go } = e.target.dataset
    if (solo) {
      setVisible(conf.構造.filter((s) => !s.透明度操作).map((s) => s.id), false)
      setVisible([solo], true)
      paintSlices()
    }
    if (go) moveTo(centerOf(meshes[go]))
  })
}

function buildSources() {
  $('sources').innerHTML = Object.entries(conf.出典).map(([k, s]) => {
    const used = [...new Set(conf.構造.filter((c) => c.出典 === k).map((c) => c.名前))].join('、')
    return `<p><b>${s.名称}</b><br>使用箇所:${k === 'MNI' ? '断面の画像、' : ''}${used}<br>${s.文献}<br>条件:${s.条件}${s.注意 ? `<br>注意:${s.注意}` : ''}<br>
      <a href="${s.URL}" target="_blank" rel="noopener">配布元(英語)</a>${s.条件ファイル ? ` / <a href="${s.条件ファイル}" target="_blank">条件の原文(英語)</a>` : ''}</p>`
  }).join('') + '<p>表示部品:NiiVue 0.69.0(BSD 2-Clause) <a href="vendor/niivue-LICENSE.txt" target="_blank">条件の原文(英語)</a></p>'
}

function bindControls() {
  $('layout').addEventListener('click', (e) => {
    const v = e.target.dataset.v
    if (!v) return
    for (const b of $('layout').children) b.setAttribute('aria-pressed', b === e.target)
    nv.opts.multiplanarShowRender = v === 'slices' ? SHOW_RENDER.NEVER : SHOW_RENDER.ALWAYS
    nv.setSliceType(v === 'render' ? SLICE_TYPE.RENDER : SLICE_TYPE.MULTIPLANAR)
  })
  $('views').addEventListener('click', (e) => {
    if (e.target.dataset.a) nv.setRenderAzimuthElevation(+e.target.dataset.a, +e.target.dataset.e)
  })
  $('op').addEventListener('input', () => {
    $('opOut').value = $('op').value + '%'
    const m = meshes.brain
    // 値だけを変えて描き直す(setMeshProperty は毎回全データを作り直すので使わない)
    m.visible = +$('op').value > 0
    m.opacity = $('op').value / 100
    nv.drawScene()
  })
  $('cut').addEventListener('change', () => { updateCut(); nv.drawScene() })
  $('radio').addEventListener('change', (e) => nv.setRadiologicalConvention(e.target.checked))
  ;['x', 'y', 'z'].forEach((k, i) => $(k).addEventListener('input', () => {
    const p = [...pos]; p[i] = +$(k).value; moveTo(p)
  }))
  for (const el of document.querySelectorAll('input[type=range]')) {
    el.addEventListener('pointerdown', () => { dragging = el })
    for (const ev of ['pointerup', 'pointercancel', 'blur']) el.addEventListener(ev, () => { dragging = null })
  }
  // −/+ ボタン(1mmずつ。濃さは5%ずつ)
  document.querySelector('aside').addEventListener('click', (e) => {
    const { step, by } = e.target.dataset
    if (!step) return
    $(step).value = +$(step).value + +by
    $(step).dispatchEvent(new Event('input'))
  })
}

async function main() {
  conf = await (await fetch('config/structures.json')).json()
  buildList(); buildSources()
  // 描画の要求が何度来ても、1画面更新につき1回だけ描く
  const draw = nv.drawScene.bind(nv)
  let waiting = false
  nv.drawScene = () => {
    if (waiting) return
    waiting = true
    requestAnimationFrame(() => { waiting = false; draw(); drawLabels() })
  }
  // 断面では線維だけを描く(部位はラベル画像で塗りつぶすため、殻の切り口は描かない)
  const drawMesh = nv.drawMesh3D.bind(nv)
  nv.drawMesh3D = (depth, alpha, m, mm, nm, is2D) => {
    const all = nv.meshes
    if (is2D) nv.meshes = all.filter((x) => x.offsetPt0)
    try { drawMesh(depth, alpha, m, mm, nm, is2D) } finally { nv.meshes = all }
  }
  // 「断面を重ねる」がオフの間は、3D側の画像の計算を省く(重い処理のため)
  const drawVol = nv.drawImage3D.bind(nv)
  nv.drawImage3D = (...a) => { if ($('cut').checked) drawVol(...a) }
  nv.onLocationChange = (d) => { pos = [...d.mm].slice(0, 3); showPos(); if ($('cut').checked) updateCut() }
  await nv.attachTo('gl')
  const srcs = Object.entries(conf.ラベル画像)
  await nv.loadVolumes([{ url: 'data/t1.nii.gz', colormap: 'gray', cal_min: 0, cal_max: 290 }, ...srcs.map(([, url]) => ({ url, opacity: 0.55 }))])
  srcs.forEach(([k], i) => { labelVols[k] = nv.volumes[i + 1] })
  // 脳表面は半透明なので最後に描く
  const order = [...conf.構造].sort((a, b) => !!a.透明度操作 - !!b.透明度操作)
  await nv.loadMeshes(order.map((s) => ({ url: (isPhone && s.軽量ファイル) || s.ファイル, rgba255: [...s.色, 255], opacity: s.透明度操作 ? 0.15 : 1, visible: !s.初期非表示 })))
  order.forEach((s, i) => {
    const m = (meshes[s.id] = nv.meshes[i])
    if (!s.線維) return
    m.rgba255 = new Uint8Array([...s.色, 255])
    m.fiberColor = 'Fixed'
    m.fiberRadius = 0.35
    m.updateMesh(nv.gl)
  })
  nv.setSliceType(SLICE_TYPE.MULTIPLANAR)
  nv.setRenderAzimuthElevation(150, 15)
  bindControls()
  paintSlices()
  moveTo(pos)
  status.textContent = ''
  window.appReady = true
}
window.nv = nv
main().catch((e) => { console.error(e); status.textContent = '読み込みに失敗しました:' + e.message })

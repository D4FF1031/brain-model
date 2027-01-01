'use strict'
const { Niivue, NVMesh, SLICE_TYPE, MULTIPLANAR_TYPE, SHOW_RENDER } = niivue
const $ = (id) => document.getElementById(id)
const status = $('status')
const SIDES = ['左', '右']
const meshes = {} // 「構造ID_L / _R」→ 読み込みずみの立体
const loading = {} // 読み込み中の立体
const shown = new Set() // チェックが入っている構造ID
let side = '両側' // 両側 / 左 / 右
let mode = 'view' // view=観察 / lesion=病巣を塗る
let centers = {}
const VESSEL = ['ART', 'EST'] // 養う血管の領域。ほかの部位と区別するため、薄く塗る
const labelVols = {} // 出典ID → 断面で塗りつぶすラベル画像
const isPhone = matchMedia('(pointer: coarse)').matches
let conf
let funcs // 働き・つながりの一覧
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
  smoothDrawing: 0, // 塗った範囲を1mm単位のまま見せる
  logLevel: 'error'
})

function showPos() {
  const [x, y, z] = pos.map(Math.round)
  // 操作中のつまみには値を書き戻さない(ドラッグの邪魔になるため)
  for (const [k, v] of [['x', x], ['y', y], ['z', z]]) if (dragging !== $(k)) $(k).value = v
  $('xOut').value = x === 0 ? '正中' : `${x < 0 ? '左' : '右'} ${Math.abs(x)}mm`
  $('yOut').value = `${y}mm`
  $('zOut').value = `${z}mm`
  if (Object.keys(labelVols).length) $('here').innerHTML = namesAt()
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

// 3Dで画面の左・右・上・下にくる方向(方位角と仰角から計算)
function renderSides(az, el) {
  const a = (az * Math.PI) / 180; const e = (el * Math.PI) / 180
  const names = [['右', '左'], ['前', '後'], ['上', '下']] // x正=本人の右、y正=前、z正=上
  const right = [Math.cos(a), -Math.sin(a), 0] // 画面の右向き
  const up = [Math.sin(e) * Math.sin(a), Math.sin(e) * Math.cos(a), Math.cos(e)] // 画面の上向き
  const h = Math.abs(right[0]) >= Math.abs(right[1]) ? 0 : 1 // 左右に出す軸
  const v = Math.abs(up[2]) >= Math.abs(up[1 - h]) ? 2 : 1 - h // 上下には、左右と違う軸を出す
  const pair = (k, d) => (d[k] > 0 ? names[k] : [...names[k]].reverse())
  const [r, l] = pair(h, right); const [t, b] = pair(v, up)
  return [l, r, t, b]
}

const NAMES = { [SLICE_TYPE.AXIAL]: '軸位断', [SLICE_TYPE.CORONAL]: '冠状断', [SLICE_TYPE.SAGITTAL]: '矢状断', [SLICE_TYPE.RENDER]: '3D' }

// 画面の各区画に、日本語の断面名と左右・前後を重ねる
function drawLabels() {
  const box = $('labels')
  const r = $('gl').width / $('gl').clientWidth
  let h = ''
  const put = (t, x, y, c = '') => { h += `<span class="${c}" style="left:${x}px;top:${y}px">${t}</span>` }
  for (const s of nv.screenSlices) {
    const [l, t, w, ht] = s.leftTopWidthHeight.map((v) => v / r)
    if (!(w > 0)) continue
    const sag = s.axCorSag === SLICE_TYPE.SAGITTAL
    const bar = $('view').querySelector('.nav')?.offsetWidth // スマホで塗るとき、右はしに断面のバーがある
    const lr = s.axCorSag === SLICE_TYPE.RENDER ? renderSides(nv.scene.renderAzimuth, nv.scene.renderElevation) : sag ? ['前', '後'] : ['右', '左']
    if (bar) { put(lr[0], 8, 8); put(lr[1], box.clientWidth - bar - 24, 8); continue }
    put(NAMES[s.axCorSag] ?? '', l + 6, t + 4, 'name')
    put(lr[0], l + 6, t + ht / 2 - 12)
    put(lr[1], l + w - 22, t + ht / 2 - 12)
    if (lr[2]) {
      put(lr[2], l + w / 2 - 8, t + 4)
      put(lr[3], l + w / 2 - 8, t + ht - 26)
    }
  }
  if (box.dataset.h !== h) { box.innerHTML = h; box.dataset.h = h }
}

const key = (s, d) => `${s.id}_${d === '左' ? 'L' : 'R'}`
const sideOn = (d) => side === '両側' || side === d
const regions = () => conf.構造.filter((s) => !s.透明度操作)
const parts = () => regions().filter((s) => !s.血管) // 養う血管の領域を除いた、部位と線維

// 表示中の部位だけ、断面で塗りつぶす
function paintSlices() {
  const hide = mode === 'lesion' && !$('ovl').checked
  for (const [src, vol] of Object.entries(labelVols)) {
    // NiiVue は色表の先頭2つを隣の色にずらすため、先頭に空き(-4〜0)を置く。ないと番号1と背景の色が狂う
    const cm = { R: [0, 0], G: [0, 0], B: [0, 0], A: [0, 0], I: [-4, 0] }
    const add = (i, c, a) => { cm.I.push(i); cm.R.push(c[0]); cm.G.push(c[1]); cm.B.push(c[2]); cm.A.push(a) }
    const items = hide ? [] : regions().filter((s) => s.番号 && s.出典 === src && shown.has(s.id))
      .flatMap((s) => SIDES.filter(sideOn).map((d) => [s.番号[d], s.色]))
    for (const [n, c] of items) add(n, c, 255)
    // 最大の番号より大きい番号は、色表の最後の色で塗られてしまうため、最後にも透明な空きを置く
    if (items.length) add(Math.max(...items.map(([n]) => n)) + 1, [0, 0, 0], 0)
    vol.setColormapLabel(cm)
  }
  nv.updateGLVolume()
}

// 立体は、初めて表示するときに読み込む
function load(s, d) {
  const k = key(s, d)
  return (loading[k] ??= (async () => {
    const m = await NVMesh.loadFromUrl({ url: s.ファイル?.[d] ?? `data/m/${k}.mz3`, gl: nv.gl, rgba255: [...s.色, 255], opacity: s.血管 ? 0.35 : 1, visible: false })
    if (s.線維) {
      m.rgba255 = new Uint8Array([...s.色, 255])
      m.fiberColor = 'Fixed'
      m.fiberRadius = 0.35
      m.updateMesh(nv.gl)
    }
    meshes[k] = m
    // 半透明のものは後に描く:部位 → 血管の領域 → 脳表面
    nv.meshes.splice(s.血管 ? nv.meshes.length - 1 : 0, 0, m)
  })().catch((e) => { delete loading[k]; throw e }))
}

// 視床や脳幹の全体と、その中の区分は重なって見分けにくいため、片方を表示したらもう片方は消す
function show(id) {
  const p = conf.構造.find((s) => s.id === id).親
  shown.delete(p)
  for (const s of conf.構造) if (s.親 === id) shown.delete(s.id)
  shown.add(id)
}

// チェックと左右の選択を、画面(一覧・断面・3D)に反映する
async function apply() {
  for (const s of regions()) document.querySelector(`#list input[data-id="${s.id}"]`).checked = shown.has(s.id)
  for (const g of document.querySelectorAll('#list details')) {
    const n = g.querySelectorAll('input:checked').length
    g.querySelector('output').value = n ? `${n}件` : ''
  }
  paintSlices()
  const need = regions().filter((s) => shown.has(s.id)).flatMap((s) => SIDES.filter(sideOn).map((d) => [s, d]))
  if (need.some(([s, d]) => !meshes[key(s, d)])) status.textContent = '部位を読み込んでいます…'
  const res = await Promise.allSettled(need.map(([s, d]) => load(s, d)))
  // 読み込みの間に選択が変わっていることがあるので、いまの選択で決め直す
  for (const s of regions()) for (const d of SIDES) if (meshes[key(s, d)]) meshes[key(s, d)].visible = shown.has(s.id) && sideOn(d)
  status.textContent = res.some((x) => x.status === 'rejected') ? '一部の部位を読み込めませんでした。通信を確認して、もう一度チェックを入れてください。' : ''
  startFlow()
  nv.drawScene()
}

// 十字の位置にある部位の名前
function namesAt() {
  const out = []; const art = []
  for (const [src, vol] of Object.entries(labelVols)) {
    const [i, j, k] = vol.mm2vox(pos)
    const n = vol.getValue(i, j, k)
    for (const s of regions()) for (const d of SIDES) if (n && s.出典 === src && s.番号?.[d] === n) (s.血管 ? art : out).push([d, s.名前])
  }
  const say = (a) => a.map(([d, n], i) => (i && d === a[i - 1][0] ? n : `${d} ${n}`)).join('、') // 同じ側が続くときは、左右を繰り返さない
  return `<span>${say(out) || '—'}</span>` + (art.length ? ` <span>血管:${say(art)}</span>` : '')
}

async function centerOf(s) {
  const d = side === '右' ? '右' : '左'
  if (centers[key(s, d)]) return centers[key(s, d)]
  await load(s, d)
  const p = meshes[key(s, d)].pts; const c = [0, 0, 0]
  for (let i = 0; i < p.length; i++) c[i % 3] += p[i]
  return c.map((v) => (v * 3) / p.length)
}

function buildList() {
  $('list').innerHTML = conf.分類の順.map((g) => `<details><summary>${g} <output></output></summary>
    <div class="row"><button data-all="${g}">全部表示</button><button data-none="${g}">全部消す</button></div><ul>` +
    regions().filter((s) => s.分類 === g).map((s) => `<li><label><input type="checkbox" data-id="${s.id}"><span class="chip" style="background:rgb(${s.色})"></span>${s.名前}${s.種類 === '模式図' ? '【模式図】' : ''}${s.用語 === '未確認' ? '<small class="un">用語未確認</small>' : ''}${s.補足 ? `<small>${s.補足}</small>` : ''}</label>${funcLinks(s.id)}
      <button data-solo="${s.id}">これだけ</button><button data-go="${s.id}">位置へ</button></li>`).join('') + '</ul></details>').join('')
  for (const s of regions()) if (!s.初期非表示) shown.add(s.id)
  $('list').addEventListener('change', (e) => { const { id } = e.target.dataset; if (e.target.checked) show(id); else shown.delete(id); apply() })
  $('list').addEventListener('click', async (e) => {
    const { solo, go, all, none, func } = e.target.dataset
    if (func) return openFunction(func)
    if (go) return moveTo(await centerOf(conf.構造.find((s) => s.id === go)))
    if (!solo && !all && !none) return
    if (solo) { shown.clear(); shown.add(solo) }
    for (const s of regions()) if (s.分類 === (all ?? none)) { if (all) show(s.id); else shown.delete(s.id) }
    apply()
  })
  $('hideAll').addEventListener('click', () => { shown.clear(); apply() })
  $('side').addEventListener('click', (e) => {
    if (!e.target.dataset.s) return
    side = e.target.dataset.s
    for (const b of $('side').children) b.setAttribute('aria-pressed', b === e.target)
    apply()
  })
}

// 部位の行に付ける、関わる働きへの案内
const funcLinks = (id) => {
  const f = funcs.働き.filter((w) => w.部位.includes(id))
  return f.length ? `<p class="fl">働き:${f.map((w) => `<button data-func="${w.id}">${w.名前}</button>`).join('')}</p>` : ''
}

// 確かさの印と出典を付けた1項目(働き、左右が逆の人、画像検査で共通)
const refs = (keys) => keys.map((k) => {
  const r = funcs.文献[k]
  return `<a href="${r.URL}" target="_blank" rel="noopener">${r.表示}</a>(${r.種類}${r.確認 === '要旨' ? '。<b>要旨だけ確認</b>' : ''})`
}).join('、')
const item = (c, mark = c.確かさ) => `<li><b class="lv" title="${funcs.確かさ[mark] ?? ''}">${mark}</b><div><details><summary${c.限界 ? ' class="lim"' : ''}>${c.文}</summary>${c.限界 ? `<p>注意:${c.限界}</p>` : ''}<p>出典:${refs(c.文献)}${c.箇所 ? ` ${c.箇所}` : ''}</p></details></div></li>`
const items = (a, mark) => `<ul class="its">${a.map((c) => item(c, mark)).join('')}</ul>`
const marks = () => `<p class="hint">${Object.entries(funcs.確かさ).map(([k, v]) => `${k} ${v}`).join(' / ')}</p>`

// 説明の窓を、画像の前に開く
function openPop(title, body) {
  const d = $('fdlg')
  d.innerHTML = `<header><h2 id="fttl">${title}</h2><button data-close>閉じる</button></header><div class="body">${body}</div>`
  if (!d.open) d.showModal()
  d.scrollTop = 0
}

function openFunction(id) {
  const w = funcs.働き.find((v) => v.id === id)
  for (const b of document.querySelectorAll('.ds-row')) b.toggleAttribute('aria-current', false)
  for (const b of document.querySelectorAll(`.ds-row[data-func="${id}"]`)) b.setAttribute('aria-current', 'true') // 最後に開いた働きを、選択中の行にする
  openPop(w.名前, `<p class="lead">${w.ひとこと}</p>
    <h3>流れ</h3><ol class="flow">${w.流れ.split(' → ').map((v) => `<li>${v}</li>`).join('')}</ol>
    <div class="row">${w.動き ? `<button data-route="${id}">流れを3Dで見る</button>` : ''}<button data-show="${id}">関わる部位だけを画像に表示</button></div>
    <h3>わかっていること</h3>${items(w.内容)}
    <details class="fold"><summary>まだわかっていないこと</summary>${items(w.未解明, '?')}</details>
    <details class="fold"><summary>印の意味・表示される部位</summary>${marks()}<p>${w.区画の注意}</p></details>`)
}

// CT・MRI・MRAの早見表
function openImaging() {
  const g = funcs.画像検査
  openPop(g.名前, `<p class="lead">${g.ひとこと}</p>
    <h3>これだけ覚える</h3><ul class="key">${g.覚え方.map((v) => `<li>${v}</li>`).join('')}</ul>
    ${g.表.map((x) => `<h3>${x.題}</h3><div class="tw"><table><thead><tr>${x.列.map((v) => `<th scope="col">${v}</th>`).join('')}</tr></thead><tbody>${x.行.map((r) => `<tr>${r.map((v, i) => (i ? `<td>${v}</td>` : `<th scope="row">${v}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>
    <details><summary>出典</summary><p>${refs(x.文献)}</p></details>`).join('')}
    <h3>まちがえやすいところ</h3>${items(g.内容)}
    <details class="fold"><summary>印の意味・注意</summary>${marks()}<p>${g.注意}</p></details>`)
}

async function showFunction(id) {
  $('fdlg').close()
  if (mode !== 'view') setMode('view')
  shown.clear()
  for (const v of funcs.働き.find((w) => w.id === id).部位) show(v)
  await apply()
}

function buildFunctions() {
  $('funcs').innerHTML = funcs.働き.map((w) => `<li><button class="ds-row" data-func="${w.id}">${w.名前}</button></li>`).join('')
  const [y, m, d] = funcs.最終確認日.split('-').map(Number)
  $('funcDate').textContent = `最終確認日:${y}年${m}月${d}日`
  $('look').textContent = `見た目の版:${getComputedStyle(document.documentElement).getPropertyValue('--look').trim()}`
  $('funcs').addEventListener('click', (e) => { if (e.target.dataset.func) openFunction(e.target.dataset.func) })
  $('swap').innerHTML = `<p>${funcs.左右が逆の人.ひとこと}</p>${items(funcs.左右が逆の人.内容)}<h3>まだわかっていないこと</h3>${items(funcs.左右が逆の人.未解明, '?')}${marks()}`
  for (const b of document.querySelectorAll('.imaging')) b.addEventListener('click', openImaging)
  bindRoute()
  $('fdlg').addEventListener('click', (e) => {
    if (e.target.dataset.route) return startRoute(e.target.dataset.route)
    if (e.target.dataset.show) return showFunction(e.target.dataset.show)
    if (e.target === $('fdlg') || e.target.dataset.close !== undefined) $('fdlg').close() // 窓の外を押しても閉じる
  })
}

// 部位と働きを、名前・別名・分類・補足から探す。空白で区切ると、すべてを含むものだけにする
function bindFind() {
  const norm = (t) => t.normalize('NFKC').toLowerCase()
  const rows = [
    ...regions().map((s) => [document.querySelector(`#list input[data-id="${s.id}"]`).closest('li'), [s.名前, ...(s.別名 ?? []), s.分類, s.補足 ?? '']]),
    ...funcs.働き.map((w) => [document.querySelector(`#funcs [data-func="${w.id}"]`), [w.名前, w.ひとこと, w.流れ, ...(w.探す語 ?? [])]]),
    [$('imaging'), [funcs.画像検査.名前, ...funcs.画像検査.探す語]]
  ].map(([el, t]) => [el, norm(t.join('|')).replace(/ /g, '')])
  const groups = [...document.querySelectorAll('#list > details')]
  let opened = null // 探す前に開いていた分類
  const run = () => {
    const words = norm($('find').value).split(/\s+/).filter(Boolean)
    $('list').toggleAttribute('data-finding', words.length > 0)
    let n = 0
    for (const [el, t] of rows) { el.hidden = !words.every((w) => t.includes(w)); if (!el.hidden) n++ }
    if (words.length) opened ??= groups.filter((g) => g.open)
    for (const g of groups) {
      g.hidden = !g.querySelector('li:not([hidden])')
      if (opened) g.open = words.length ? !g.hidden : opened.includes(g)
    }
    if (!words.length) opened = null
    document.body.toggleAttribute('data-find', words.length > 0) // 探している間は、構造と働きの両方から出す
    $('listHead').hidden = groups.every((g) => g.hidden)
    $('funcHead').hidden = !$('funcs').querySelector('[data-func]:not([hidden])')
    $('imgHead').hidden = $('imaging').hidden
    $('findOut').textContent = !words.length ? '' : n ? `${n}件` : '見つかりません'
  }
  // 漢字に変換している途中では探さない
  $('find').addEventListener('input', (e) => { if (!e.isComposing) run() })
  $('find').addEventListener('compositionend', run)
  // スマホは調整欄が狭いので、入力欄を上に寄せて結果が見えるようにする
  $('find').addEventListener('focus', () => { if (isNarrow.matches) $('findBox').scrollIntoView() })
}

function buildSources() {
  $('sources').innerHTML = Object.entries(conf.出典).map(([k, s]) => {
    const used = [...new Set(conf.構造.filter((c) => c.出典 === k).map((c) => c.名前))].join('、')
    return `<p><b>${s.名称}</b><br>使用箇所:${k === 'MNI' ? '断面の画像、脳表面' : k === 'CerebrA' ? '下に挙げたもの以外の部位すべて' : used}<br>${s.文献}<br>条件:${s.条件}${s.注意 ? `<br>注意:${s.注意}` : ''}<br>
      <a href="${s.URL}" target="_blank" rel="noopener">配布元(英語)</a>${s.条件ファイル ? ` / <a href="${s.条件ファイル}" target="_blank">条件の原文(英語)</a>` : ''}</p>`
  }).join('') + '<p>表示部品:NiiVue 0.69.0(BSD 2-Clause) <a href="vendor/niivue-LICENSE.txt" target="_blank">条件の原文(英語)</a></p>'
}

// 3Dを指で回す・2本指で拡大する。NiiVue の処理は、指を置いた位置の記録が遅れると、前に触った場所との差まで回してしまうため使わない
function bindTouch3D() {
  const view = $('view')
  let own = false // 3Dの区画から始まった操作か
  let last = null
  const read = (e) => {
    const [a, b] = e.touches
    return b ? { n: 2, x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) } : { n: 1, x: a.clientX, y: a.clientY }
  }
  const tile = (p) => {
    const r = $('gl').getBoundingClientRect(); const k = $('gl').width / r.width
    return nv.screenSlices[nv.inRenderTile((p.x - r.left) * k, (p.y - r.top) * k)]
  }
  let perPx = 1 // 1画素あたりの角度。区画の幅いっぱいに動かすと180度
  const on = (type, f) => view.addEventListener(type, (e) => {
    if (type === 'touchstart' && !own && e.touches.length === 1 && e.target === $('gl')) {
      const s = tile(read(e))
      if (s) { own = true; perPx = 180 / (s.leftTopWidthHeight[2] / ($('gl').width / $('gl').clientWidth)) }
    }
    if (!own) return
    e.preventDefault(); e.stopPropagation()
    f(e)
  }, { capture: true, passive: false })
  const reset = (e) => { last = e.touches.length ? read(e) : null; if (!last) own = false }
  on('touchstart', reset); on('touchend', reset); on('touchcancel', reset)
  on('touchmove', (e) => {
    const p = read(e)
    if (last?.n === p.n) {
      if (p.n === 1) nv.setRenderAzimuthElevation((nv.scene.renderAzimuth + (p.x - last.x) * perPx + 360) % 360, nv.scene.renderElevation + (p.y - last.y) * perPx)
      else if (last.d > 0) { nv.scene.volScaleMultiplier = Math.max(0.5, Math.min(3, (nv.scene.volScaleMultiplier * p.d) / last.d)); nv.drawScene() }
    }
    last = p
  })
  // 断面から始めた指が3Dの区画に入っても、3Dは回さない
  let touching = false
  for (const t of ['touchstart', 'touchend', 'touchcancel']) view.addEventListener(t, (e) => { touching = e.touches.length > 0 }, { capture: true, passive: true })
  const move = nv.mouseMove.bind(nv)
  nv.mouseMove = (x, y) => { if (!touching) move(x, y) }
  // 真上・真下で止め、逆さまにならないようにする
  const turn = nv.setRenderAzimuthElevation.bind(nv)
  nv.setRenderAzimuthElevation = (a, e) => turn(a, Math.max(-90, Math.min(90, e)))
}

function bindControls() {
  $('layout').addEventListener('click', (e) => {
    const v = e.target.dataset.v
    if (!v) return
    for (const b of $('layout').children) b.setAttribute('aria-pressed', b === e.target)
    nv.opts.multiplanarShowRender = v === 'slices' ? SHOW_RENDER.NEVER : SHOW_RENDER.ALWAYS
    nv.setSliceType(v === 'render' ? SLICE_TYPE.RENDER : SLICE_TYPE.MULTIPLANAR)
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
  ;[conf, centers, funcs] = await Promise.all(['config/structures.json', 'data/centers.json', 'config/functions.json'].map(async (u) => (await fetch(u)).json()))
  buildList(); buildFunctions(); buildSources(); bindFind()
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
    if (is2D) nv.meshes = mode === 'lesion' && !$('ovl').checked ? [] : all.filter((x) => x.offsetPt0)
    try { drawMesh(depth, alpha, m, mm, nm, is2D) } finally { nv.meshes = all }
  }
  // 「断面を重ねる」がオフの間は、3D側の画像の計算を省く(重い処理のため)
  const drawVol = nv.drawImage3D.bind(nv)
  nv.drawImage3D = (...a) => { if ($('cut').checked) drawVol(...a) }
  nv.onLocationChange = (d) => { pos = [...d.mm].slice(0, 3); showPos(); if ($('cut').checked) updateCut() }
  await nv.attachTo('gl')
  const srcs = Object.entries(conf.ラベル画像)
  await nv.loadVolumes([{ url: 'data/t1.nii.gz', colormap: 'gray', cal_min: 0, cal_max: 290 }, ...srcs.map(([k, url]) => ({ url, opacity: k === 'EST' ? 0.32 : VESSEL.includes(k) ? 0.22 : 0.55 }))])
  srcs.forEach(([k], i) => { labelVols[k] = nv.volumes[i + 1] })
  const b = conf.構造.find((s) => s.透明度操作)
  await nv.loadMeshes([{ url: (isPhone && b.軽量ファイル) || b.ファイル, rgba255: [...b.色, 255], opacity: 0.15 }])
  meshes.brain = nv.meshes[0]
  nv.setSliceType(SLICE_TYPE.MULTIPLANAR)
  nv.setRenderAzimuthElevation(150, 15)
  bindControls(); bindTouch3D()
  moveTo(pos)
  await apply()
  await initLesion()
  window.appReady = true
}
window.nv = nv
main().catch((e) => { console.error(e); status.textContent = '読み込みに失敗しました:' + e.message })

'use strict'
// 症状の表(1出典=1ファイルのCSV)の読み込み・保存・照合。書き方は docs/症状の表の作り方.md
const COLS = ['行ID', '出典ID', '書名', '著者', '年', '雑誌名', 'DOI', 'ページ', '条件の種類', '部位ID', '部位名', '左右', '優位半球の条件', '症状', '分類', '補足', '確認']
const KINDS = ['単独', '組合せ', '離断']
const LR = ['左', '右', '両側', '問わない']
const DOM = ['優位', '非優位', '問わない']
const PREFIX = ['左', '右', '優位', '非優位']
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// ---- ブラウザの中への保存(使えないときは、開いている間だけ覚える) ----
const store = {
  mem: { tables: new Map(), lesions: new Map() },
  ok: true,
  async open() {
    try {
      this.db = await new Promise((ok, ng) => {
        const q = indexedDB.open('brain-model', 1)
        q.onupgradeneeded = () => { q.result.createObjectStore('tables'); q.result.createObjectStore('lesions') }
        q.onsuccess = () => ok(q.result)
        q.onerror = q.onblocked = () => ng(q.error)
      })
      for (const k of ['tables', 'lesions']) {
        const st = this.db.transaction(k).objectStore(k)
        const [keys, vals] = await Promise.all([st.getAllKeys(), st.getAll()].map((q) => this.wait(q)))
        keys.forEach((key, i) => this.mem[k].set(key, vals[i]))
      }
    } catch { this.ok = false }
  },
  wait: (q) => new Promise((ok, ng) => { q.onsuccess = () => ok(q.result); q.onerror = () => ng(q.error) }),
  async write(k, f) {
    if (!this.ok) return
    try { const x = this.db.transaction(k, 'readwrite'); const q = f(x.objectStore(k)); x.commit?.(); await this.wait(q) } catch { this.ok = false; renderTables(); renderLesions() }
  },
  set(k, key, v) { this.mem[k].set(key, v); return this.write(k, (s) => s.put(v, key)) },
  del(k, key) { this.mem[k].delete(key); return this.write(k, (s) => s.delete(key)) }
}

// ---- 画面の中の確認欄。押されたボタンの値を返す ----
function ask(html, buttons) {
  const d = $('dlg')
  d.innerHTML = html + `<div class="row">${buttons.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join('')}</div>`
  d.returnValue = ''
  d.showModal()
  return new Promise((ok) => {
    d.onclick = (e) => { if (e.target.dataset.v !== undefined) d.close(e.target.dataset.v) }
    d.onclose = () => ok(d.returnValue)
  })
}

// 多いときは上位5件だけを出し、残りは畳む
const more = (a) => a.slice(0, 5).join('') + (a.length > 5 ? `<details><summary>もっと見る(あと${a.length - 5}件)</summary>${a.slice(5).join('')}</details>` : '')

// ---- CSV ----
function decode(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { return new TextDecoder('shift_jis').decode(buf) } // Excelの保存形式の両方に対応
}

function parseCSV(text) {
  const rows = [[]]
  let cell = ''; let quoted = false
  text = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ',') { rows.at(-1).push(cell); cell = '' } else if (c === '\n') { rows.at(-1).push(cell); rows.push([]); cell = '' } else if (c !== '\r') cell += c
  }
  rows.at(-1).push(cell)
  return { rows: rows.map((r) => r.map((v) => v.trim())), broken: quoted }
}

// 部位IDの欄を分ける。「左:cuneus;右:lingual」のように、部位ごとに側を付けられる
const split = (t) => t.split(/[;;]/).map((v) => v.trim()).filter(Boolean)
function parseTokens(row) {
  const names = split(row.部位名)
  const ids = split(row.部位ID)
  return (ids.length ? ids : names).map((t) => {
    const m = t.match(/^(左|右|優位|非優位)[::](.+)$/)
    const id = (m ? m[2] : t).trim()
    // 部位IDが空のときだけ、一覧とまったく同じ部位名を使う。似た名前は当てはめない
    const hit = conf.構造.find((s) => !s.透明度操作 && (s.id === id || (!ids.length && s.名前 === id)))
    return { 側: m ? m[1] : null, id: hit ? hit.id : null, 元: id }
  })
}

// 表の点検。使えない行は理由を返す
function readTable(text) {
  const { rows, broken } = parseCSV(text)
  const head = rows[0]
  const need = COLS.filter((c) => !head.includes(c))
  if (need.length) return { error: `見出しに次の列がありません:${need.join('、')}` }
  if (broken) return { error: '「"」が閉じられていません。CSVが途中で切れている可能性があります。' }
  const out = []; const errors = []; const notes = []; const seen = new Set()
  rows.slice(1).forEach((r, i) => {
    if (r.every((v) => !v)) return
    const o = Object.fromEntries(COLS.map((c) => [c, r[head.indexOf(c)] ?? '']))
    o.左右 ||= '問わない'; o.優位半球の条件 ||= '問わない'; o.確認 ||= '未確認'
    o.部位 = parseTokens(o)
    const bad = []
    if (r.length > head.length) bad.push('列が多い(文中の「,」は「"」で囲む)')
    for (const c of ['行ID', '出典ID', '書名', '症状', '分類']) if (!o[c]) bad.push(`${c}が空`)
    if (!o.ページ && !o.DOI) bad.push('ページとDOIの両方が空')
    if (!KINDS.includes(o.条件の種類)) bad.push(`条件の種類「${o.条件の種類}」は使えない`)
    if (!LR.includes(o.左右)) bad.push(`左右「${o.左右}」は使えない`)
    if (!DOM.includes(o.優位半球の条件)) bad.push(`優位半球の条件「${o.優位半球の条件}」は使えない`)
    if (!['確認済み', '未確認'].includes(o.確認)) bad.push(`確認「${o.確認}」は使えない`)
    if (!o.部位.length) bad.push('部位が空')
    if (o.条件の種類 === '組合せ' && o.部位.length < 2) bad.push('組合せなのに部位が1つ')
    if (seen.has(o.行ID)) bad.push(`行ID「${o.行ID}」が重複`)
    seen.add(o.行ID)
    const names = split(o.部位名)
    if (o.部位ID && names.length === o.部位.length) {
      o.部位.forEach((t, k) => {
        const s = conf.構造.find((v) => v.id === t.id)
        if (s && s.名前 !== names[k]) notes.push(`${i + 2}行目:部位ID「${t.id}」は一覧では「${s.名前}」、表では「${names[k]}」`)
      })
    }
    if (bad.length) errors.push(`${i + 2}行目:${bad.join('、')}`)
    else out.push(o)
  })
  const srcs = [...new Set(out.map((o) => o.出典ID))]
  if (srcs.length > 1) return { error: `1つのファイルに出典IDが${srcs.length}種類あります(${srcs.join('、')})。出典ごとにファイルを分けてください。` }
  if (!out.length) return { error: '使える行がありません。', errors }
  return { id: srcs[0], rows: out, errors, notes }
}

const cite = (o) => [o.著者, o.年, o.書名 && `『${o.書名}』`, o.雑誌名, o.ページ && `p.${o.ページ.replace(/^pp?\.\s*/, '')}`, o.DOI && `doi:${o.DOI.replace(/^(doi:|https?:\/\/(dx\.)?doi\.org\/)/i, '')}`].filter(Boolean).join(' ')

// 公開論文から作った、アプリに入っている表。中身は毎回アプリから読み、オン/オフだけをブラウザに覚える
const PAPERS = '内蔵:論文'
async function loadPapers() {
  const p = await (await fetch('config/paper_table.json')).json()
  const 行 = p.行.map((r) => ({ ...p.文献[r.文献], ...r, 書名: '', 優位半球の条件: '問わない', 部位: r.部位ID.map((id) => ({ 側: null, id, 元: id })) }))
  store.mem.tables.set(PAPERS, { id: PAPERS, 書名: '公開論文から作った表', 内蔵: true, 本数: Object.keys(p.文献).length, 確認日: p.最終確認日, 行, オン: store.mem.tables.get(PAPERS)?.オン ?? true })
}

async function importTable(name, text, onlyId) {
  const t = readTable(text)
  const list = (a) => `<ul>${a.slice(0, 30).map((v) => `<li>${esc(v)}</li>`).join('')}${a.length > 30 ? `<li>ほか${a.length - 30}件</li>` : ''}</ul>`
  if (!t.error && onlyId && t.id !== onlyId) t.error = `出典IDが違います(いまの表は「${onlyId}」、このファイルは「${t.id}」)。別の出典なら「表を読み込む」を使ってください。`
  if (t.error) { await ask(`<h2>読み込めませんでした</h2><p>${esc(name)}</p><p>${esc(t.error)}</p>${t.errors?.length ? list(t.errors) : ''}`, [['', '閉じる']]); return }
  const old = store.mem.tables.get(t.id)
  const unknown = [...new Set(t.rows.flatMap((r) => r.部位.filter((p) => !p.id).map((p) => p.元)))]
  const opts = conf.分類の順.filter((g) => parts().some((s) => s.分類 === g)).map((g) => `<optgroup label="${g}">${parts().filter((s) => s.分類 === g).map((s) => `<option value="${s.id}">${s.名前}</option>`).join('')}</optgroup>`).join('')
  const picks = {}
  if (old || unknown.length || t.errors.length || t.notes.length) {
    $('dlg').onchange = (e) => { if (e.target.dataset.u !== undefined) picks[unknown[e.target.dataset.u]] = e.target.value }
    const v = await ask(`<h2>読み込む前の確認</h2><p><b>${esc(t.rows[0].書名)}</b>(出典ID:${esc(t.id)})<br>${esc(name)}、${t.rows.length}行</p>
      ${old ? '<p>同じ出典IDの表がすでにあります。<b>新しい表に差し替わります。</b></p>' : ''}
      ${unknown.length ? `<h2>一覧にない部位の名前</h2><p>どの部位にあてるか選んでください。選ばない行は「保留」になり、照合に使いません。</p>${unknown.map((u, i) => `<p>「${esc(u)}」→ <select data-u="${i}" aria-label="${esc(u)}"><option value="">選ばない(保留)</option>${opts}</select></p>`).join('')}` : ''}
      ${t.errors.length ? `<h2>使えない行(${t.errors.length}行)</h2><p>次の行は読み込まれません。表を直して、読み込み直してください。</p>${list(t.errors)}` : ''}
      ${t.notes.length ? `<h2>名前の違い</h2><p>部位IDのほうを使います。合っているか確認してください。</p>${list(t.notes)}` : ''}`,
    [['ok', old ? '差し替える' : 'この内容で読み込む'], ['', 'やめる']])
    $('dlg').onchange = null
    if (v !== 'ok') return
  }
  for (const r of t.rows) for (const p of r.部位) if (!p.id && picks[p.元]) { p.id = picks[p.元]; p.選択 = true }
  await store.set('tables', t.id, { id: t.id, 名前: name, 書名: t.rows[0].書名, 行: t.rows, 使えない行: t.errors.length, オン: old ? old.オン : true })
  renderTables()
  updateCandidates()
}

// ---- 照合 ----
// over(部位ID, 側) が重なりの割合(%)を返す。thr 以上を「重なっている」とみなす
function matchRow(row, over, thr, dom) {
  if (row.部位.some((p) => !p.id)) return []
  const other = { 左: '右', 右: '左' }
  const real = (p, d) => ({ 優位: dom, 非優位: other[dom] }[p.側] ?? p.側 ?? d)
  const test = (sides) => {
    const hits = []
    const one = (p) => {
      const ds = [...new Set(sides.map((d) => real(p, d)))]
      const ok = ds.every((d) => over(p.id, d) >= thr)
      if (ok) for (const d of ds) hits.push([p.id, d, over(p.id, d)])
      return ok
    }
    const r = row.部位.map(one)
    return (row.条件の種類 === '組合せ' ? r.every(Boolean) : r.some(Boolean)) ? hits : null
  }
  if (row.左右 === '両側') return [test(SIDES)].filter(Boolean)
  let sides = row.左右 === '問わない' ? SIDES : [row.左右]
  if (row.優位半球の条件 !== '問わない') { const d = row.優位半球の条件 === '優位' ? dom : other[dom]; sides = sides.filter((v) => v === d) }
  if (sides.length && row.部位.every((p) => p.側)) sides = sides.slice(0, 1) // すべての部位に側が書かれていれば、1回だけ調べる
  return sides.map((d) => test([d])).filter(Boolean)
}

const settings = { dom: '左', off: new Set() } // off=表示しない分類

function updateCandidates() {
  const thr = +$('thr').value
  const nameOf = (id) => conf.構造.find((s) => s.id === id).名前
  const on = [...store.mem.tables.values()].filter((t) => t.オン)
  const cls = [...new Set(on.flatMap((t) => t.行.map((r) => r.分類)))]
  $('domNow').textContent = `優位半球:${settings.dom}`
  $('clsBox').hidden = cls.length < 2
  $('classes').innerHTML = cls.length ? cls.map((c) => `<button data-c="${esc(c)}" aria-pressed="${!settings.off.has(c)}">${esc(c)}</button>`).join('') : ''
  if (!on.length) { $('cands').innerHTML = '<p class="hint">症状の表がまだありません。「表・保存・設定」から読み込めます。</p>'; return }
  const hits = lesionHits.filter((h) => h.割合 >= thr)
  if (!hits.length) { $('cands').innerHTML = '<p class="hint">塗ると、ここに出典ごとの候補が出ます。</p>'; return }
  const top = (m) => Math.max(0, ...m.flat().map(([, , v]) => v)) // 重なりの大きい順に並べるため
  const over = (id, d) => lesionHits.find((h) => h.s.id === id && h.d === d)?.割合 ?? 0
  $('cands').innerHTML = on.map((t) => {
    const rows = t.行.filter((r) => $('unv').checked || r.確認 !== '未確認')
    const held = rows.filter((r) => r.部位.some((p) => !p.id)).length
    const used = new Set(); let hiddenCount = 0
    const found = rows.map((r) => [r, matchRow(r, over, thr, settings.dom)])
      .sort(([, a], [, b]) => (t.内蔵 ? top(b) - top(a) : 0)).flatMap(([r, m]) => {
      m.flat().forEach(([id, d]) => used.add(id + d))
      if (!m.length) return []
      if (settings.off.has(r.分類)) { hiddenCount++; return [] }
      const page = t.内蔵 ? `${r.著者} ${r.年}` : r.ページ ? `p.${r.ページ.replace(/^pp?\.\s*/, '')}` : 'ページは「くわしく」'
      return [`<div class="cand"><p><b>${esc(r.症状)}</b>${r.確認 === '未確認' ? ' <span class="tag un">未確認</span>' : ''}${t.内蔵 && r.補足.includes('【食い違い】') ? ' <span class="tag un">食い違いあり</span>' : ''}</p>
        <details><summary>${m.map((h) => h.map(([id, d]) => `${d} ${nameOf(id)}`).join(' + ')).join(' / ')}|${esc(page)}</summary>
        <p>分類:${esc(r.分類)}、条件:${r.条件の種類}${r.優位半球の条件 !== '問わない' ? `・${r.優位半球の条件}半球` : ''}</p>
        ${r.補足 ? `<p>${esc(r.補足)}</p>` : ''}
        <p>重なり:${m.map((h) => h.map(([id, d, v]) => `${d} ${nameOf(id)} ${pct(v)}`).join(' + ')).join(' / ')}</p>
        ${t.内蔵 ? `<p>研究の種類:${esc(r.種類)}${r.確認 === '要旨' ? '。<b>要旨だけ確認</b>' : ''}</p>` : ''}
        <p>${t.内蔵 ? `<a href="https://doi.org/${esc(r.DOI)}" target="_blank" rel="noopener">${esc(cite(r))}</a>` : esc(cite(r))}(行ID ${esc(r.行ID)})${r.部位.some((p) => p.選択) ? '<br>部位は、読み込み時に手で選んだもの' : ''}</p></details></div>`]
    })
    const rest = hits.filter((h) => !used.has(h.s.id + h.d))
    const listed = new Set(rows.flatMap((r) => r.部位.map((p) => p.id)))
    const say = (a) => a.map((h) => `${h.d} ${h.s.名前}`).join('、')
    const none = rest.filter((h) => !listed.has(h.s.id)); const cond = rest.filter((h) => listed.has(h.s.id))
    return `<div class="src"><h3>${t.id.startsWith('ダミー') ? '<span class="tag dm">偽物</span>' : ''}${esc(t.書名)}</h3>
      ${more(found) || '<p>条件に合う行はありません。</p>'}
      ${hiddenCount ? `<p><small>分類の絞り込みで${hiddenCount}行を隠しています。</small></p>` : ''}
      ${cond.length ? `<details><summary>条件に合う行なし:${cond.length}か所</summary><p>${say(cond)}</p><p>表にはありますが、左右・優位半球・組合せの条件が合いません。</p></details>` : ''}
      ${none.length ? `<details><summary>表に記載なし:${none.length}か所</summary><p>${say(none)}</p></details>` : ''}
      ${held ? `<p><small>部位が決まっていない「保留」の行が${held}行あり、照合に使っていません。</small></p>` : ''}</div>`
  }).join('')
}

function renderTables() {
  const all = [...store.mem.tables.values()]
  $('tables').innerHTML = (store.ok ? '' : '<p class="warn">このブラウザには保存できません。ページを閉じると、表と病巣は消えます。</p>') +
    all.map((t, i) => `<div class="tbl"><label><input type="checkbox" data-on="${i}"${t.オン ? ' checked' : ''}> ${t.id.startsWith('ダミー') ? '<span class="tag dm">偽物</span>' : ''}${esc(t.書名)} <small>(${t.内蔵 ? `論文${t.本数}本、${t.行.length}行、確認日 ${t.確認日}` : `${t.行.length}行、未確認${t.行.filter((r) => r.確認 === '未確認').length}行${t.使えない行 ? `、使えない行${t.使えない行}` : ''}`})</small></label>
      ${t.内蔵 ? '' : `<button data-rep="${i}">差し替え</button><button data-del="${i}">削除</button>`}</div>`).join('')
}

function bindTables() {
  let replace = null
  const pick = (id) => { replace = id; $('tblFile').multiple = !id; $('tblFile').value = ''; $('tblFile').click() }
  $('tblAdd').addEventListener('click', () => pick(null))
  $('tblFile').addEventListener('change', async (e) => { for (const f of [...e.target.files]) await importTable(f.name, decode(await f.arrayBuffer()), replace) })
  $('tblDummy').addEventListener('click', async () => {
    const d = await (await fetch('config/dummy_tables.json')).json()
    for (const [name, text] of Object.entries(d)) await importTable(name, text)
  })
  $('tables').addEventListener('change', async (e) => {
    const t = [...store.mem.tables.values()][e.target.dataset.on]
    t.オン = e.target.checked
    store.set('tables', t.id, t)
    updateCandidates()
  })
  $('tables').addEventListener('click', async (e) => {
    const { rep, del } = e.target.dataset
    const t = [...store.mem.tables.values()][rep ?? del]
    if (rep !== undefined) return pick(t.id)
    if (del === undefined) return
    if (await ask(`<h2>表の削除</h2><p>「${esc(t.書名)}」を、このブラウザから削除します。もとのファイルは消えません。</p>`, [['ok', '削除する'], ['', 'やめる']]) !== 'ok') return
    await store.del('tables', t.id)
    renderTables(); updateCandidates()
  })
  $('classes').addEventListener('click', (e) => {
    const c = e.target.dataset.c
    if (c === undefined) return
    settings.off[settings.off.has(c) ? 'delete' : 'add'](c)
    updateCandidates()
  })
  $('dom').addEventListener('click', (e) => {
    if (!e.target.dataset.d) return
    settings.dom = e.target.dataset.d
    for (const b of $('dom').children) b.setAttribute('aria-pressed', b === e.target)
    updateCandidates()
  })
  $('unv').addEventListener('change', updateCandidates)
}

'use strict'
// 公開論文の一覧(config/paper_table.json)と、塗った病巣との照合。見直し方は docs/症状の候補の見直し方.md
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// ---- ブラウザの中への保存(使えないときは、開いている間だけ覚える) ----
const store = {
  mem: { lesions: new Map() },
  ok: true,
  async open() {
    try {
      this.db = await new Promise((ok, ng) => {
        const q = indexedDB.open('brain-model', 1)
        q.onupgradeneeded = () => q.result.createObjectStore('lesions')
        q.onsuccess = () => ok(q.result)
        q.onerror = q.onblocked = () => ng(q.error)
      })
      for (const k of ['lesions']) {
        const st = this.db.transaction(k).objectStore(k)
        const [keys, vals] = await Promise.all([st.getAllKeys(), st.getAll()].map((q) => this.wait(q)))
        keys.forEach((key, i) => this.mem[k].set(key, vals[i]))
      }
    } catch { this.ok = false }
  },
  wait: (q) => new Promise((ok, ng) => { q.onsuccess = () => ok(q.result); q.onerror = () => ng(q.error) }),
  async write(k, f) {
    if (!this.ok) return
    try { const x = this.db.transaction(k, 'readwrite'); const q = f(x.objectStore(k)); x.commit?.(); await this.wait(q) } catch { this.ok = false; renderLesions() }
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

// 多いときは上位だけを出し、残りは畳む
const more = (a, n) => a.slice(0, n).join('') + (a.length > n ? `<details class="q"><summary>もっと見る(あと${a.length - n}件)</summary>${a.slice(n).join('')}</details>` : '')

const cite = (o) => o.書籍 ? `${o.著者}${o.雑誌名}` : `${o.著者} ${o.年} ${o.雑誌名} ${o.DOI ? `doi:${o.DOI}` : `PubMed ${o.PMID}`}`
const link = (o) => (o.DOI ? `https://doi.org/${o.DOI}` : `https://pubmed.ncbi.nlm.nih.gov/${o.PMID}/`)

let LEVEL = {} // 根拠の段階の説明(強い順)
let papers = [] // 論文の一覧の行(文献の情報を合わせたもの)
const hidden = new Set() // 表示しない分類

async function loadPapers() {
  const p = await (await fetch('config/paper_table.json')).json()
  papers = p.行.map((r) => ({ ...p.文献[r.文献], ...r }))
  LEVEL = Object.fromEntries(['A', 'B', '本', 'C'].map((k) => [k, p.根拠[k]]))
  $('papers').textContent = `論文${Object.values(p.文献).filter((o) => !o.書籍).length}本と教科書1冊、最終確認日 ${p.最終確認日}`
  $('levels').textContent = '根拠の目安:' + Object.entries(LEVEL).map(([k, v]) => `${k}=${v}`).join(' / ') + '。Cは「報告が少ない候補」に分け、件数に入れていません。'
  $('candBtn').addEventListener('click', () => showCandidates(true))
  $('candClose').addEventListener('click', () => showCandidates(false))
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) showCandidates(false) })
  $('classes').addEventListener('click', (e) => {
    const { c } = e.target.dataset
    if (c === undefined) return
    hidden[hidden.has(c) ? 'delete' : 'add'](c)
    updateCandidates()
  })
}

// 論文の1行が、塗った範囲にあてはまる側を返す。over(部位ID, 側) は重なりの割合(%)。組合せは、同じ側ですべての部位に重なるとき
function matchRow(row, over, thr) {
  const test = (sides) => {
    const hit = row.部位ID.filter((id) => sides.every((d) => over(id, d) >= thr))
    if (row.条件の種類 === '組合せ' ? hit.length < row.部位ID.length : !hit.length) return []
    return [hit.flatMap((id) => sides.map((d) => [id, d, over(id, d)]))]
  }
  return row.左右 === '両側' ? test(SIDES) : (row.左右 === '問わない' ? SIDES : [row.左右]).flatMap((d) => test([d]))
}

// 症状の候補の窓を開く・閉じる。画像は隠さず、調整欄の上に重ねる
function showCandidates(on) {
  if ($('cpanel').hidden === !on) return
  $('cpanel').hidden = !on
  document.body.toggleAttribute('data-cand', on)
  $('candBtn').setAttribute('aria-expanded', on)
  if (on) { $('cpanel').scrollTop = 0; $('candClose').focus() } else if ($('cpanel').contains(document.activeElement) || document.activeElement === document.body) $('candBtn').focus()
}

function updateCandidates() {
  const thr = +$('thr').value
  const nameOf = (id) => conf.構造.find((s) => s.id === id).名前
  $('classes').innerHTML = [...new Set(papers.map((r) => r.分類))].map((c) => `<button data-c="${esc(c)}" aria-pressed="${!hidden.has(c)}">${esc(c)}</button>`).join('')
  const hits = lesionHits.filter((h) => h.割合 >= thr)
  const label = (n) => { $('candBtn').textContent = '症状の候補' + (n === null ? '' : `(${n}件)`); $('candBtn').disabled = n === null }
  if (!hits.length) { label(null); showCandidates(false); $('cands').innerHTML = ''; return }
  const over = (id, d) => lesionHits.find((h) => h.s.id === id && h.d === d)?.割合 ?? 0
  const top = (m) => Math.max(...m.flat().map(([, , v]) => v))
  const all = papers.map((r) => [r, matchRow(r, over, thr)]).filter(([, m]) => m.length).sort(([, a], [, b]) => top(b) - top(a)) // 重なりの大きい順
  const open = all.filter(([r]) => !hidden.has(r.分類))
  // 同じ症状は1つにまとめる。論文が C(報告が少ない)だけの症状は分けて出し、件数に入れない
  const words = new Map()
  for (const x of open) for (const n of x[0].症状名) words.set(n, [...(words.get(n) ?? []), x])
  const best = (a) => Object.keys(LEVEL).find((k) => a.some(([r]) => r.根拠 === k))
  const found = [...words].filter(([, a]) => best(a) !== 'C'); const few = [...words].filter(([, a]) => best(a) === 'C')
  label(found.length)
  const list = (m, f) => m.map((h) => h.map(f).join(' + ')).join(' / ')
  const used = new Set(all.flatMap(([, m]) => m.flat().map(([id, d]) => id + d)))
  const listed = new Set(papers.flatMap((r) => r.部位ID))
  // 中の細かい区分に候補があるときは、全体のほうは「候補なし」に数えない
  const rest = hits.filter((h) => !used.has(h.s.id + h.d) && !hits.some((c) => c.s.親 === h.s.id && c.d === h.d && listed.has(c.s.id)))
  const say = (a) => a.map((h) => `${h.d} ${h.s.名前}`).join('、')
  const none = rest.filter((h) => !listed.has(h.s.id)); const cond = rest.filter((h) => listed.has(h.s.id))
  const row = ([r, m]) => `<div class="src"><p><span class="tag">${r.根拠}</span>${esc(r.症状)}</p>
      <p>重なり:${list(m, ([id, d, v]) => `${d} ${nameOf(id)} ${pct(v)}`)}</p>
      <p>${esc(r.補足)}</p>
      <p>${r.書籍 ? esc(cite(r)) : `<a href="${esc(link(r))}" target="_blank" rel="noopener">${esc(cite(r))}</a>。${esc(r.種類)}${r.確認 === '要旨' ? '。<b>要旨だけ確認</b>' : ''}`}(${esc(r.行ID)})</p></div>`
  // 1行に、症状・根拠・いちばん重なった部位だけを出す
  const card = ([n, a]) => {
    const at = new Map(a.flatMap(([, m]) => m.flat()).sort((x, y) => y[2] - x[2]).map(([id, d]) => [`${d} ${nameOf(id)}`, 1]))
    return `<details class="cand"><summary><b>${esc(n)}</b><small>${[...at.keys()][0]}${at.size > 1 ? 'など' : ''}</small><span class="tag">${best(a)}</span></summary>${a.map(row).join('')}</details>`
  }
  $('cands').innerHTML = (more(found.map(card), 10) || '<p class="hint">あてはまる候補はありません。</p>') +
    (few.length ? `<details class="q" id="few"><summary>報告が少ない候補(${few.length}件)</summary>${few.map(card).join('')}</details>` : '') +
    (all.length > open.length ? `<p class="hint">分類の絞り込みで${all.length - open.length}件を隠しています。</p>` : '') +
    (rest.length ? `<details class="q"><summary>候補のない部位(${rest.length}か所)</summary>${none.length ? `<p>調べた論文に記載なし:${say(none)}</p>` : ''}${cond.length ? `<p>記載はあるが、左右や組合せの条件が合わない:${say(cond)}</p>` : ''}</details>` : '')
}

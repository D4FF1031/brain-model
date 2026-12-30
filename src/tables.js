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

// 多いときは上位5件だけを出し、残りは畳む
const more = (a) => a.slice(0, 5).join('') + (a.length > 5 ? `<details><summary>もっと見る(あと${a.length - 5}件)</summary>${a.slice(5).join('')}</details>` : '')

const cite = (o) => `${o.著者} ${o.年} ${o.雑誌名} ${o.DOI ? `doi:${o.DOI}` : `PubMed ${o.PMID}`}`
const link = (o) => (o.DOI ? `https://doi.org/${o.DOI}` : `https://pubmed.ncbi.nlm.nih.gov/${o.PMID}/`)

let papers = [] // 論文の一覧の行(文献の情報を合わせたもの)
const hidden = new Set() // 表示しない分類

async function loadPapers() {
  const p = await (await fetch('config/paper_table.json')).json()
  papers = p.行.map((r) => ({ ...p.文献[r.文献], ...r }))
  $('papers').textContent = `論文${Object.keys(p.文献).length}本、最終確認日 ${p.最終確認日}`
  $('levels').textContent = '根拠の目安:' + Object.entries(p.根拠).map(([k, v]) => `${k}=${v}`).join(' / ') + '。Cは「報告が少ない候補」に分け、件数に入れていません。'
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
  if (!hits.length) { label(null); showCandidates(false); $('cands').innerHTML = '<p class="hint">塗ると、ここに候補が出ます。</p>'; return }
  const over = (id, d) => lesionHits.find((h) => h.s.id === id && h.d === d)?.割合 ?? 0
  const top = (m) => Math.max(...m.flat().map(([, , v]) => v))
  const all = papers.map((r) => [r, matchRow(r, over, thr)]).filter(([, m]) => m.length).sort(([, a], [, b]) => top(b) - top(a)) // 重なりの大きい順
  const open = all.filter(([r]) => !hidden.has(r.分類))
  const found = open.filter(([r]) => r.根拠 !== 'C'); const few = open.filter(([r]) => r.根拠 === 'C') // 報告が少ないものは分けて出し、件数に入れない
  label(found.length)
  const list = (m, f) => m.map((h) => h.map(f).join(' + ')).join(' / ')
  const used = new Set(all.flatMap(([, m]) => m.flat().map(([id, d]) => id + d)))
  const listed = new Set(papers.flatMap((r) => r.部位ID))
  // 中の細かい区分に候補があるときは、全体のほうは「候補なし」に数えない
  const rest = hits.filter((h) => !used.has(h.s.id + h.d) && !hits.some((c) => c.s.親 === h.s.id && c.d === h.d && listed.has(c.s.id)))
  const say = (a) => a.map((h) => `${h.d} ${h.s.名前}`).join('、')
  const none = rest.filter((h) => !listed.has(h.s.id)); const cond = rest.filter((h) => listed.has(h.s.id))
  const card = ([r, m]) => `<div class="cand"><p><b>${esc(r.症状)}</b> <span class="tag">根拠${r.根拠}</span>${r.補足.includes('【食い違い】') ? ' <span class="tag un">食い違いあり</span>' : ''}</p>
      <details><summary>${list(m, ([id, d]) => `${d} ${nameOf(id)}`)}|${esc(r.著者)} ${r.年}</summary>
      <p>分類:${esc(r.分類)}、条件:${r.条件の種類}</p>
      <p>${esc(r.補足)}</p>
      <p>重なり:${list(m, ([id, d, v]) => `${d} ${nameOf(id)} ${pct(v)}`)}</p>
      <p>研究の種類:${esc(r.種類)}${r.確認 === '要旨' ? '。<b>要旨だけ確認</b>' : ''}</p>
      <p><a href="${esc(link(r))}" target="_blank" rel="noopener">${esc(cite(r))}</a>(${esc(r.行ID)})</p></details></div>`
  $('cands').innerHTML = (more(found.map(card)) || '<p class="hint">あてはまる候補はありません。</p>') +
    (few.length ? `<details class="q" id="few"><summary>報告が少ない候補(${few.length}件)</summary><p>10人未満の報告です。偶然の可能性もあるので、参考程度に見てください。</p>${few.map(card).join('')}</details>` : '') +
    (all.length > open.length ? `<p class="hint">分類の絞り込みで${all.length - open.length}件を隠しています。</p>` : '') +
    (rest.length ? `<details class="q"><summary>候補のない部位(${rest.length}か所)</summary>${none.length ? `<p>調べた論文に記載なし:${say(none)}</p>` : ''}${cond.length ? `<p>記載はあるが、左右や組合せの条件が合わない:${say(cond)}</p>` : ''}</details>` : '')
}

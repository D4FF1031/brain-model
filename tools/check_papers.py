"""公開論文から作った表(src/config/paper_table.json)の点検。使い方: python tools/check_papers.py"""
import json
import sys
from datetime import date
from pathlib import Path

conf = Path(__file__).resolve().parent.parent / 'src/config'
p = json.loads((conf / 'paper_table.json').read_text(encoding='utf-8'))
ids = {s['id'] for s in json.loads((conf / 'structures.json').read_text(encoding='utf-8'))['構造'] if not s.get('透明度操作') and not s.get('血管')}
bad, seen, used = [], set(), set()
for r in p['行']:
    h = f"{r['行ID']}「{r['症状'][:15]}」"
    bad += [f'{h}: 部位ID「{i}」が一覧にない' for i in r['部位ID'] if i not in ids]
    bad += [f'{h}: {c}が空' for c in ('文献', '部位ID', '症状名', '症状', '補足', '根拠') if not r.get(c)]
    if r['文献'] not in p['文献']:
        bad.append(f'{h}: 文献がない')
    if r['行ID'] in seen:
        bad.append(f'{h}: 行IDが重複')
    if r['条件の種類'] not in ('単独', '組合せ', '離断') or r['左右'] not in ('左', '右', '両側', '問わない'):
        bad.append(f'{h}: 条件の種類か左右が違う')
    if (r['根拠'] == '本') != bool(p['文献'].get(r['文献'], {}).get('書籍')):
        bad.append(f'{h}: 根拠「本」は教科書の行だけに付ける')
    if r.get('根拠') not in p['根拠']:
        bad.append(f'{h}: 根拠の段階が違う')
    seen.add(r['行ID']); used.add(r['文献'])
names = {n for r in p['行'] for n in r['症状名']}
placed = [n for v in p['症状の分類'].values() for n in v]
bad += [f'症状名「{n}」: 「症状の分類」に{placed.count(n)}回ある(1回だけにする)' for n in names if placed.count(n) != 1]
bad += [f'症状の分類「{n}」: 使われていない' for n in placed if n not in names]
for k, v in p['文献'].items():
    if k not in used:
        bad.append(f'文献「{k}」: 使われていない')
    if v.get('書籍'):
        continue
    if not (v.get('DOI', '').startswith('10.') or v.get('PMID', '').isdigit()) or v['確認'] not in ('本文', '要旨') or not v['種類']:
        bad.append(f'文献「{k}」: DOI(なければPMID)・確認・種類のどれかがない')
days = (date.today() - date.fromisoformat(p['最終確認日'])).days
none = ids - {i for r in p['行'] for i in r['部位ID']}
print(f"論文 {len(p['文献'])}本、{len(p['行'])}行、最終確認から{days}日。記載のない部位 {len(none)}か所: {'、'.join(sorted(none))}")
if days > 365:
    print('お知らせ: 1年以上たっています。見直してください。')
print('根拠の段階: ' + '、'.join(f"{k} {sum(r.get('根拠') == k for r in p['行'])}行" for k in p['根拠']))
print('\n'.join(bad) if bad else '問題なし')
sys.exit(bool(bad))

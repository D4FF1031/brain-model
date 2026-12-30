"""働きの一覧(src/config/functions.json)の点検。使い方: python tools/check_functions.py"""
import json
import sys
from datetime import date
from pathlib import Path

conf = Path(__file__).resolve().parent.parent / 'src/config'
f = json.loads((conf / 'functions.json').read_text(encoding='utf-8'))
ids = {s['id'] for s in json.loads((conf / 'structures.json').read_text(encoding='utf-8'))['構造']}
bad, used = [], set()

groups = f['働き'] + [{'名前': '左右が逆の人', '部位': [], **f['左右が逆の人']}, {'部位': [], '未解明': [], **f['画像検査']}]
for w in groups:
    bad += [f"{w['名前']}: 部位ID「{i}」が一覧にない" for i in w['部位'] if i not in ids]
    for c in w['内容'] + w['未解明']:
        head = f"{w['名前']}「{c['文'][:20]}…」"
        if not c.get('文献'):
            bad.append(f'{head}: 出典がない')
        bad += [f'{head}: 文献「{r}」が一覧にない' for r in c.get('文献', []) if r not in f['文献']]
        used |= set(c.get('文献', []))
    for c in w['内容']:
        head = f"{w['名前']}「{c['文'][:20]}…」"
        if c.get('確かさ') not in f['確かさ']:
            bad.append(f'{head}: 確かさがない')
        if c.get('確かさ') in ('○', '△') and not c.get('限界') and any(f['文献'].get(r, {}).get('確認') == '要旨' for r in c['文献']):
            bad.append(f'{head}: 要旨だけの確認なのに、限界が書かれていない')
for x in f['画像検査']['表']:
    if not x.get('文献') or any(r not in f['文献'] for r in x['文献']):
        bad.append(f"画像検査の表「{x['題']}」: 出典がない")
    if any(len(r) != len(x['列']) for r in x['行']):
        bad.append(f"画像検査の表「{x['題']}」: 列の数が合わない")
    used |= set(x['文献'])
for k, r in f['文献'].items():
    if r.get('確認') not in ('本文', '要旨') or not r.get('URL', '').startswith('https://'):
        bad.append(f'文献「{k}」: 確認の範囲かURLがない')
    if k not in used:
        bad.append(f'文献「{k}」: どこからも使われていない')

days = (date.today() - date.fromisoformat(f['最終確認日'])).days
print(f"働き {len(f['働き'])}件、文献 {len(f['文献'])}件、最終確認から{days}日")
if days > 365:
    print('お知らせ: 1年以上たっています。docs/働きの情報の書き方と更新.md の手順で見直してください。')
print('\n'.join(bad) if bad else '問題なし')
sys.exit(bool(bad))

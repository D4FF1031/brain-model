"""docs/部位IDの一覧.md を structures.json から作る。使い方: python tools/make_id_list.py"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
c = json.loads((ROOT / 'src/config/structures.json').read_text(encoding='utf-8'))
out = ['# 部位IDの一覧', '', '症状の候補の一覧(paper_table.json)の「部位ID」に使う。`tools/make_id_list.py` で作り直せる(手では直さない)。']
for g in c['分類の順']:
    if g == '血管の領域':  # 症状の候補の照合には使わない
        continue
    out += ['', f'## {g}', '', '| 部位ID | 部位名 | 補足 |', '|---|---|---|']
    for s in c['構造']:
        if s.get('分類') == g:
            note = '。'.join(v for v in ['用語未確認' if s.get('用語') == '未確認' else '', s.get('補足', '')] if v)
            out.append(f"| `{s['id']}` | {s['名前']} | {note} |")
(ROOT / 'docs/部位IDの一覧.md').write_text('\n'.join(out) + '\n', encoding='utf-8')

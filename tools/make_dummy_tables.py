"""偽物とわかるダミーの症状の表を作る。使い方: python tools/make_dummy_tables.py
data/sample/ のCSVと、アプリの「ダミーの表で試す」用の src/config/dummy_tables.json を書き出す。"""
import csv
import io
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COLS = '行ID 出典ID 書名 著者 年 雑誌名 DOI ページ 条件の種類 部位ID 部位名 左右 優位半球の条件 症状 分類 補足 確認'.split()


def table(sid, title, rows):
    f = io.StringIO()
    w = csv.writer(f, lineterminator='\r\n')
    w.writerow(COLS)
    for n, (page, kind, ids, names, lr, dom, sym, cls, note, ok) in enumerate(rows, 1):
        w.writerow([f'{sid[-1]}{n:03d}', sid, title, 'ダミー太郎', '9999', '', '', page, kind, ids, names, lr, dom, '【偽物】' + sym, cls, note, ok])
    return '\ufeff' + f.getvalue()


A = table('ダミーA', '架空の本A(偽物・テスト用)', [
    ('0-1', '単独', 'jhu_plic', '内包 後脚', '問わない', '問わない', '反対側の手足に風船が付く', '運動', '本物の症状ではない', '確認済み'),
    ('0-2', '離断', 'cst', '皮質脊髄路', '問わない', '問わない', '反対側の靴下がなくなる', '運動', '経路のどこかと重なれば出る', '確認済み'),
    ('0-3', '単独', 'thalamus', '視床', '左', '問わない', '左だけの条件で出る文字', '感覚', '', '未確認'),
    ('0-4', '単独', 'pars_opercularis', '下前頭回 弁蓋部', '問わない', '優位', '優位半球だけで出る文字', '言語', '', '確認済み'),
    ('0-5', '組合せ', 'jhu_plic;putamen', '内包 後脚;被殻', '問わない', '問わない', '2か所そろうと出る文字', '組合せの試験', '', '確認済み'),
])
B = table('ダミーB', '架空の本B(偽物・テスト用)', [
    ('X1', '単独', 'jhu_plic', '内包 後脚', '問わない', '問わない', '何も起きない(Aとの食い違いの例)', '運動', '出典ごとに並べて表示する試験', '確認済み'),
    ('X2', '単独', 'inferior_parietal', '下頭頂小葉(縁上回を除く)', '問わない', '非優位', '非優位半球だけで出る文字', '注意', '', '確認済み'),
    ('X3', '組合せ', '左:cuneus;右:lingual', '楔部;舌状回', '問わない', '問わない', '左右で違う部位の組合せで出る文字', '組合せの試験', '', '未確認'),
    ('X4', '単独', '', 'ダミー架空核', '問わない', '問わない', '一覧にない部位の文字', '分類の追加の試験', '読み込むときに、どの部位か聞かれる', '未確認'),
])

out = {'ダミー_出典A.csv': A, 'ダミー_出典B.csv': B}
(ROOT / 'data/sample').mkdir(parents=True, exist_ok=True)
for name, text in out.items():
    (ROOT / 'data/sample' / name).write_text(text, encoding='utf-8', newline='')
(ROOT / 'src/config/dummy_tables.json').write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
print('作成:', '、'.join(out))

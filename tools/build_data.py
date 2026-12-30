"""公開データから、アプリ用のデータ(src/data)を作る。

使い方: python tools/build_data.py <作業フォルダ>
作業フォルダに必要なもの(入手先は docs/データの出典と条件.md):
  data/tpl-MNI152NLin2009cSym_*      基準の平均脳と CerebrA
  data/a2c_*  2009a非対称 → 2009c対称 の位置合わせ (ANTs SyN)
  data/n2c_*  FSLのMNI152 → 2009c対称 の位置合わせ (ANTs SyN)
  human.tt.gz, human.txt             HCP1065 線維
  jhu/data/atlases/JHU/JHU-ICBM-labels-1mm.nii.gz
  juelich/data/atlases/Juelich/Juelich-prob-1mm.nii.gz   視放線(JHUと同じ配布ファイルに入っている)
  thal/morel/*-vols-0.5mm/     視床の核、視床下核、赤核(Morel。Zenodo 13918589 の zip を展開したもの)
  ArterialAtlas.nii          動脈支配域(配布元の data/Atlas_182/ のもの)
座標はすべて RAS(x が正 = 本人の右)。
"""
import gzip, json, os, shutil, struct, sys
import ants, nibabel as nib, numpy as np, pandas as pd
from scipy import ndimage as ndi
from skimage import measure
import fast_simplification

W = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'data')
os.makedirs(OUT, exist_ok=True)
B = f'{W}/data/tpl-MNI152NLin2009cSym_'
report = {}

t1 = nib.load(B + 'res-1_T1w.nii.gz')
AFF = t1.affine
mask = nib.load(B + 'res-1_desc-brain_mask.nii.gz').get_fdata() > 0
lab = np.asarray(nib.load(B + 'atlas-CerebrA_res-1_dseg.nii.gz').dataobj).astype(np.uint8)


def write_mz3(path, v, f):
    """NiiVue が読む MZ3 形式(gzip)"""
    raw = struct.pack('<HHIII', 23117, 3, len(f), len(v), 0)
    raw += f.astype('<i4').tobytes() + v.astype('<f4').tobytes()
    with gzip.GzipFile(path, 'wb', 9, mtime=0) as h:
        h.write(raw)


def mesh(vol, name, sigma, target):
    g = ndi.gaussian_filter(vol.astype(np.float32), sigma)
    v, f, _, _ = measure.marching_cubes(g, 0.5)
    f = f[:, ::-1]
    v = nib.affines.apply_affine(AFF, v).astype(np.float32)
    if len(f) > target:
        v, f = fast_simplification.simplify(v, f.astype(np.int32), 1 - target / len(f))
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    if np.einsum('ij,ij->i', a, np.cross(b, c)).sum() < 0:  # 面の向きを外向きにそろえる
        f = f[:, ::-1]
    write_mz3(f'{OUT}/{name}.mz3', v, f)


def center(m):
    return nib.affines.apply_affine(AFF, np.argwhere(m)).mean(0).round(1).tolist()


# 1. 平均脳(脳だけを切り出し、8ビットに軽量化。格子は 1mm のまま)
d = t1.get_fdata() * ndi.binary_dilation(mask, iterations=2)
d = np.clip(d / np.percentile(d[mask], 99.8) * 255, 0, 255).astype(np.uint8)
h = nib.Nifti1Image(d, AFF)
h.set_sform(AFF, 4); h.set_qform(AFF, 4)
nib.save(h, f'{OUT}/t1.nii.gz')

# 2. 脳表面(灰白質+白質)
gm = nib.load(B + 'res-1_label-GM_probseg.nii.gz').get_fdata()
wm = nib.load(B + 'res-1_label-WM_probseg.nii.gz').get_fdata()
br = ((gm + wm) > 0.5) & mask
cc, _ = ndi.label(br)
br = cc == np.argmax(np.bincount(cc.ravel())[1:]) + 1
br = ndi.binary_fill_holes(br)
mesh(br, 'brain', 0.7, 100000)
mesh(br, 'brain_lite', 0.9, 35000)  # スマホ用



def save_labels(vol, name):
    """断面で塗りつぶすための部位番号の画像"""
    im = nib.Nifti1Image(vol.astype(np.uint8), AFF)
    im.set_sform(AFF, 4); im.set_qform(AFF, 4)
    nib.save(im, f'{OUT}/{name}.nii.gz')


save_labels(lab, 'labels_cerebra')

# 3. 白質ラベル(JHU。FSLライセンスのため別ファイルに分ける)
ref = ants.image_read(B + 'res-1_T1w.nii.gz')
j = ants.image_read(f'{W}/jhu/data/atlases/JHU/JHU-ICBM-labels-1mm.nii.gz')
jw = ants.apply_transforms(ref, j, [f'{W}/data/n2c_1Warp.nii.gz', f'{W}/data/n2c_0GenericAffine.mat'],
                           interpolator='genericLabel').numpy().round().astype(np.uint8)
save_labels(jw, 'jhu_labels')
j0 = nib.load(f'{W}/jhu/data/atlases/JHU/JHU-ICBM-labels-1mm.nii.gz')
J0 = np.asarray(j0.dataobj).astype(int)
np.save(f'{W}/data/jhu_in_c.npy', jw)
for i in range(1, 51):
    if (jw == i).any():
        before = nib.affines.apply_affine(j0.affine, np.argwhere(J0 == i)).mean(0)
        c = center(jw == i)
        report[f'jhu_{i}'] = dict(中心=c, 移動mm=round(float(np.linalg.norm(before - c)), 2),
                                  体積mm3=[int((J0 == i).sum()), int((jw == i).sum())])

conf = json.load(open(os.path.join(OUT, '..', 'config', 'structures.json')))
# 3b. 養う血管の領域。配布ファイルは座標の原点が抜けているので、FSLのMNI152(1mm)の原点を入れる
a0 = np.asarray(nib.load(f'{W}/ArterialAtlas.nii').dataobj)[..., 0].astype(np.uint8)
FSL = np.array([[-1, 0, 0, 90], [0, 1, 0, -126], [0, 0, 1, -72], [0, 0, 0, 1.]])
im = nib.Nifti1Image(a0, FSL); im.set_sform(FSL, 4); im.set_qform(FSL, 4); nib.save(im, f'{W}/data/art_fsl.nii.gz')
a1 = ants.apply_transforms(ref, ants.image_read(f'{W}/data/art_fsl.nii.gz'), [f'{W}/data/n2c_1Warp.nii.gz', f'{W}/data/n2c_0GenericAffine.mat'],
                           interpolator='genericLabel').numpy().round().astype(np.uint8)
aw = np.zeros_like(a1)
for s in conf['構造']:
    if s['出典'] == 'ART':
        for side, n in s['番号'].items():
            aw[np.isin(a1, s['元の番号'][side])] = n
save_labels(aw, 'artery_labels')

# 3c. 前脈絡叢動脈の推定領域。実データがないため、論文の記述(内包後脚の後ろ2/3と、レンズ後部。その下部)に合わせて自作する
# 「下部」の境目は論文に数値がないので、それぞれの高さの中央とした(作成者の判断)
ew = np.zeros_like(jw)
for n, plic, rlic in ((1, 20, 21 + 1), (2, 19, 21)):
    for i in (plic, rlic):
        m = jw == i
        ijk = np.argwhere(m)
        low = np.arange(m.shape[2]) < np.median(ijk[:, 2])
        m = m & low
        if i == plic:  # 前後の境目は、高さごとに後脚の前端から1/3の位置
            for k in np.unique(np.argwhere(m)[:, 2]):
                y = np.argwhere(m[:, :, k])[:, 1]
                m[:, int(np.floor(y.max() - (y.max() - y.min() + 1) / 3)) + 1:, k] = False
        ew[m] = n
save_labels(ew, 'acha_labels')

# 3d. 視床の核(Morel)。0.5mm版から作る(1mm版は、右のLPだけがふくらんでいて左右がそろわない)
tw = np.zeros_like(jw)
for side, d in (('左', 'left'), ('右', 'right')):
    im = [(s['番号'][side], [nib.load(f'{W}/thal/morel/{d}-vols-0.5mm/{o}.nii.gz') for o in s['元の名前']]) for s in conf['構造'] if s['出典'] == 'MOREL']
    im = [(n, x[0].affine, np.any([np.asarray(i.dataobj).squeeze() > 0 for i in x], 0)) for n, x in im]
    a0 = np.zeros(im[0][2].shape, np.uint8)
    for n, _, m in sorted(im, key=lambda v: -v[2].sum()):  # 境目の重なりは、小さい核を優先する
        a0[m] = n
    x = nib.Nifti1Image(a0, im[0][1]); nib.save(x, f'{W}/data/morel_{d}.nii.gz')
    a1 = ants.apply_transforms(ref, ants.image_read(f'{W}/data/morel_{d}.nii.gz'), [f'{W}/data/n2c_1Warp.nii.gz', f'{W}/data/n2c_0GenericAffine.mat'],
                               interpolator='genericLabel').numpy().round().astype(np.uint8)
    tw[a1 > 0] = a1[a1 > 0]
tw[np.isin(jw, range(17, 23))] = 0  # 内包(JHU)と重なる境目は、白質確率が約0.8なので内包を優先する。内包だけの病巣で視床の核が挙がるのを防ぐ
save_labels(tw, 'thalamus_labels')

# 3e. 脳幹の区分と、小脳脚・脳梁・視放線の追加分(MIX)。番号は structures.json の「番号」(奇数=左、偶数=右)
xx, yy, zz = np.meshgrid(*[np.arange(n) + AFF[i, 3] for i, n in enumerate(lab.shape)], indexing='ij')
right = xx > 0
mw = np.zeros_like(jw)
cb = np.isin(lab, (11, 62))
# 中脳は、CerebrA の脳幹では前のほう(被蓋の前部)が「腹側間脳」に入っているため、その下の部分を足す
mid = (cb & (yy <= -16)) | (np.isin(lab, (26, 77)) & (zz <= -6) & (yy <= -14) & (np.abs(xx) <= 12)) | np.isin(tw, (27, 28))
# 高さの境目は、正中断で見える橋の下端(y=-28, z=-50)と上端(y=-20, z=-21)を通り、脳幹の軸に直角な面(作成者の判断)
TILT = 0.29
low = zz <= -50 + (-28 - yy) * TILT
high = zz > -21 + (-20 - yy) * TILT
med = cb & low & (zz >= -70)
pons = cb & ~low & ~high
# 橋の腹側と背側(被蓋)の境目:内側毛帯(JHU)の前の縁。内側毛帯のない高さは、近い高さの値を使う
ml = np.isin(jw, (9, 10)) & pons
ks = [k for k in range(ml.shape[2]) if ml[:, :, k].sum() >= 20]
front = np.array([np.percentile(yy[:, :, k][ml[:, :, k]], 95) for k in ks])
edge = np.interp(np.arange(ml.shape[2]), ks, front)
report['橋の腹側と背側の境目(z:y)'] = {int(k + AFF[2, 3]): round(float(v), 1) for k, v in zip(ks, front)}
# 延髄の内側と外側の境目:前は半幅の0.55、後ろは0.3。錐体と舌下神経核のあたりが内側に、下小脳脚やオリーブが外側に入る(作成者の判断)
for k in np.unique(np.argwhere(med)[:, 2]):
    m = med[:, :, k]
    half = np.abs(xx[:, :, k][m]).max(); y = yy[:, :, k]; y0, y1 = y[m].min(), y[m].max()
    inner = np.abs(xx[:, :, k]) <= half * (0.3 + 0.25 * (y - y0) / (y1 - y0))
    for n, q in ((1, m & ~inner), (3, m & inner)):
        mw[:, :, k][q] = n
mw[pons & (yy > edge[None, None, :])] = 5
mw[pons & (yy <= edge[None, None, :])] = 7
mw[mid & high & ~np.isin(jw, (15, 16))] = 9
mw[(jw == 1) & ~cb] = 11  # 中小脳脚(橋に入るまでの部分)
# 視放線(Juelich。亡くなった人10人の組織標本)。半数以上の人で重なる範囲だけを使う
jp = nib.load(f'{W}/juelich/data/atlases/Juelich/Juelich-prob-1mm.nii.gz')
o_r = np.zeros(jp.shape[:3], np.float32)
for i in (107, 108):
    o_r = np.maximum(o_r, np.asarray(jp.dataobj[..., i], np.float32))
im = nib.Nifti1Image(o_r, jp.affine); nib.save(im, f'{W}/data/or_fsl.nii.gz')
o_r = ants.apply_transforms(ref, ants.image_read(f'{W}/data/or_fsl.nii.gz'), [f'{W}/data/n2c_1Warp.nii.gz', f'{W}/data/n2c_0GenericAffine.mat'],
                            interpolator='linear').numpy() >= 50
lgn = np.isin(tw, (11, 23))
back = yy[lgn].min()  # 外側膝状体の後ろの端より前で、内包より外側・下の部分を Meyerループとした(作成者の判断)
loop = o_r & (yy > back) & (zz < 0) & (np.abs(xx) > 26)
free = (mw == 0) & ~np.isin(jw, (3, 4, 5)) & ~np.isin(tw, range(1, 29))
mw[o_r & ~loop & free] = 13
mw[loop & free] = 15
for i, n in ((3, 17), (4, 19), (5, 21)):  # 脳梁の膝・幹・膨大
    mw[jw == i] = n
mw[(mw > 0) & right] += 1
save_labels(mw, 'mix_labels')
report['追加の区分の体積mm3'] = {int(n): int((mw == n).sum()) for n in range(1, 23)}
report['Meyerループの前端y'] = [int(yy[mw == n].max()) for n in (15, 16)]
report['側頭極y'] = [int(yy[np.isin(lab, [n for v in conf['構造'] if v.get('id') in ('superior_temporal', 'middle_temporal') for n in v['番号'].values()]) & s].max()) for s in (~right, right)]

# 4. 各部位の立体と中心(部位の一覧は src/config/structures.json の「番号」)
shutil.rmtree(f'{OUT}/m', ignore_errors=True); os.makedirs(f'{OUT}/m')
centers = {}
for s in conf['構造']:
    for side, n in s.get('番号', {}).items():
        m = {'CerebrA': lab, 'JHU': jw, 'ART': aw, 'EST': ew, 'MOREL': tw, 'MIX': mw}[s['出典']] == n
        k = f"{s['id']}_{'R' if side == '右' else 'L'}"
        size = int(m.sum())
        mesh(m, f'm/{k}', 0.5 if size < 1500 else 0.7, int(np.clip(size * 0.5, 1200, 5000)))
        # 「位置へ」で移動する先。曲がった部位でも外れないよう、縁ではなく内側の点のうち、重心に最も近いものにする
        inner = next(e for e in (ndi.binary_erosion(m, np.ones((3, 3, 3))), ndi.binary_erosion(m), m) if e.any())
        xyz = nib.affines.apply_affine(AFF, np.argwhere(inner))
        centers[k] = xyz[np.linalg.norm(xyz - center(m), axis=1).argmin()].tolist()
        assert (centers[k][0] > 0) == (side == '右') or abs(centers[k][0]) <= 1, k  # 左右の取り違えを止める
json.dump(centers, open(f'{OUT}/centers.json', 'w'))

# 5. 線維(HCP1065)
d = gzip.open(f'{W}/human.tt.gz').read(); o = 0; D = {}
while o + 20 <= len(d):
    t, m, n, _, ln = struct.unpack('<5i', d[o:o + 20]); o += 20
    k = d[o:o + ln].rstrip(b'\0').decode(); o += ln
    sz = {0: 8, 1: 4, 2: 4, 3: 2, 4: 2, 5: 1}[(t // 10) % 10] * m * n
    D[k] = d[o:o + sz]; o += sz
names = open(f'{W}/human.txt').read().split()
M = np.frombuffer(D['trans_to_mni'], '<f4').reshape(4, 4)
groups, T, p = {}, D['track'], 0
for c in np.frombuffer(D['cluster'], '<u2'):
    s = struct.unpack('<I', T[p:p + 4])[0]
    a = np.array(struct.unpack('<3i', T[p + 4:p + 16]))
    q = np.frombuffer(T[p + 16:p + 13 + s], 'i1').astype(int).reshape(-1, 3); p += 13 + s
    v = np.vstack([a, a + np.cumsum(q, 0)]) / 32.0
    groups.setdefault(names[c], []).append(nib.affines.apply_affine(M, v))


def thin(x, step=2.0):
    """見た目を保ったまま点を間引く(約2mmおき。両端は残す)"""
    L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(x, axis=0), axis=1))]
    t = np.linspace(0, L[-1], max(2, int(round(L[-1] / step)) + 1))
    return np.stack([np.interp(t, L, x[:, i]) for i in range(3)], 1).astype(np.float32)


def to_base(P):
    df = pd.DataFrame({'x': -P[:, 0], 'y': -P[:, 1], 'z': P[:, 2]})  # ANTs は LPS
    r = ants.apply_transforms_to_points(3, df, [f'{W}/data/a2c_0GenericAffine.mat', f'{W}/data/a2c_1InverseWarp.nii.gz'],
                                        whichtoinvert=[True, False])
    return r[['x', 'y', 'z']].values * [-1, -1, 1]


MAX_LINES = 100  # 皮質脊髄路のほかは、軽くするため左右それぞれ100本までに減らす(等間隔に選ぶ)
INV = np.linalg.inv(AFF)
at = lambda vol, P: vol[tuple(np.round(nib.affines.apply_affine(INV, P)).astype(int).T)]


def to_thalamus(x):
    """内側毛帯:下から上へたどり、視床に入ったところまでにする(もとのデータは、視床から皮質へ上がる線維まで続いている)"""
    x = x if x[0, 2] < x[-1, 2] else x[::-1]
    hit = np.flatnonzero((at(tw, x) > 0) & (at(tw, x) < 27))
    return x[:hit[0] + 6] if len(hit) else None


for s in [v for v in conf['構造'] if v.get('線維')]:
    for side, path in s['ファイル'].items():
        g = [x for k in s['元の名前'][side] for x in groups[k]]
        n0 = len(g)
        n = np.cumsum([len(x) for x in g])[:-1]
        P = np.vstack(g); Q = to_base(P)
        dd = np.linalg.norm(Q - P, axis=1)
        sl = [x.astype(np.float32) for x in np.split(Q, n)]
        if s['id'] == 'ml':
            sl = [y for y in map(to_thalamus, sl) if y is not None]
        full = s['id'] == 'cst'
        n1 = len(sl)
        if not full and n1 > MAX_LINES:
            sl = [sl[i] for i in np.linspace(0, n1 - 1, MAX_LINES).round().astype(int)]
        nib.streamlines.save(nib.streamlines.Tractogram([thin(x, 2.0 if full else 3.0) for x in sl], affine_to_rasmm=np.eye(4)), f'{OUT}/../{path}',
                             header={'voxel_to_rasmm': AFF.astype('f4'), 'dimensions': np.array(lab.shape, 'i2'),
                                     'voxel_sizes': np.ones(3, 'f4'), 'voxel_order': b'RAS'})
        Q = np.vstack(sl); pid = np.repeat(np.arange(len(sl)), [len(x) for x in sl]); J = at(jw, Q)
        hit = lambda i: round(100 * len(np.unique(pid[J == i])) / len(sl), 1)
        report[f"{s['id']}_{side}"] = dict(もとの本数=n0, 使えた本数=n1, 保存した本数=len(sl), ずれ平均mm=round(float(dd.mean()), 2), ずれ最大mm=round(float(dd.max()), 2),
                                         中心x=round(float(Q[:, 0].mean()), 1), 右にある点の割合=round(float((Q[:, 0] > 0).mean()), 2),
                                         通る割合=dict(左内包後脚=hit(20), 右内包後脚=hit(19), 左大脳脚=hit(16), 右大脳脚=hit(15), 左上放線冠=hit(26), 右上放線冠=hit(25)))
        # 左右の取り違えを止める(交叉する歯状核赤核視床路は、行き先の大脳の側。点の多い側がそれにあたる)
        assert (Q[:, 0].mean() > 0) == (side == '右'), (s['id'], side)

pl, th, pa = jw == 20, lab == 91, lab == 78
report['左内包後脚の白質確率'] = round(float(wm[pl].mean()), 2)
report['左内包後脚と視床ラベルの重なり%'] = round(100 * float((pl & th).sum() / pl.sum()), 1)
report['左内包後脚と淡蒼球ラベルの重なり%'] = round(100 * float((pl & pa).sum() / pl.sum()), 1)
json.dump(report, open(f'{W}/report.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(report, ensure_ascii=False, indent=1))

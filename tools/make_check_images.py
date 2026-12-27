"""位置確認用の画像(docs/images)を作る。使い方: python tools/make_check_images.py <作業フォルダ> <日本語フォント>"""
import sys, os, numpy as np, nibabel as nib, matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager as fm
from matplotlib.patches import Patch
W, FONT = sys.argv[1:3]
R = os.path.join(os.path.dirname(__file__), '..')
fm.fontManager.addfont(FONT); plt.rcParams['font.family'] = fm.FontProperties(fname=FONT).get_name()
im = nib.load(f'{R}/src/data/t1.nii.gz'); V = np.asarray(im.dataobj); o = im.affine[:3, 3]
A = np.asarray(nib.load(f'{W}/data/tpl-MNI152NLin2009cSym_atlas-CerebrA_res-1_dseg.nii.gz').dataobj).astype(int)
J = np.load(f'{W}/data/jhu_in_c.npy')
C = {'視床': ('#f0aa28', np.isin(A, (40, 91))), '内包後脚': ('#eb465a', np.isin(J, (19, 20))),
     '上放線冠': ('#78c878', np.isin(J, (25, 26))), '大脳脚': ('#b46edc', np.isin(J, (15, 16)))}
tr = np.vstack([np.vstack(list(nib.streamlines.load(f'{R}/src/data/cst_{s}.trk').streamlines)) for s in 'LR'])


def panel(ax, axis, mm, title):
    k = int(round(mm - o[axis])); u, v = [a for a in range(3) if a != axis]
    ext = [o[u] - .5, o[u] + V.shape[u] - .5, o[v] - .5, o[v] + V.shape[v] - .5]
    ax.imshow(V.take(k, axis).T, cmap='gray', origin='lower', extent=ext, vmax=290)
    for col, m in C.values():
        s = m.take(k, axis).T
        rgba = np.zeros(s.shape + (4,)); rgba[s] = matplotlib.colors.to_rgba(col, .6)
        ax.imshow(rgba, origin='lower', extent=ext, interpolation='nearest')
    n = np.abs(tr[:, axis] - mm) < .6
    ax.scatter(tr[n, u], tr[n, v], s=1.2, c='#50a0ff', linewidths=0)
    ax.set_xlim((78, -78) if axis != 0 else (80, -110)); ax.set_ylim((-110, 80) if axis == 2 else (-72, 85))
    a, b = ('右', '左') if axis != 0 else ('前', '後')
    for x, t in ((.02, a), (.93, b)): ax.text(x, .5, t, transform=ax.transAxes, color='#ffe27a', fontsize=13)
    ax.set_title(title, color='w', fontsize=11); ax.axis('off')


f, ax = plt.subplots(2, 4, figsize=(15, 8.2), facecolor='k')
for a, (x, m) in zip(ax.flat, [(2, 30), (2, 14), (2, 6), (2, -12), (1, -8), (1, -16), (1, -22), (0, -21)]):
    t = {2: f'軸位断 z={m}mm', 1: f'冠状断 y={m}mm', 0: f'矢状断 左{-m}mm'}[x]; panel(a, x, m, t)
f.legend(handles=[Patch(color=c, label=n) for n, (c, _) in C.items()] + [Patch(color='#50a0ff', label='皮質脊髄路')],
         loc='lower center', ncol=5, fontsize=12, facecolor='k', labelcolor='w', edgecolor='k')
plt.subplots_adjust(.01, .07, .99, .95, .03, .08)
os.makedirs(f'{R}/docs/images', exist_ok=True)
f.savefig(f'{R}/docs/images/位置確認_1-A.png', dpi=110, facecolor='k')

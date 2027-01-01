"""「小脳の調整」の動きに使う、左の大脳だけの表面と、小脳・脳幹の表面を作る。

使い方: python tools/build_half.py <作業フォルダ>   (作業フォルダは build_data.py と同じ)
右の大脳を外すと、小脳の上の面(第IV〜VI小葉)と脳幹が直接見える。
"""
import gzip, json, os, struct, sys
import nibabel as nib, numpy as np
from scipy import ndimage as ndi
from skimage import measure
import fast_simplification

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src')
B = f'{sys.argv[1]}/data/tpl-MNI152NLin2009cSym_'
load = lambda n: nib.load(B + n)
img = load('atlas-CerebrA_res-1_dseg.nii.gz')
lab, aff = np.asarray(img.dataobj).astype(int), img.affine
brain = (load('res-1_label-GM_probseg.nii.gz').get_fdata() + load('res-1_label-WM_probseg.nii.gz').get_fdata() > 0.5) & (load('res-1_desc-brain_mask.nii.gz').get_fdata() > 0)

hind_no = [v for s in json.load(open(f'{SRC}/config/structures.json'))['構造'] if s.get('出典') == 'CerebrA' and s['分類'] == '脳幹・小脳' for v in s['番号'].values()]
# どのラベルにも入らない所は、いちばん近いラベルの側に入れる
near = lab[tuple(ndi.distance_transform_edt(lab == 0, return_distances=False, return_indices=True))]
is_hind = np.isin(near, hind_no)
x = (aff[0, 0] * np.arange(lab.shape[0]) + aff[0, 3])[:, None, None]


def largest(m):
    c, _ = ndi.label(m)
    return c == np.argmax(np.bincount(c.ravel())[1:]) + 1


def mesh(vol, name, sigma, target):
    v, f, _, _ = measure.marching_cubes(ndi.gaussian_filter(vol.astype(np.float32), sigma), 0.5)
    v = nib.affines.apply_affine(aff, v).astype(np.float32)
    v, f = fast_simplification.simplify(v, f[:, ::-1].astype(np.int32), 1 - target / len(f))
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    if np.einsum('ij,ij->i', a, np.cross(b, c)).sum() < 0:
        f = f[:, ::-1]
    with gzip.GzipFile(f'{SRC}/data/{name}.mz3', 'wb', 9, mtime=0) as h:
        h.write(struct.pack('<HHIII', 23117, 3, len(f), len(v), 0) + f.astype('<i4').tobytes() + v.astype('<f4').tobytes())
    print(name, len(f))


mesh(ndi.binary_fill_holes(largest(brain & ~is_hind & (x < 0))), 'cerebrum_L', 0.8, 24000)
mesh(ndi.binary_fill_holes(largest(brain & is_hind)), 'hindbrain', 0.8, 14000)

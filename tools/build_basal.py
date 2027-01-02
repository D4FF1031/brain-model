"""「基底核」の動きに使う表面を作る(左の大脳の厚い冠状断と、基底核の核)。

使い方: python tools/build_basal.py <作業フォルダ>   (作業フォルダは build_data.py と同じ。ほかに次が必要)
  cit/massp_c.nii.gz   MASSP 2.0 の区画(TemplateFlow の tpl-MNI152NLin2009cAsym_res-01_atlas-MASSP20)を、
                       平均脳どうしの位置合わせ(ANTs SyN)で 2009c対称 に移したもの
"""
import gzip, os, struct, sys
import nibabel as nib, numpy as np
from scipy import ndimage as ndi
from skimage import measure
import fast_simplification

W = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'data', 'bg')
os.makedirs(OUT, exist_ok=True)
B = f'{W}/data/tpl-MNI152NLin2009cSym_'
img = nib.load(B + 'atlas-CerebrA_res-1_dseg.nii.gz')
lab, aff = np.asarray(img.dataobj).astype(int), img.affine
gm, wm = (nib.load(f'{B}res-1_label-{k}_probseg.nii.gz').get_fdata() for k in ('GM', 'WM'))
mask = nib.load(B + 'res-1_desc-brain_mask.nii.gz').get_fdata() > 0
ms = np.asarray(nib.load(f'{W}/cit/massp_c.nii.gz').dataobj).round().astype(int)
x, y, z = (np.arange(n) * aff[i, i] + aff[i, 3] for i, n in enumerate(lab.shape))
X, Y, Z = np.meshgrid(x, y, z, indexing='ij')


def mesh(vol, name, sigma, target):
    v, f, _, _ = measure.marching_cubes(np.pad(ndi.gaussian_filter(vol.astype(np.float32), sigma), 1), 0.5)
    v = nib.affines.apply_affine(aff, v - 1).astype(np.float32)
    if len(f) > target:
        v, f = fast_simplification.simplify(v, f.astype(np.int32), 1 - target / len(f))
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    if np.einsum('ij,ij->i', a, np.cross(b, c)).sum() < 0:
        f = f[:, ::-1]
    with gzip.GzipFile(f'{OUT}/{name}.mz3', 'wb', 9, mtime=0) as h:
        h.write(struct.pack('<HHIII', 23117, 3, len(f), len(v), 0) + f.astype('<i4').tobytes() + v.astype('<f4').tobytes())
    print(name, len(f), v.min(0).round(), v.max(0).round())


hind = [2, 11, 20, 39, 46, 50, 53, 62, 71, 90, 97, 101]  # CerebrA の脳幹・小脳
near = lab[tuple(ndi.distance_transform_edt(lab == 0, return_distances=False, return_indices=True))]
slab = mask & ~np.isin(near, hind) & (X < 0) & (Y > -46) & (Y < -29)
mesh(slab & (gm + wm > 0.5) & (gm >= wm), 'slab_gm', 0.6, 14000)
mesh(slab & (gm + wm > 0.5) & (wm > gm), 'slab_wm', 0.6, 12000)
# 核は、淡蒼球の内節・外節の断面が前から見えるように、y = -4 より前を切り落とす
cut = Y < -4
for name, no, size in (('caudate', 1, 2000), ('putamen', 38, 2400), ('gpe', 11, 1800), ('gpi', 9, 1400), ('stn', 3, 900)):
    mesh((ms == no) & cut, name, 0.6 if size > 1000 else 0.5, size)
m1, _ = ndi.label((lab == 86) & cut & (Z > 34))  # CerebrA の左の中心前回。断面にかかる小さなかけらは除く
mesh(m1 == np.argmax(np.bincount(m1.ravel())[1:]) + 1, 'm1', 0.9, 4000)

# 部位IDの一覧

症状の候補の一覧(paper_table.json)の「部位ID」に使う。`tools/make_id_list.py` で作り直せる(手では直さない)。

## 線維

| 部位ID | 部位名 | 補足 |
|---|---|---|
| `cst` | 皮質脊髄路 |  |
| `cbt` | 皮質核路(皮質延髄路) | 顔や口、のどの運動に関わる |
| `cpt_f` | 皮質橋路(前頭葉から) |  |
| `cpt_p` | 皮質橋路(頭頂葉・後頭葉から) |  |
| `drt` | 歯状核赤核視床路 | 用語未確認。小脳から、中脳で交叉して反対側の視床・前頭葉へ。左右は、行き先の大脳の側 |
| `ml` | 内側毛帯 | 延髄から視床まで。位置や触った感覚を伝える |
| `or_line` | 視放線の線維 | Meyerループはこのデータに含まれない(白質の分類の「視放線(Meyerループ)」を参照) |
| `slf1` | 上縦束 I | いちばん上の枝 |
| `slf2` | 上縦束 II | 中の枝 |
| `slf3` | 上縦束 III | 下の枝 |
| `af` | 弓状束 | 用語未確認 |
| `ifof` | 下前頭後頭束 | 用語未確認 |
| `ilf` | 下縦束 |  |
| `uf` | 鈎状束 |  |
| `fat` | 前頭斜走路 | 用語未確認 |
| `cing` | 帯状束 | 用語未確認。前頭葉と頭頂葉をつなぐ部分だけ |
| `fornix` | 脳弓 | もとの線維が左右6〜8本と少ない |

## 白質(内包・放線冠)

| 部位ID | 部位名 | 補足 |
|---|---|---|
| `jhu_alic` | 内包 前脚 |  |
| `jhu_plic` | 内包 後脚 |  |
| `jhu_rlic` | 内包 レンズ後部 |  |
| `jhu_acr` | 放線冠(前部) |  |
| `jhu_scr` | 放線冠(上部) |  |
| `jhu_pcr` | 放線冠(後部) |  |
| `jhu_peduncle` | 大脳脚 |  |
| `or_main` | 視放線 | 半数以上の人で重なる範囲。Meyerループを除いた後ろの部分 |
| `or_meyer` | 視放線(Meyerループ) | 側頭葉へ回りこむ前の部分。後ろとの境目は推定 |
| `cc_genu` | 脳梁膝 | 前頭葉どうしをつなぐ前の部分 |
| `cc_body` | 脳梁幹 |  |
| `cc_spl` | 脳梁膨大 | いちばん後ろの部分 |

## 深部の灰白質

| 部位ID | 部位名 | 補足 |
|---|---|---|
| `thalamus` | 視床 |  |
| `caudate` | 尾状核 |  |
| `putamen` | 被殻 |  |
| `pallidum` | 淡蒼球 |  |
| `accumbens` | 側坐核 | 用語未確認 |
| `hippocampus` | 海馬 |  |
| `amygdala` | 扁桃体 |  |
| `subthalamic` | 視床下核(STN) | 大脳脚の区画と大部分が重なるため、塗ると両方が挙がりやすい |
| `basal_forebrain` | 前脳基底部 |  |
| `ventral_dc` | 腹側間脳 | 用語未確認。視床下部・赤核・膝状体などをまとめた区画。中脳の一部も含む |

## 視床の核

| 部位ID | 部位名 | 補足 |
|---|---|---|
| `th_an` | 視床前核(AN) |  |
| `th_va` | 前腹側核(VA) |  |
| `th_vl` | 外側腹側核(VL) |  |
| `th_vpl` | 後外側腹側核(VPL) |  |
| `th_vpm` | 後内側腹側核(VPM) |  |
| `th_ld` | 背側外側核(LD) |  |
| `th_lp` | 外側後核(LP) | 用語未確認。境目の決め方が地図によって大きく違う核 |
| `th_md` | 視床内側核(MD) |  |
| `th_il` | 髄板内核 | 中心正中核などをまとめたもの |
| `th_pu` | 視床枕 | 視床のうしろの大きな核 |
| `th_lgn` | 外側膝状体(LGN) |  |
| `th_mgn` | 内側膝状体(MGN) |  |

## 前頭葉

| 部位ID | 部位名 | 補足 |
|---|---|---|
| `precentral` | 中心前回 |  |
| `superior_frontal` | 上前頭回 | 内側面も含む |
| `caudal_middle_frontal` | 中前頭回(後部) |  |
| `rostral_middle_frontal` | 中前頭回(前部) |  |
| `pars_opercularis` | 下前頭回 弁蓋部 |  |
| `pars_triangularis` | 下前頭回 三角部 |  |
| `pars_orbitalis` | 下前頭回 眼窩部 |  |
| `lateral_orbitofrontal` | 前頭葉眼窩面(外側部) |  |
| `medial_orbitofrontal` | 前頭葉眼窩面(内側部) |  |
| `paracentral` | 中心傍小葉 | このアトラスでは前頭葉に分類 |

## 頭頂葉

| 部位ID | 部位名 | 補足 |
|---|---|---|
| `postcentral` | 中心後回 |  |
| `superior_parietal` | 上頭頂小葉 |  |
| `supramarginal` | 縁上回 |  |
| `inferior_parietal` | 下頭頂小葉(縁上回を除く) | 角回だけの区分はない |
| `precuneus` | 楔前部 |  |

## 側頭葉

| 部位ID | 部位名 | 補足 |
|---|---|---|
| `superior_temporal` | 上側頭回 |  |
| `middle_temporal` | 中側頭回 |  |
| `inferior_temporal` | 下側頭回 |  |
| `transverse_temporal` | 横側頭回 |  |
| `fusiform` | 紡錘状回 | 用語未確認 |
| `parahippocampal` | 海馬傍回 | 用語未確認。照合した資料では「海馬旁回」と表記 |
| `entorhinal` | 嗅内野 | 用語未確認 |

## 後頭葉

| 部位ID | 部位名 | 補足 |
|---|---|---|
| `lateral_occipital` | 後頭葉(外側部) |  |
| `cuneus` | 楔部 |  |
| `pericalcarine` | 鳥距溝の周囲の皮質 |  |
| `lingual` | 舌状回 |  |

## 帯状回・島

| 部位ID | 部位名 | 補足 |
|---|---|---|
| `rostral_anterior_cingulate` | 帯状回 前部(吻側) |  |
| `caudal_anterior_cingulate` | 帯状回 前部(尾側) |  |
| `posterior_cingulate` | 帯状回 後部 |  |
| `isthmus_cingulate` | 帯状回峡 |  |
| `insula` | 島 |  |

## 脳幹・小脳

| 部位ID | 部位名 | 補足 |
|---|---|---|
| `brainstem` | 脳幹 | 中脳・橋・延髄の区分はない |
| `midbrain` | 中脳(大脳脚を除く) | 境目は推定。大脳脚は白質の分類にある |
| `pons_v` | 橋(腹側) | 境目は推定。錐体路や橋核のある前の部分 |
| `pons_d` | 橋(背側) | 境目は推定。内側毛帯より後ろの部分 |
| `med_m` | 延髄(内側) | 境目は推定。錐体などのある内側 |
| `med_l` | 延髄(外側) | 境目は推定。下小脳脚や前庭神経核などのある外側 |
| `red_nucleus` | 赤核 |  |
| `jhu_icp` | 下小脳脚 | 延髄の外側から小脳へ入る |
| `mcp` | 中小脳脚 | 橋に入るまでの部分 |
| `jhu_scp` | 上小脳脚 |  |
| `cerebellum_gm` | 小脳皮質 |  |
| `cerebellum_wm` | 小脳髄質(白質) |  |
| `vermis_1_5` | 小脳虫部(第I〜V小葉) |  |
| `vermis_6_7` | 小脳虫部(第VI〜VII小葉) |  |
| `vermis_8_10` | 小脳虫部(第VIII〜X小葉) |  |

## 脳室・視交叉

| 部位ID | 部位名 | 補足 |
|---|---|---|
| `optic_chiasm` | 視(神経)交叉・視索 |  |
| `lateral_ventricle` | 側脳室 |  |
| `inferior_horn` | 側脳室 下角 |  |
| `third_ventricle` | 第三脳室 |  |
| `fourth_ventricle` | 第四脳室 |  |

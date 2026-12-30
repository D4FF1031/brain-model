"""脳幹の区分・視放線・脳梁の位置確認画像(docs/images)を作る。使い方: python tools/make_region_images.py <日本語フォント>"""
import json
import os
import sys

import nibabel as nib
import numpy as np
from PIL import Image,ImageDraw,ImageFont
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
S = os.path.join(R, 'src', '')
c=json.load(open(S+'config/structures.json'));F=lambda n:ImageFont.truetype(sys.argv[1],n)
T=np.asarray(nib.load(S+'data/t1.nii.gz').dataobj).astype(float)
V={k:np.asarray(nib.load(S+v).dataobj) for k,v in c['ラベル画像'].items()}
B={s['id']:s for s in c['構造']};o=np.array((-96,-132,-78))
def pane(ax,mm,box,ids,scale,title):
    k=mm-o[ax];g=np.take(T,k,ax);im=np.stack([np.clip(g*.8,0,255)]*3,-1)
    for i in ids:
        s=B[i];L=np.take(V[s['出典']],k,ax);m=np.isin(L,list(s['番号'].values()));im[m]=.35*im[m]+.65*np.array(s['色'])
    u,v=[a for a in range(3) if a!=ax]
    (a0,a1),(b0,b1)=box;im=im[a0-o[u]:a1-o[u],b0-o[v]:b1-o[v]]
    I=Image.fromarray(im.transpose(1,0,2)[::-1].astype('u1')).resize(((a1-a0)*scale,(b1-b0)*scale),0);d=ImageDraw.Draw(I)
    I=I.transpose(0)  # 軸位断・冠状断は本人の右、矢状断は前を、画面の左に置く
    d=ImageDraw.Draw(I);f=F(18);w,h=I.size
    d.rectangle([0,0,w,24],fill=(0,0,0));d.text((4,3),title,font=f,fill=(255,255,255))
    l,r=('右','左') if ax else ('前','後');d.text((4,h//2),l,font=f,fill=(255,230,120));d.text((w-22,h//2),r,font=f,fill=(255,230,120))
    return I
def sheet(panes,cols,ids,head,out,extra=''):
    w=max(p.width for p in panes)+8;h=max(p.height for p in panes)+8;rows=-(-len(panes)//cols)
    lw=[];x=10;y=0
    O=Image.new('RGB',(w*cols,h*rows+44+34*(-(-len(ids)//4))+30),(20,20,24));d=ImageDraw.Draw(O);d.text((10,8),head,font=F(24),fill='white')
    for n,p in enumerate(panes):O.paste(p,(n%cols*w+4,n//cols*h+44))
    for n,i in enumerate(ids):
        x=10+n%4*(w*cols//4);y=h*rows+50+n//4*32;s=B[i];d.rectangle([x,y+3,x+20,y+21],fill=tuple(s['色']));d.text((x+28,y+2),s['名前'],font=F(18),fill='white')
    d.text((10,O.height-26),extra,font=F(16),fill=(200,200,200));O.save(out)
bs=['midbrain','red_nucleus','jhu_peduncle','pons_v','pons_d','mcp','med_m','med_l','jhu_icp','jhu_scp']
P=[pane(2,z,((-30,31),(-62,2)),bs,7,f'軸位断 {n}(z={z}mm)') for z,n in ((-10,'中脳'),(-34,'橋'),(-55,'延髄'))]+[pane(0,x,((-65,5),(-75,5)),bs,6,f'矢状断 {n}') for x,n in ((-2,'正中の近く'),(-8,'左8mm'))]+[pane(1,-40,((-30,31),(-75,0)),bs,6,'冠状断(y=-40mm)')]
sheet(P,3,bs,'脳幹の区分の位置確認',f'{R}/docs/images/脳幹の区分_位置確認.png','中脳・橋・延髄の境目と、その内側・外側・腹側・背側の境目は推定(模式図)。')
vs=['th_lgn','or_main','or_meyer','pericalcarine','cc_genu','cc_body','cc_spl']
P=[pane(2,z,((-75,76),(-108,45)),vs,3,f'軸位断(z={z}mm)') for z in (-14,-8,0,8)]+[pane(0,-34,((-108,45),(-50,50)),vs,3,'矢状断(左34mm)'),pane(0,34,((-108,45),(-50,50)),vs,3,'矢状断(右34mm)')]
sheet(P,3,vs,'視放線(Meyerループ)と脳梁の位置確認',f'{R}/docs/images/視放線と脳梁_位置確認.png')

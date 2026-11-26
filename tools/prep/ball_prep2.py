import sys, numpy as np, cv2
sys.path.insert(0,'tools'); import ingest_lib as L
k=np.load('/tmp/work/ball3_keyed.npy'); n=len(k)
def ballmask(f):
    hsv=cv2.cvtColor(f[...,:3],cv2.COLOR_RGB2HSV); h,s,v=[hsv[...,i].astype(int) for i in range(3)]
    return (((h<8)|(h>170))&(s>150)&(v>90)&(f[...,3]>60)).astype(np.uint8)
out=[]; balls=[]; areas=[]
for i in range(n):
    f=k[i].copy(); m=ballmask(f); nn,lab,st,cen=cv2.connectedComponentsWithStats(m,8)
    bm=np.zeros(m.shape,bool); ball=None
    if nn>1:
        j=1+int(np.argmax(st[1:,4]))
        if st[j,4]>300: bm=lab==j; ball=(float(cen[j][0]),float(cen[j][1]))
    balls.append(ball if ball else (np.nan,np.nan)); areas.append(int(bm.sum()))
    hole=cv2.dilate(bm.astype(np.uint8),cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(11,11)))>0
    rest=((f[...,3]>128)&~hole).astype(np.uint8)
    n2,l2,s2,_=cv2.connectedComponentsWithStats(rest,8)
    if n2>1:
        big=1+int(np.argmax(s2[1:,4])); rest=(l2==big).astype(np.uint8)
    hull=cv2.morphologyEx(rest,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(61,61)))>0
    fill=hole&hull&(rest==0)
    g=f.copy(); g[hole,3]=0
    g[fill]=(62,24,30,255)
    # garder : chien + remplissage uniquement
    keep=cv2.dilate(rest,np.ones((5,5),np.uint8))>0
    g[...,3]=np.where(keep|fill,g[...,3],0)
    out.append(g)
np.save('/tmp/work/ball3_clean.npy',np.array(out)); np.save('/tmp/work/ball3_track.npy',np.array(balls)); np.save('/tmp/work/ball3_area.npy',np.array(areas))
print('areas',areas[::8])
tiles=[]
for i in (0,20,28,34,40,44,56,80,100,120,130,188):
    f=out[i]; bg=np.full(f.shape[:2]+(3,),(70,72,84),np.uint8); a=f[...,3:4]/255.
    im=(f[...,:3]*a+bg*(1-a)).astype(np.uint8)[60:720,0:1280]; im=cv2.resize(im,(420,240)); cv2.putText(im,str(i),(6,22),cv2.FONT_HERSHEY_SIMPLEX,.7,(255,255,0),2); tiles.append(im)
cv2.imwrite('/tmp/work/gait/clean.png',cv2.cvtColor(np.vstack([np.hstack(tiles[r:r+3]) for r in range(0,12,3)]),cv2.COLOR_RGB2BGR))

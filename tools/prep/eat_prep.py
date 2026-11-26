import sys, glob, numpy as np, cv2
sys.path.insert(0,'tools'); import ingest_lib as L, chroma
E=glob.glob('/mnt/user-data/uploads/135ad6e6-*.mp4')[0]
fr,fps=L.decode(E,0,8.1,1280); print(len(fr),fps)
keyed=[chroma.key(f) for f in fr]
np.save('/tmp/work/eat_keyed.npy',np.array(keyed))
for i in range(0,len(keyed),8):
    a=keyed[i][...,3]>128; ys,xs=np.where(a)
    print(i,'x',xs.min(),xs.max(),'y',ys.min(),ys.max(),'leftcontact',int(a[:,0:3].sum()))

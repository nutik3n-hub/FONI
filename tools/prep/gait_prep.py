import sys, glob, numpy as np, cv2
sys.path.insert(0,'tools'); import ingest_lib as L, chroma
E=glob.glob('/mnt/user-data/uploads/968e2de2-*.mp4')[0]
fr,fps=L.decode(E,0,10.1,1280); print(len(fr),fps)
keyed=[chroma.key(f) for f in fr]; np.save('/tmp/work/gait_keyed.npy',np.array(keyed))
np.save('/tmp/work/gait_raw.npy',np.array(fr))
for i in range(0,len(keyed),8):
    a=keyed[i][...,3]>128; ys,xs=np.where(a); print(i,xs.min(),xs.max(),ys.min(),ys.max(),a.sum())

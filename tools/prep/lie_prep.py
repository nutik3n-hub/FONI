import sys, glob, numpy as np, cv2
sys.path.insert(0,'tools'); import ingest_lib as L, chroma
E=glob.glob('/mnt/user-data/uploads/08fd2eba-*.mp4')[0]
fr,fps=L.decode(E,0,10.1,1280); print(len(fr),fps)
keyed=[chroma.key(f) for f in fr]; np.save('/tmp/work/lie_keyed.npy',np.array(keyed))
bad=[]
for i,k in enumerate(keyed):
    a=k[...,3]>128; ys,xs=np.where(a)
    if xs.min()<=3 or xs.max()>=1276 or ys.min()<=3 or ys.max()>=716: bad.append(i)
    if i%12==0: print(i,xs.min(),xs.max(),ys.min(),ys.max())
print('cropped:',bad)

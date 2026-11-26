import sys, glob, numpy as np, cv2
sys.path.insert(0,'tools'); import ingest_lib as L, chroma
E=glob.glob('/mnt/user-data/uploads/7efdaf1a-*.mp4')[0]
fr,fps=L.decode(E,0,10.1,1280); print(len(fr),fps)
keyed=[chroma.key(f) for f in fr]; np.save('/tmp/work/ball3_keyed.npy',np.array(keyed)); np.save('/tmp/work/ball3_raw.npy',np.array(fr))
def sheet(idx,out,cols=6,w=300):
    tiles=[]
    for i in idx:
        f=keyed[i]; bg=np.full(f.shape[:2]+(3,),(70,72,84),np.uint8); a=f[...,3:4]/255.
        im=(f[...,:3]*a+bg*(1-a)).astype(np.uint8); im=cv2.resize(im,(w,int(w*720/1280))); cv2.putText(im,str(i),(6,22),cv2.FONT_HERSHEY_SIMPLEX,.7,(255,255,0),2); tiles.append(im)
    while len(tiles)%cols: tiles.append(np.zeros_like(tiles[0]))
    cv2.imwrite(out,cv2.cvtColor(np.vstack([np.hstack(tiles[r:r+cols]) for r in range(0,len(tiles),cols)]),cv2.COLOR_RGB2BGR))
sheet(range(0,121,4),'/tmp/work/gait/b1.png',cols=6); sheet(range(120,241,4),'/tmp/work/gait/b2.png',cols=6)

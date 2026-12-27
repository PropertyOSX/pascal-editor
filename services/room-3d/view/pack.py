import sys,base64,io,json,glob,os,subprocess
import numpy as np,cv2
from PIL import Image
glb,lm,out,test=sys.argv[1:5];S=8.0;d={}
for f in sorted(glob.glob(lm+'/*.npy')):
    k=os.path.basename(f)[:-4];a=np.load(f).astype('f4')[::-1].copy();shell=k.startswith(('wall','floor','ceil'))
    hole=(a.sum(2)<=1e-7).astype('u1');v=np.log1p(np.minimum(a,S))
    if not shell and hole.any():
        fill=v.copy();w=1-hole.astype('f4')
        for _ in range(12):
            n=cv2.blur(fill*w[...,None],(3,3));q=cv2.blur(w,(3,3));m=(w==0)&(q>0);fill[m]=n[m]/q[m][:,None];w[m]=1
        v=fill
    med=cv2.medianBlur(v.astype('f4'),3);bad=np.abs(v-med).max(2)>.12;v[bad]=med[bad]
    if k=='ceiling':v=cv2.GaussianBlur(cv2.medianBlur(v.astype('f4'),5),(0,0),15,borderType=cv2.BORDER_REPLICATE)
    if shell:
        v=cv2.bilateralFilter(v.astype('f4'),9,.12,3);v=cv2.GaussianBlur(v,(0,0),.9);v=cv2.resize(v,None,fx=2,fy=2,interpolation=cv2.INTER_CUBIC)
    else:v=cv2.bilateralFilter(v.astype('f4'),5,.10,1.6)
    x=np.clip(np.expm1(v)/S,0,1);x=np.where(x<=.0031308,12.92*x,1.055*np.power(x,1/2.4)-.055);x=x*255+np.random.default_rng(1).random(x.shape)-.5
    b=io.BytesIO();Image.fromarray(np.clip(x+.5,0,255).astype('u1')).save(b,'WEBP',quality=94,method=4);d[k]=base64.b64encode(b.getvalue()).decode()
js=subprocess.run(['npx','esbuild','main.js','--bundle','--minify','--format=iife','--target=es2020'],capture_output=True,text=True,check=True).stdout.replace('</script','<\\/script')
h=open('shell.html').read()+'<script>window.LM_SCALE=%s;%swindow.LM=%s;window.ROOM="%s"</script><script>%s</script></body></html>'%(S,'window.TEST=1;' if test=='1' else '',json.dumps(d),base64.b64encode(open(glb,'rb').read()).decode(),js)
open(out,'w').write(h);print(out,round(len(h)/1e6,1),'MB',{k:len(v)//1000 for k,v in d.items()})

import sys,os;sys.path.insert(0,'/home/claude/bake')
from scene import *
import numpy as np
LMD=sys.argv[1];OUT=sys.argv[2];RX=int(sys.argv[3]);SP=int(sys.argv[4]);which=[int(c) for c in sys.argv[5]]
items,sh=build();s=bpy.context.scene;w,d=W/2,D/2;X=5.0
def ext(name,lmname,z,tex,flip):
    a=np.load(f'{LMD}/{lmname}.npy').astype('f4');n=a.shape[0];c=max(2,int(n*(.07 if tex else .24)));a=np.sort(np.stack([np.roll(np.roll(a,i,0),j,1) for i in(-1,0,1) for j in(-1,0,1)]),0)[4]
    inner=a[c:-c,c:-c];pw=int(n*X/W)+c;ph=int(n*X/D)+c;b=np.pad(inner,((ph,ph),(pw,pw),(0,0)),mode='edge')
    import cv2;soft=cv2.GaussianBlur(b,(0,0),n*.13);b=cv2.GaussianBlur(b,(0,0),n*.012)
    yy,xx=np.mgrid[0:b.shape[0],0:b.shape[1]];o=np.maximum(np.maximum(pw-xx,xx-(b.shape[1]-1-pw)),np.maximum(ph-yy,yy-(b.shape[0]-1-ph)));k=np.clip(o/(n*.10),0,1)[...,None];b=(b*(1-k)+soft*k).astype('f4')
    im=bpy.data.images.new('ext_'+name,b.shape[1],b.shape[0],float_buffer=True);im.colorspace_settings.name='Non-Color';im.pixels.foreach_set(np.dstack([b,np.ones(b.shape[:2],'f4')]).astype('f4').ravel())
    m=bpy.data.materials.new('ext_'+name);m.use_nodes=True;t=m.node_tree;t.nodes.clear();o_=t.nodes.new('ShaderNodeOutputMaterial');e=t.nodes.new('ShaderNodeEmission');g=t.nodes.new('ShaderNodeNewGeometry');sp=t.nodes.new('ShaderNodeSeparateXYZ');t.links.new(g.outputs['Position'],sp.inputs[0])
    def lin(sock,mul,add):
        q=t.nodes.new('ShaderNodeMath');q.operation='MULTIPLY_ADD';t.links.new(sock,q.inputs[0]);q.inputs[1].default_value=mul;q.inputs[2].default_value=add;return q.outputs[0]
    tw,th=b.shape[1]/n*W,b.shape[0]/n*D
    cb=t.nodes.new('ShaderNodeCombineXYZ');t.links.new(lin(sp.outputs[0],1/tw,.5),cb.inputs[0]);t.links.new(lin(sp.outputs[1],(-1 if flip else 1)/th,.5),cb.inputs[1])
    i=t.nodes.new('ShaderNodeTexImage');i.image=im;i.extension='EXTEND';t.links.new(cb.outputs[0],i.inputs[0])
    mx=t.nodes.new('ShaderNodeVectorMath');mx.operation='MULTIPLY';t.links.new(i.outputs[0],mx.inputs[0])
    if tex:
        cu=t.nodes.new('ShaderNodeCombineXYZ');t.links.new(lin(sp.outputs[0],1/TILE,w/TILE),cu.inputs[0]);t.links.new(lin(sp.outputs[1],1/TILE,d/TILE),cu.inputs[1])
        f=t.nodes.new('ShaderNodeTexImage');f.image=bpy.data.images.load(FLOOR,check_existing=True);t.links.new(cu.outputs[0],f.inputs[0]);t.links.new(f.outputs[0],mx.inputs[1])
    else:mx.inputs[1].default_value=PAINT['ceiling']
    t.links.new(mx.outputs[0],e.inputs[0]);
    tr=t.nodes.new('ShaderNodeBsdfTransparent');mi=t.nodes.new('ShaderNodeMixShader');vc=t.nodes.new('ShaderNodeAttribute');vc.attribute_name='UVMap'
    sx_=t.nodes.new('ShaderNodeSeparateXYZ');t.links.new(vc.outputs['Vector'],sx_.inputs[0]);t.links.new(sx_.outputs[0],mi.inputs[0]);t.links.new(tr.outputs[0],mi.inputs[1]);t.links.new(e.outputs[0],mi.inputs[2]);t.links.new(mi.outputs[0],o_.inputs[0])
    zz=z+(.0015 if z==0 else -.0015);out=[]
    def strip(nm,axis,sg):
        E=(d if axis=='y' else w);r0,r1=(E-.62,E-.40) if z==0 else (E-1.7,E-.75);L_=(w if axis=='y' else d)
        for tag,p,q_,u0,u1 in(('r',r0,r1,0,1),('o',r1,E+X,1,1)):
            lo_,hi_=-L_-X,L_+X
            pts=[(lo_,sg*p),(hi_,sg*p),(hi_,sg*q_),(lo_,sg*q_)]
            if axis=='x':pts=[(b_,a_) for a_,b_ in pts]
            q=quad(f'ext_{name}_{nm}_{tag}',[(x,y,zz) for x,y in pts],m,[(u0,0),(u0,0),(u1,0),(u1,0)])
            q.visible_diffuse=q.visible_glossy=q.visible_transmission=q.visible_shadow=False;out.append((axis,sg,q))
    for ax,sg in(('x',1),('x',-1),('y',1),('y',-1)):strip(f'{ax}{sg}',ax,sg)
    STR.extend(out)
STR=[]
ext('floor','floor',0,True,False);ext('ceil','ceiling',H,False,True)
s.cycles.samples=SP;s.cycles.use_denoising=True;s.cycles.adaptive_threshold=.02
cam=bpy.data.objects.new('c',bpy.data.cameras.new('c'));s.collection.objects.link(cam);s.camera=cam
hf=math.radians(66);cam.data.angle=hf;L=math.hypot(W,D)
s.render.resolution_x=RX;s.render.resolution_y=RX*2//3
for i in which:
    sx,sy=[(1,-1),(-1,-1),(-1,1),(1,1)][i];near=(['wall_e' if sx>0 else 'wall_w','wall_s' if sy<0 else 'wall_n'])
    for k in('wall_n','wall_s','wall_e','wall_w'):sh[k].visible_camera=k not in near;sh[k].visible_shadow=k not in near
    for ax,sg,q in STR:
        q.hide_render=not((ax=='x' and sg==sx) or (ax=='y' and sg==sy));q.location.z=(.0008 if q.data.vertices[0].co.z<1 else -.0008) if ax=='y' else 0
    def ang(t):
        c=(sx*(w+t*W/L),sy*(d+t*D/L));a=math.atan2(sy*d*-1-c[1],sx*w-c[0]);b=math.atan2(sy*d-c[1],-sx*w-c[0]);df=(a-b+math.pi)%(2*math.pi)-math.pi;return c,a,b,df
    t=0
    while abs(ang(t)[3])>hf+math.radians(2.5):t+=.02
    c,a,b,df=ang(t);mid=b+df/2;cam.location=(c[0],c[1],H/2);[bpy.data.objects.remove(o) for o in list(bpy.data.objects) if o.name.startswith('camfill')];area('camfill',(c[0],c[1],1.7),(0,0,.35),(2.2,1.0),30,(1,.96,.9),70);s.view_settings.exposure=.05;cam.rotation_euler=(math.pi/2,0,mid-math.pi/2)
    s.render.filepath=f'{OUT}_corner{i+1}.png';bpy.ops.render.render(write_still=True);print('STILL',i+1,'setback',round(t,2),flush=True)

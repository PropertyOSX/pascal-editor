import sys,time;sys.path.insert(0,'/home/claude/bake')
from scene import *
import numpy as np,os
Q=float(os.environ.get('Q','1'));SP=int(os.environ.get('SP','256'));only=os.environ.get('ONLY','').split(',') if os.environ.get('ONLY') else None
items,sh=build();s=bpy.context.scene;s.cycles.samples=SP;s.cycles.use_denoising=True;s.cycles.denoiser='OPENIMAGEDENOISE';s.cycles.use_adaptive_sampling=False
s.render.bake.margin=6
res={'floor':512,'ceiling':192,'wall_n':320,'wall_s':256,'wall_w':320,'wall_e':256,'sofa_0':896,'sofa_1':384,'nightstand_0':448,'armchair_0':640,'dresser_0':512,'console_0':640}
todo={**{k:o for k,o in sh.items()},**{f'{k}_{i}':o for k,v in items.items() for i,o in enumerate(v)}}
os.makedirs('/home/claude/bake/full/lm',exist_ok=True)
for k,o in todo.items():
    o.name=k
    for x in bpy.data.objects:x.select_set(False)
    o.select_set(True);bpy.context.view_layer.objects.active=o
    lm=o.data.uv_layers.new(name='LM');o.data.uv_layers['UVMap'].active_render=True
    if k in sh:
        for i,c in enumerate([(0,0),(1,0),(1,1),(0,1)]):lm.data[i].uv=c
        o.data.uv_layers.active=lm
    else:
        o.data.uv_layers.active=lm
        src=o.data.uv_layers['UVMap'].data
        for p in o.data.polygons:
            q=[src[l].uv for l in p.loop_indices]
            ar=sum(q[i].x*q[(i+1)%len(q)].y-q[(i+1)%len(q)].x*q[i].y for i in range(len(q)))
            for l in p.loop_indices: lm.data[l].uv=(src[l].uv.x+(3 if ar<0 else 0),src[l].uv.y)
        bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.average_islands_scale();bpy.ops.uv.pack_islands(margin=.004,rotate=True,shape_method='CONCAVE');bpy.ops.object.mode_set(mode='OBJECT')
        lm=o.data.uv_layers['LM']
        import numpy as _n;z=_n.array([d.uv[:] for d in lm.data]);print('PACK',k,z.min(0).round(2),z.max(0).round(2),flush=True)
    o.data.uv_layers['UVMap'].active_render=True;o.data.uv_layers.active=o.data.uv_layers['LM']
for k,o in todo.items():
    if only and k not in only:continue
    t=time.time();n=int(res[k]*Q);img=bpy.data.images.new('LM_'+k,n,n,float_buffer=True,alpha=False);img.colorspace_settings.name='Non-Color'
    for sl in o.material_slots:
        if sl.material.users>1:sl.material=sl.material.copy()
        nt=sl.material.node_tree;nd=nt.nodes.new('ShaderNodeTexImage');nd.image=img;nt.nodes.active=nd
        for x in nt.nodes:x.select=(x==nd)
    for x in bpy.data.objects:x.select_set(False)
    o.select_set(True);bpy.context.view_layer.objects.active=o
    s.cycles.samples=SP*3 if k in sh else SP
    bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'},margin=6,use_clear=True)
    a=np.empty(n*n*4,np.float32);img.pixels.foreach_get(a);a=a.reshape(n,n,4)[...,:3];np.save(f'/home/claude/bake/full/lm/{k}.npy',a.astype(np.float16))
    print('BAKED',k,n,round(time.time()-t,1),'s mean',a.mean().round(3),'p99',np.percentile(a,99).round(2),'max',a.max().round(2),flush=True)

if not only:
    for k,o in todo.items():
        for sl in o.material_slots:
            for nd in list(sl.material.node_tree.nodes):
                if nd.type=='TEX_IMAGE' and nd.image and nd.image.name.startswith('LM_'):sl.material.node_tree.nodes.remove(nd)
    for im in bpy.data.images:
        if im.size[0]>1024 and im.name[:3]!='LM_':im.scale(1024,1024)
    for x in bpy.data.objects:x.select_set(x.type=='MESH')
    bpy.ops.export_scene.gltf(filepath='/home/claude/bake/full/room_out.glb',use_selection=True,export_image_format='WEBP',export_image_quality=82,export_yup=True,export_lights=False,export_cameras=False)

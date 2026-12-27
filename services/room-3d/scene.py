"""Test room: the customer's own furniture and paints from the saved room, in a normal-sized room. Nothing added."""
import sys;sys.path.insert(0,'/home/claude/bake')
import bpy,math,render_live as r
from mathutils import Vector,Matrix
W,D,H=4.6,4.8,2.5
PAINT=dict(navy=(.024,.042,.084),sage=(.366,.418,.314),cream=(.815,.784,.708),ceiling=(.888,.855,.791))
FLOOR='/home/claude/bake/floor.png';TILE=1.5
PLACE={'sofa':((-.28,D/2-.56),0),'nightstand':((1.62,D/2-.31),0),'armchair':((1.35,-.10),-118),
       'dresser':((-W/2+.38,-.35),90),'console':((.25,-D/2+.39),180)}
MESH={'sofa':['Mesh009','Mesh009_1'],'nightstand':['ClassicNightstand_01'],'armchair':['ArmChair_01'],'dresser':['WoodenTable_03_drawer02'],'console':['ClassicConsole_01']}
def quad(name,pts,mat,uvs):
    me=bpy.data.meshes.new(name);me.from_pydata(pts,[],[(0,1,2,3)]);me.materials.append(mat)
    u=me.uv_layers.new(name='UVMap')
    for i,c in enumerate(uvs):u.data[i].uv=c
    o=bpy.data.objects.new(name,me);bpy.context.scene.collection.objects.link(o);return o
def paint(n,c,rough=.75):
    m=bpy.data.materials.new(n);m.use_nodes=True;b=m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=(*c,1);b.inputs['Roughness'].default_value=rough;return m
def floor_mat(emit=None):
    m=bpy.data.materials.new('floor');m.use_nodes=True;t=m.node_tree;b=t.nodes['Principled BSDF']
    i=t.nodes.new('ShaderNodeTexImage');i.image=bpy.data.images.load(FLOOR,check_existing=True)
    t.links.new(i.outputs['Color'],b.inputs['Base Color']);b.inputs['Roughness'].default_value=.42;return m
def area(name,loc,target,size,watts,color,spread=180):
    l=bpy.data.lights.new(name,'AREA');l.shape='RECTANGLE';l.size,l.size_y=size;l.energy=watts;l.color=color;l.spread=math.radians(spread)
    o=bpy.data.objects.new(name,l);o.location=loc
    d=Vector(target)-Vector(loc);o.rotation_euler=d.to_track_quat('-Z','Y').to_euler();bpy.context.scene.collection.objects.link(o)
    o.visible_camera=False;o.visible_glossy=(name=='key');return o
def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath='/home/claude/bake/room.glb');r.remove_doubled_faces()
    items={}
    for k,names in MESH.items():
        obs=[bpy.data.objects[n] for n in names]
        for o in obs:
            mw=o.matrix_world.copy();o.parent=None;o.data=o.data.copy();o.data.transform(mw);o.matrix_world=Matrix()
        bpy.context.view_layer.update()
        c=[Vector(v) for o in obs for v in o.bound_box];lo=[min(v[i] for v in c) for i in range(3)];hi=[max(v[i] for v in c) for i in range(3)]
        (x,y),a=PLACE[k];T=Matrix.Translation((x,y,0))@Matrix.Rotation(math.radians(a),4,'Z')@Matrix.Translation((-(lo[0]+hi[0])/2,-(lo[1]+hi[1])/2,-lo[2]))
        for o in obs:o.data.transform(T);o.data.update();o['item']=k
        for o in obs:
            for x in bpy.data.objects:x.select_set(False)
            o.select_set(True);bpy.context.view_layer.objects.active=o
            bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.remove_doubles(threshold=.00005,use_sharp_edge_from_normals=True);bpy.ops.object.mode_set(mode='OBJECT')
        items[k]=obs
    keep={o for v in items.values() for o in v}
    for o in list(bpy.data.objects):
        if o not in keep:bpy.data.objects.remove(o)
    w,d=W/2,D/2;P={k:paint(k,v) for k,v in PAINT.items()};sh={}
    sh['floor']=quad('floor',[(-w,-d,0),(w,-d,0),(w,d,0),(-w,d,0)],floor_mat(),[(0,0),(W/TILE,0),(W/TILE,D/TILE),(0,D/TILE)])
    U=[(0,0),(1,0),(1,1),(0,1)]
    sh['ceiling']=quad('ceiling',[(-w,d,H),(w,d,H),(w,-d,H),(-w,-d,H)],P['ceiling'],U)
    sh['wall_n']=quad('wall_n',[(-w,d,0),(w,d,0),(w,d,H),(-w,d,H)],P['navy'],U)
    sh['wall_s']=quad('wall_s',[(w,-d,0),(-w,-d,0),(-w,-d,H),(w,-d,H)],P['cream'],U)
    sh['wall_w']=quad('wall_w',[(-w,-d,0),(-w,d,0),(-w,d,H),(-w,-d,H)],P['sage'],U)
    sh['wall_e']=quad('wall_e',[(w,d,0),(w,-d,0),(w,-d,H),(w,d,H)],P['cream'],U)
    # designed lighting, all invisible: soft ceiling fill, one main side light, wall washers
    warm=(1,.93,.84)
    area('fill',(0,0,H-.03),(0,0,0),(W*.7,D*.7),24,(1,.97,.93))
    k=area('key',(-1.2,-1.45,2.15),(.6,.95,.25),(.34,.34),72,warm,84)
    for n,loc,rot,size in (('w_n',(0,d-.38,H-.03),(math.radians(14),0,0),(W*.86,.08)),('w_s',(0,-d+.38,H-.03),(math.radians(-14),0,0),(W*.86,.08)),
                           ('w_w',(-w+.38,0,H-.03),(0,math.radians(14),0),(.08,D*.86)),('w_e',(w-.38,0,H-.03),(0,math.radians(-14),0),(.08,D*.86))):
        o=area(n,loc,(0,0,0),size,15 if n=='w_n' else 8,warm,150);o.rotation_euler=rot
    s=bpy.context.scene;wd=bpy.data.worlds.new('w');wd.use_nodes=True;wd.node_tree.nodes['Background'].inputs[0].default_value=(0,0,0,1);s.world=wd
    s.render.engine='CYCLES';c=s.cycles;c.device='CPU';c.max_bounces=10;c.diffuse_bounces=8;c.sample_clamp_indirect=8;c.caustics_reflective=False;c.caustics_refractive=False
    s.view_settings.view_transform='AgX';s.view_settings.look='AgX - Medium High Contrast';s.view_settings.exposure=-.45
    return items,sh

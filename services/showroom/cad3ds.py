import struct,sys,os,glob
def chunks(d,i,end):
    while i+6<=end:
        cid,ln=struct.unpack_from('<HI',d,i)
        if ln<6: break
        yield cid,i+6,i+ln
        i+=ln
def parse(path):
    d=open(path,'rb').read(); out={'objects':[],'materials':{}}
    def walk(i,e,ctx):
        for cid,s,en in chunks(d,i,e):
            if cid in (0x4D4D,0x3D3D,0x4000 if False else -1): walk(s,en,ctx)
            elif cid==0x3D3D: walk(s,en,ctx)
            elif cid==0xAFFF:
                m={}
                for c2,s2,e2 in chunks(d,s,en):
                    if c2==0xA000: m['name']=d[s2:e2].split(b'\0')[0].decode('latin1')
                    if c2==0xA200: m['tex']=True
                    if c2 in (0xA010,0xA020):
                        for c3,s3,e3 in chunks(d,s2,e2):
                            if c3 in (0x11,0x12): m['diff']=tuple(d[s3:s3+3]) if c2==0xA020 else m.get('diff')
                    if c2==0xA040: pass
                    if c2==0xA200:
                        for c3,s3,e3 in chunks(d,s2,e2):
                            if c3==0xA300: m['texfile']=d[s3:e3].split(b'\0')[0].decode('latin1')
                out['materials'][m.get('name','?')]=m
            elif cid==0x4000:
                name=d[s:en].split(b'\0')[0].decode('latin1'); j=s+len(name)+1
                for c2,s2,e2 in chunks(d,j,en):
                    if c2==0x4100:
                        o={'name':name,'v':0,'f':0,'uv':0,'mats':[]}
                        for c3,s3,e3 in chunks(d,s2,e2):
                            if c3==0x4110: o['v']=struct.unpack_from('<H',d,s3)[0]; o['verts']=struct.unpack_from('<%df'%(o['v']*3),d,s3+2)
                            if c3==0x4120: o['f']=struct.unpack_from('<H',d,s3)[0]; o['faces']=struct.unpack_from('<%dH'%(o['f']*4),d,s3+2)
                            if c3==0x4140: o['uv']=struct.unpack_from('<H',d,s3)[0]
                            if c3==0x4130: o['mats'].append(d[s3:e3].split(b'\0')[0].decode('latin1'))
                        out['objects'].append(o)
    walk(6,len(d),None); return out


def build(path, scale, fabric, wood, name='cad'):
    """Imports a manufacturer 3DS file into Blender at real size (scale = metres per file unit), standing on the floor.

    These files carry no finishes, so the largest two parts (seat and back) get the fabric and the rest the wood.
    """
    import bpy
    from mathutils import Vector

    scene = parse(path)
    made = []
    for o in scene['objects']:
        if 'verts' not in o or 'faces' not in o:
            continue
        v = o['verts']
        verts = [(v[i] * scale, v[i + 1] * scale, v[i + 2] * scale) for i in range(0, len(v), 3)]
        if any(abs(c) > 1e4 for vert in verts for c in vert):
            continue
        f = o['faces']
        faces = [(f[i], f[i + 1], f[i + 2]) for i in range(0, len(f), 4)]
        mesh = bpy.data.meshes.new(o['name'])
        mesh.from_pydata(verts, [], faces)
        mesh.update()
        obj = bpy.data.objects.new(o['name'], mesh)
        bpy.context.scene.collection.objects.link(obj)
        made.append(obj)
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)

    def volume(obj):
        d = obj.dimensions
        return d.x * d.y * d.z

    bpy.context.view_layer.update()
    ranked = sorted(made, key=volume, reverse=True)
    soft = set(ranked[:2]) if len(ranked) > 6 else set(ranked[:1])
    low_z = min((obj.matrix_world @ Vector(c)).z for obj in made for c in obj.bound_box)
    for obj in made:
        obj.parent = root
        obj.data.materials.append(fabric if obj in soft else wood)
        for poly in obj.data.polygons:
            poly.use_smooth = True
    root['floor_offset'] = -low_z
    for obj in made:
        obj.location.z -= low_z
    return root

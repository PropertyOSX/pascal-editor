"""Draw one Pascal room with Blender Cycles. Run with the `bpy` Python package installed.

    python render.py --glb room.glb --out picture.png --pose '{"position":[..],"quaternion":[..],"fov":50}' \
        --width 1280 --height 720 --samples 128 --time midday --lamps led --camera catalogue

--camera studio uses the pose from the studio; catalogue picks an eye-height view that frames the furniture.
"""

import argparse
import itertools
import json
import math
import sys

import bpy
import bmesh
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Quaternion, Vector

# three.js is Y-up, Blender is Z-up: (x, y, z) -> (x, -z, y).
THREE_TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))

# Sun elevation/rotation in degrees, sun colour and strength, sky strength, window light power (W), exposure.
TIMES = {
    'morning': dict(elevation=14, rotation=100, sun=(1.0, 0.82, 0.62), sun_power=2.0, sky=0.22, window=240, exposure=-0.4, pane=14.0),
    'midday': dict(elevation=55, rotation=210, sun=(1.0, 0.97, 0.92), sun_power=3.0, sky=0.4, window=420, exposure=-0.9, pane=22.0),
    'evening': dict(elevation=6, rotation=255, sun=(1.0, 0.55, 0.28), sun_power=2.0, sky=0.07, window=140, exposure=-0.3, pane=9.0),
    'overcast': dict(elevation=70, rotation=210, sun=None, sun_power=0.0, sky=0.55, window=300, exposure=-0.6, pane=12.0),
    'night': dict(elevation=-20, rotation=210, sun=None, sun_power=0.0, sky=0.01, window=0, exposure=0.4, pane=0.08),
}
# Light colour, watts per fitting, fittings per 6 square metres of floor.
LAMPS = {
    'led': dict(color=(0.95, 0.97, 1.0), watts=45, kind='panel'),
    'warm': dict(color=(1.0, 0.84, 0.66), watts=45, kind='panel'),
    'incandescent': dict(color=(1.0, 0.7, 0.42), watts=35, kind='panel'),
    'spots': dict(color=(1.0, 0.9, 0.78), watts=110, kind='spot'),
    'off': None,
}


def camera_matrix(position, quaternion):
    x, y, z, w = quaternion
    rotation = Quaternion((w, x, y, z)).to_matrix().to_4x4()
    return THREE_TO_BLENDER @ Matrix.Translation(Vector(position)) @ rotation


def lens_for_vertical_fov(fov_degrees, sensor_height=24.0):
    return (sensor_height / 2) / math.tan(math.radians(fov_degrees) / 2)


def kind_of(obj):
    """The Pascal node kind of an object, read from itself or the nearest parent that carries one."""
    while obj is not None:
        kind = obj.get('kind')
        if kind:
            return kind
        obj = obj.parent
    return None


def remove_doubled_faces():
    """Pascal writes each double-sided surface twice, once reversed. Cycles then shadows every surface with its own twin."""
    for obj in bpy.data.objects:
        if obj.type != 'MESH':
            continue
        mesh = bmesh.new()
        mesh.from_mesh(obj.data)
        groups = {}
        for face in mesh.faces:
            c = face.calc_center_median()
            groups.setdefault((round(c.x, 4), round(c.y, 4), round(c.z, 4), round(face.calc_area(), 6)), []).append(face)
        twins = []
        for faces in groups.values():
            if len(faces) > 1:
                faces.sort(key=lambda f: f.index)
                twins += [f for f in faces[1:] if f.normal.dot(faces[0].normal) < -0.99]
        if twins:
            bmesh.ops.delete(mesh, geom=twins, context='FACES')
            mesh.to_mesh(obj.data)
        mesh.free()
    for material in bpy.data.materials:
        material.use_backface_culling = False


def switch_off_structure_glow():
    """The room file marks some wall and floor materials as emitting their own colour; they would act as lamps."""
    for obj in bpy.data.objects:
        if obj.type != 'MESH' or kind_of(obj) not in ('wall', 'ceiling', 'slab', 'zone'):
            continue
        for material in obj.data.materials:
            if material is None or not material.use_nodes:
                continue
            for node in material.node_tree.nodes:
                if node.type == 'BSDF_PRINCIPLED':
                    node.inputs['Emission Strength'].default_value = 0.0


def corners(obj):
    return [obj.matrix_world @ Vector(c) for c in obj.bound_box]


def measure_room():
    """Floor box, ceiling height and the furniture, read from the imported room."""
    floor, inner, items, openings = [], [], [], set()
    top = None
    floor_area = 0.0
    for obj in bpy.data.objects:
        if obj.type != 'MESH' or not obj.data.polygons:
            continue
        kind = kind_of(obj)
        if kind in ('door', 'window'):
            openings.add(kind)
        if kind in ('slab', 'zone'):
            floor += corners(obj)
            if obj.name.startswith('room:'):
                inner += corners(obj)
                floor_area += sum(p.area for p in obj.data.polygons if abs(p.normal.z) > 0.9)
        elif kind == 'ceiling':
            top = corners(obj)[0].z
        elif kind == 'wall' and top is None:
            top = max(c.z for c in corners(obj))
        elif kind == 'item':
            items.append(obj)
    everything = [c for o in bpy.data.objects if o.type == 'MESH' for c in corners(o)]
    box = inner or floor or everything
    low = Vector((min(c.x for c in box), min(c.y for c in box), 0.0))
    high = Vector((max(c.x for c in box), max(c.y for c in box), top or 2.5))
    rectangular = floor_area == 0 or floor_area >= 0.92 * (high.x - low.x) * (high.y - low.y)
    return low, high, items, rectangular, openings


def build_world(time):
    preset = TIMES[time]
    world = bpy.data.worlds.new('sky')
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    background = nodes['Background']
    background.inputs['Strength'].default_value = preset['sky']
    if time in ('overcast', 'night'):
        background.inputs['Color'].default_value = (0.72, 0.78, 0.86, 1) if time == 'overcast' else (0.03, 0.045, 0.1, 1)
    else:
        sky = nodes.new('ShaderNodeTexSky')
        sky.sky_type = 'MULTIPLE_SCATTERING'
        sky.sun_elevation = math.radians(preset['elevation'])
        sky.sun_rotation = math.radians(preset['rotation'])
        sky.sun_disc = False
        links.new(sky.outputs['Color'], background.inputs['Color'])
    # Beyond the walls the camera sees a soft neutral backdrop instead of a blown-out sky.
    path = nodes.new('ShaderNodeLightPath')
    backdrop = nodes.new('ShaderNodeBackground')
    backdrop.inputs['Color'].default_value = (0.78, 0.77, 0.75, 1) if time != 'night' else (0.02, 0.02, 0.03, 1)
    backdrop.inputs['Strength'].default_value = 0.9
    mix = nodes.new('ShaderNodeMixShader')
    out = nodes['World Output']
    links.new(path.outputs['Is Camera Ray'], mix.inputs['Fac'])
    links.new(background.outputs['Background'], mix.inputs[1])
    links.new(backdrop.outputs['Background'], mix.inputs[2])
    links.new(mix.outputs['Shader'], out.inputs['Surface'])
    bpy.context.scene.world = world


def add_light(kind, location, rotation, color, power, size=(1.0, 1.0), spot=None):
    light = bpy.data.lights.new(kind, kind)
    light.color = color
    light.energy = power
    if kind == 'AREA':
        light.shape = 'RECTANGLE'
        light.size, light.size_y = size
    if kind == 'SPOT':
        light.spot_size = math.radians(spot or 70)
        light.spot_blend = 0.6
        light.shadow_soft_size = 0.1
    obj = bpy.data.objects.new(kind, light)
    obj.location = location
    obj.rotation_euler = rotation
    bpy.context.scene.collection.objects.link(obj)
    return obj


def add_daylight(time, low, high, camera_position, window_light=True):
    preset = TIMES[time]
    if preset['sun']:
        sun = bpy.data.lights.new('sun', 'SUN')
        sun.energy = preset['sun_power']
        sun.color = preset['sun']
        sun.angle = math.radians(1.5)
        obj = bpy.data.objects.new('sun', sun)
        obj.rotation_euler = (math.radians(90 - preset['elevation']), 0, math.radians(preset['rotation']))
        bpy.context.scene.collection.objects.link(obj)
    if preset['window'] <= 0 or not window_light:
        return
    # A tall soft panel on the wall to the camera's left, like light coming through a window.
    centre = (low + high) / 2
    to_camera = camera_position - centre
    left = Vector((-to_camera.y, to_camera.x, 0)).normalized()
    half = Vector(((high.x - low.x) / 2, (high.y - low.y) / 2, 0))
    reach = min(abs(left.x) * half.x + abs(left.y) * half.y, max(half.x, half.y))
    spot = centre + left * (reach - 0.15)
    spot.z = min(1.5, high.z * 0.6)
    direction = -left
    rotation = direction.to_track_quat('-Z', 'Y').to_euler()
    color = preset['sun'] or (0.85, 0.92, 1.0)
    add_light('AREA', spot, rotation, color, preset['window'], size=(2.4, 1.5))


def add_lamps(lamps, low, high, items):
    spec = LAMPS[lamps]
    if not spec:
        return
    ceiling = high.z - 0.08
    if spec['kind'] == 'spot':
        for obj in items:
            c = sum(corners(obj), Vector()) / 8
            add_light('SPOT', Vector((c.x, c.y, ceiling)), (0, 0, 0), spec['color'], spec['watts'], spot=60)
        return
    width, depth = high.x - low.x, high.y - low.y
    count = max(1, min(9, round(width * depth / 6)))
    columns = max(1, round(math.sqrt(count * width / depth)))
    rows = max(1, math.ceil(count / columns))
    for i, j in itertools.product(range(columns), range(rows)):
        x = low.x + width * (i + 0.5) / columns
        y = low.y + depth * (j + 0.5) / rows
        add_light('AREA', Vector((x, y, ceiling)), (0, 0, 0), spec['color'], spec['watts'], size=(0.8, 0.8))



def paint(name, color, roughness=0.5, **inputs):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = material.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = roughness
    for key, value in inputs.items():
        bsdf.inputs[key.replace('_', ' ')].default_value = value
    return material


def solid_box(name, low, high, material):
    mesh = bpy.data.meshes.new(name)
    box = bmesh.new()
    bmesh.ops.create_cube(box, size=1.0)
    bmesh.ops.scale(box, vec=Vector((high.x - low.x, high.y - low.y, high.z - low.z)), verts=box.verts)
    bmesh.ops.translate(box, vec=(low + high) / 2, verts=box.verts)
    box.to_mesh(mesh)
    box.free()
    obj = bpy.data.objects.new(name, mesh)
    mesh.materials.append(material)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def glossy_floor():
    """A little sheen on the floor so furniture is reflected in it, like a showroom photograph."""
    for obj in bpy.data.objects:
        if obj.type != 'MESH' or kind_of(obj) not in ('slab', 'zone'):
            continue
        for material in obj.data.materials:
            if material is None or not material.use_nodes:
                continue
            for node in material.node_tree.nodes:
                if node.type == 'BSDF_PRINCIPLED' and not node.inputs['Roughness'].is_linked:
                    node.inputs['Roughness'].default_value = min(node.inputs['Roughness'].default_value, 0.38)


def skirting(low, high):
    white = paint('skirting', (0.9, 0.9, 0.88), 0.35)
    height, thick = 0.1, 0.014
    for obj in (
        solid_box('skirting-s', Vector((low.x, low.y, 0.05)), Vector((high.x, low.y + thick, 0.05 + height)), white),
        solid_box('skirting-n', Vector((low.x, high.y - thick, 0.05)), Vector((high.x, high.y, 0.05 + height)), white),
        solid_box('skirting-w', Vector((low.x, low.y, 0.05)), Vector((low.x + thick, high.y, 0.05 + height)), white),
        solid_box('skirting-e', Vector((high.x - thick, low.y, 0.05)), Vector((high.x, high.y, 0.05 + height)), white),
    ):
        obj['staging'] = True


def rug(items, low, high):
    points = [c for obj in items for c in corners(obj)]
    if not points:
        return
    lo = Vector((min(p.x for p in points) - 0.5, min(p.y for p in points) - 0.5, 0.05))
    hi = Vector((max(p.x for p in points) + 0.5, max(p.y for p in points) + 0.5, 0.062))
    lo.x, lo.y = max(lo.x, low.x + 0.3), max(lo.y, low.y + 0.3)
    hi.x, hi.y = min(hi.x, high.x - 0.3), min(hi.y, high.y - 0.3)
    material = paint('rug', (0.52, 0.47, 0.41), 1.0, Sheen_Weight=0.4)
    tree = material.node_tree
    noise = tree.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 900
    bump = tree.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.6
    tree.links.new(noise.outputs['Fac'], bump.inputs['Height'])
    tree.links.new(bump.outputs['Normal'], tree.nodes['Principled BSDF'].inputs['Normal'])
    solid_box('rug', lo, hi, material)


def window(camera_position, low, high):
    """A bright window with a frame and sheer curtains on the wall in front of the camera. Returns whether one was added."""
    centre = (low + high) / 2
    forward = Vector((centre.x - camera_position.x, centre.y - camera_position.y, 0))
    if forward.length < 0.01:
        return False
    forward.normalize()
    # The wall the camera faces: pick the axis the view looks along most.
    along_x = abs(forward.x) >= abs(forward.y)
    sign = 1 if (forward.x if along_x else forward.y) > 0 else -1
    wall_length = (high.y - low.y) if along_x else (high.x - low.x)
    if wall_length < 2.4:
        return False
    sill, width, height = 0.9, min(1.8, wall_length * 0.45), 1.4
    top = min(sill + height, high.z - 0.35)
    along_centre = (centre.y if along_x else centre.x)
    depth = (high.x if sign > 0 else low.x) if along_x else (high.y if sign > 0 else low.y)
    inward = -sign * 0.004

    def at(a, b, z):
        return Vector((depth + inward, a, z)) if along_x else Vector((a, depth + inward, z))

    a0, a1 = along_centre - width / 2, along_centre + width / 2
    # Luminous sky pane: it is the window and, at the same time, the light that comes through it.
    mesh = bpy.data.meshes.new('window-sky')
    pane = bmesh.new()
    verts = [pane.verts.new(at(a, 0, z)) for a, z in ((a0, sill), (a1, sill), (a1, top), (a0, top))]
    for v, (u, w) in zip(verts, ((0, 0), (1, 0), (1, 1), (0, 1))):
        v.co = at(a0 + (a1 - a0) * u, 0, sill + (top - sill) * w)
    pane.faces.new(verts)
    uv = pane.loops.layers.uv.new('uv')
    for face in pane.faces:
        for loop, (u, w) in zip(face.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            loop[uv].uv = (u, w)
    pane.faces.ensure_lookup_table()
    pane.to_mesh(mesh)
    pane.free()
    sky = bpy.data.objects.new('window-sky', mesh)
    bpy.context.scene.collection.objects.link(sky)
    mat = bpy.data.materials.new('window-sky')
    mat.use_nodes = True
    tree = mat.node_tree
    tree.nodes.clear()
    coords = tree.nodes.new('ShaderNodeTexCoord')
    split = tree.nodes.new('ShaderNodeSeparateXYZ')
    ramp = tree.nodes.new('ShaderNodeValToRGB')
    noise = tree.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 7
    noise.inputs['Detail'].default_value = 6
    mix = tree.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    foliage = tree.nodes.new('ShaderNodeValToRGB')
    emit = tree.nodes.new('ShaderNodeEmission')
    out = tree.nodes.new('ShaderNodeOutputMaterial')
    tree.links.new(coords.outputs['UV'], split.inputs['Vector'])
    tree.links.new(coords.outputs['UV'], noise.inputs['Vector'])
    ramp.color_ramp.elements[0].color = (1.0, 0.96, 0.9, 1)
    ramp.color_ramp.elements[1].color = (0.42, 0.62, 1.0, 1)
    tree.links.new(split.outputs['Y'], ramp.inputs['Fac'])
    # Soft green foliage in the lower part of the view, so it does not look like a blank light.
    foliage.color_ramp.elements[0].position = 0.5
    foliage.color_ramp.elements[0].color = (0, 0, 0, 1)
    foliage.color_ramp.elements[1].position = 0.62
    foliage.color_ramp.elements[1].color = (1, 1, 1, 1)
    tree.links.new(noise.outputs['Fac'], foliage.inputs['Fac'])
    mix.inputs['B'].default_value = (0.25, 0.4, 0.2, 1)
    tree.links.new(ramp.outputs['Color'], mix.inputs['A'])
    tree.links.new(foliage.outputs['Color'], mix.inputs['Factor'])
    tree.links.new(mix.outputs['Result'], emit.inputs['Color'])
    tree.links.new(emit.outputs['Emission'], out.inputs['Surface'])
    sky.data.materials.append(mat)
    sky['sky_emission'] = emit.name
    sky['staging'] = True
    # Frame, cross bars and sill.
    white = paint('window-frame', (0.92, 0.92, 0.9), 0.4)
    bar = 0.05

    def piece(a_lo, a_hi, z_lo, z_hi, push=0.02):
        p0, p1 = at(a_lo, 0, z_lo), at(a_hi, 0, z_hi)
        d = Vector((0, 0, 0))
        d.x, d.y = ((-sign * push, 0) if along_x else (0, -sign * push))
        lo = Vector((min(p0.x, p1.x, p0.x + d.x), min(p0.y, p1.y, p0.y + d.y), z_lo))
        hi = Vector((max(p0.x, p1.x, p0.x + d.x), max(p0.y, p1.y, p0.y + d.y), z_hi))
        if along_x:
            lo.y, hi.y = a_lo, a_hi
        else:
            lo.x, hi.x = a_lo, a_hi
        solid_box('window-frame', lo, hi, white)

    piece(a0 - bar, a0, sill - bar, top + bar)
    piece(a1, a1 + bar, sill - bar, top + bar)
    piece(a0 - bar, a1 + bar, sill - bar, sill)
    piece(a0 - bar, a1 + bar, top, top + bar)
    piece((a0 + a1) / 2 - bar / 2, (a0 + a1) / 2 + bar / 2, sill, top)
    piece(a0, a1, (sill + top) / 2 - bar / 2, (sill + top) / 2 + bar / 2)
    piece(a0 - 0.12, a1 + 0.12, sill - bar - 0.025, sill - bar, push=0.09)
    # Sheer curtains either side, falling from near the ceiling to the floor in soft folds.
    for side in (-1, 1):
        edge = a0 - 0.08 if side < 0 else a1 + 0.08
        panel = bpy.data.meshes.new('curtain')
        grid = bmesh.new()
        cols, rows, span = 14, 2, 0.55
        zs = (0.07, high.z - 0.12)
        rings = []
        for z in zs:
            ring = []
            for i in range(cols + 1):
                a = edge + side * span * i / cols
                fold = 0.035 * math.sin(i * 1.8)
                p = at(a, 0, z)
                p.x, p.y = (p.x - sign * (0.06 + fold), p.y) if along_x else (p.x, p.y - sign * (0.06 + fold))
                ring.append(grid.verts.new(p))
            rings.append(ring)
        for i in range(cols):
            grid.faces.new((rings[0][i], rings[0][i + 1], rings[1][i + 1], rings[1][i]))
        grid.to_mesh(panel)
        grid.free()
        obj = bpy.data.objects.new('curtain', panel)
        bpy.context.scene.collection.objects.link(obj)
        cloth = bpy.data.materials.new('curtain')
        cloth.use_nodes = True
        t = cloth.node_tree
        t.nodes.clear()
        diffuse = t.nodes.new('ShaderNodeBsdfDiffuse')
        diffuse.inputs['Color'].default_value = (0.9, 0.87, 0.82, 1)
        translucent = t.nodes.new('ShaderNodeBsdfTranslucent')
        translucent.inputs['Color'].default_value = (0.95, 0.92, 0.86, 1)
        blend = t.nodes.new('ShaderNodeMixShader')
        blend.inputs['Fac'].default_value = 0.6
        o = t.nodes.new('ShaderNodeOutputMaterial')
        t.links.new(diffuse.outputs['BSDF'], blend.inputs[1])
        t.links.new(translucent.outputs['BSDF'], blend.inputs[2])
        t.links.new(blend.outputs['Shader'], o.inputs['Surface'])
        panel.materials.append(cloth)
        cloth.use_backface_culling = False
        obj['staging'] = True
    return sky


def look_at(position, target):
    rotation = (target - position).to_track_quat('-Z', 'Y').to_matrix().to_4x4()
    return Matrix.Translation(position) @ rotation


def catalogue_camera(scene, camera, low, high, items):
    """Eye-height view from inside the room that keeps every piece of furniture in frame."""
    if not items:
        return False
    points = [c for obj in items for c in corners(obj)]
    centre = sum(points, Vector()) / len(points)
    target = Vector((centre.x, centre.y, 0.7))
    best, best_score = None, None
    step = 0.5
    inset = 0.5
    xs = [low.x + inset + step * k for k in range(int((high.x - low.x - 2 * inset) / step) + 1)]
    ys = [low.y + inset + step * k for k in range(int((high.y - low.y - 2 * inset) / step) + 1)]
    for x, y in itertools.product(xs, ys):
        position = Vector((x, y, 1.45))
        distance = (target - position).xy.length
        if distance < 2.0:
            continue
        camera.matrix_world = look_at(position, target)
        bpy.context.view_layer.update()
        projected = [world_to_camera_view(scene, camera, p) for p in points]
        if any(p.z <= 0.3 or not (0.05 <= p.x <= 0.95 and 0.08 <= p.y <= 0.92) for p in projected):
            continue
        fill = max(p.x for p in projected) - min(p.x for p in projected)
        score = -abs(fill - 0.7) - 0.02 * abs(distance - 4.5)
        if best_score is None or score > best_score:
            best, best_score = position, score
    if best is None:
        return False
    camera.matrix_world = look_at(best, target)
    bpy.context.view_layer.update()
    return True


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument('--glb', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--pose', required=True)
    parser.add_argument('--width', type=int, required=True)
    parser.add_argument('--height', type=int, required=True)
    parser.add_argument('--samples', type=int, default=128)
    parser.add_argument('--time', choices=sorted(TIMES), default='midday')
    parser.add_argument('--lamps', choices=sorted(LAMPS), default='led')
    parser.add_argument('--camera', choices=('studio', 'catalogue'), default='catalogue')
    parser.add_argument('--staging', choices=('on', 'off'), default='on')
    args = parser.parse_args(argv)
    pose = json.loads(args.pose)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args.glb)
    remove_doubled_faces()
    switch_off_structure_glow()

    scene = bpy.context.scene
    scene.render.resolution_x = args.width
    scene.render.resolution_y = args.height
    scene.render.resolution_percentage = 100
    low, high, items, rectangular, openings = measure_room()

    camera_data = bpy.data.cameras.new('photo')
    camera_data.sensor_fit = 'VERTICAL'
    camera_data.sensor_height = 24.0
    camera_data.lens = lens_for_vertical_fov(pose['fov'])
    camera = bpy.data.objects.new('photo', camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.matrix_world = camera_matrix(pose['position'], pose['quaternion'])
    if args.camera == 'catalogue':
        camera_data.lens = lens_for_vertical_fov(50)
        catalogue_camera(scene, camera, low, high, items)
    bpy.context.view_layer.update()

    inside = low.x < camera.location.x < high.x and low.y < camera.location.y < high.y and camera.location.z < high.z
    for obj in bpy.data.objects:
        if obj.type == 'MESH' and kind_of(obj) == 'ceiling':
            # Light passes through the ceiling; it is only seen from inside the room.
            obj.visible_shadow = False
            obj.visible_camera = inside

    sky = None
    if args.staging == 'on':
        glossy_floor()
        if rectangular and not openings:
            skirting(low, high)
        rug(items, low, high)
        if rectangular and 'window' not in openings:
            sky = window(camera.location, low, high)
        if sky:
            emission = sky.data.materials[0].node_tree.nodes[sky['sky_emission']]
            emission.inputs['Strength'].default_value = TIMES[args.time]['pane']
        if items and args.camera == 'catalogue':
            camera_data.dof.use_dof = True
            camera_data.dof.focus_distance = max(0.5, (sum((c for o in items for c in corners(o)), Vector()) / (8 * len(items)) - camera.location).length)
            camera_data.dof.aperture_fstop = 5.6
        bpy.context.view_layer.update()

    build_world(args.time)
    add_daylight(args.time, low, high, camera.location, window_light=not sky)
    add_lamps(args.lamps, low, high, items)

    scene.render.engine = 'CYCLES'
    cycles = scene.cycles
    cycles.samples = args.samples
    cycles.use_denoising = True
    cycles.denoiser = 'OPENIMAGEDENOISE'
    cycles.device = 'CPU'
    prefs = bpy.context.preferences.addons.get('cycles')
    if prefs is not None:
        for kind in ('OPTIX', 'CUDA'):
            try:
                prefs.preferences.compute_device_type = kind
                prefs.preferences.get_devices()
                if any(d.type == kind for d in prefs.preferences.devices):
                    for device in prefs.preferences.devices:
                        device.use = device.type == kind
                    cycles.device = 'GPU'
                    break
            except Exception:
                continue
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Punchy'
    scene.view_settings.exposure = TIMES[args.time]['exposure']
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = args.out
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    main(sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else sys.argv[1:])

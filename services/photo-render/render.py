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
    'morning': dict(elevation=14, rotation=100, sun=(1.0, 0.82, 0.62), sun_power=2.0, sky=0.22, window=240, exposure=-0.3),
    'midday': dict(elevation=55, rotation=210, sun=(1.0, 0.97, 0.92), sun_power=3.0, sky=0.4, window=420, exposure=-1.1),
    'evening': dict(elevation=6, rotation=255, sun=(1.0, 0.55, 0.28), sun_power=2.0, sky=0.07, window=140, exposure=-0.2),
    'overcast': dict(elevation=70, rotation=210, sun=None, sun_power=0.0, sky=0.55, window=300, exposure=-0.5),
    'night': dict(elevation=-20, rotation=210, sun=None, sun_power=0.0, sky=0.01, window=0, exposure=0.4),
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
    floor, items = [], []
    top = None
    for obj in bpy.data.objects:
        if obj.type != 'MESH' or not obj.data.polygons:
            continue
        kind = kind_of(obj)
        if kind in ('slab', 'zone'):
            floor += corners(obj)
        elif kind == 'ceiling':
            top = corners(obj)[0].z
        elif kind == 'wall' and top is None:
            top = max(c.z for c in corners(obj))
        elif kind == 'item':
            items.append(obj)
    everything = [c for o in bpy.data.objects if o.type == 'MESH' for c in corners(o)]
    box = floor or everything
    low = Vector((min(c.x for c in box), min(c.y for c in box), 0.0))
    high = Vector((max(c.x for c in box), max(c.y for c in box), top or 2.5))
    # Slab edges poke a little past the walls; pull the usable room in.
    return low, high, items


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


def add_daylight(time, low, high, camera_position):
    preset = TIMES[time]
    if preset['sun']:
        sun = bpy.data.lights.new('sun', 'SUN')
        sun.energy = preset['sun_power']
        sun.color = preset['sun']
        sun.angle = math.radians(1.5)
        obj = bpy.data.objects.new('sun', sun)
        obj.rotation_euler = (math.radians(90 - preset['elevation']), 0, math.radians(preset['rotation']))
        bpy.context.scene.collection.objects.link(obj)
    if preset['window'] <= 0:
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
    low, high, items = measure_room()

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

    build_world(args.time)
    add_daylight(args.time, low, high, camera.location)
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

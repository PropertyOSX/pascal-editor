"""Renders the brochure showroom: a styled room with neutral grey walls, plus a black-and-white picture of where the walls are.

Needs the Poly Haven assets from fetch_assets.py (models, one floor texture, one sky). Run with the bpy build used by the photo render service:
  python showroom.py --out-dir out [--width 1600 --height 900 --samples 128]
The browser multiplies the wall pixels by the chosen paint colour, so the shading, shadows and texture stay as rendered.
"""
import argparse
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'photo-render'))
import render  # noqa: E402
import cad3ds  # noqa: E402

WIDTH_M, DEPTH_M, HEIGHT_M = 6.2, 5.2, 2.9
WALL_ALBEDO = 0.6


def material(name, color, roughness=0.5, **inputs):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = (*color, 1.0)
    shader.inputs['Roughness'].default_value = roughness
    for key, value in inputs.items():
        shader.inputs[key.replace('_', ' ')].default_value = value
    return mat


def box(name, low, high, mat, index=0):
    bpy.ops.mesh.primitive_cube_add()
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = tuple((h - l) / 2 for l, h in zip(low, high))
    obj.location = tuple((h + l) / 2 for l, h in zip(low, high))
    obj.data.materials.append(mat)
    obj.pass_index = index
    return obj


ASSETS = os.environ.get('SHOWROOM_ASSETS', '/tmp/ph')
SUPPLIER = os.environ.get('SHOWROOM_SUPPLIER', '/tmp/supplier')


def load(name):
    """A Poly Haven model (CC0) from the assets folder, gathered under one empty so it can be placed as a piece."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ASSETS, 'models', name, name + '.gltf'))
    new = [o for o in bpy.data.objects if o not in before]
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    for obj in new:
        if obj.parent is None:
            obj.parent = root
    bpy.context.view_layer.update()
    return root


def image_node(nodes, path, colourspace='sRGB'):
    node = nodes.new('ShaderNodeTexImage')
    node.image = bpy.data.images.load(path)
    node.image.colorspace_settings.name = colourspace
    return node


def parquet(name, scale):
    """A scanned floor from Poly Haven textures (CC0)."""
    folder = os.path.join(ASSETS, 'tex', name)
    mat = bpy.data.materials.new('floor')
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = nodes['Principled BSDF']
    coords = nodes.new('ShaderNodeTexCoord')
    mapping = nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = (scale, scale, scale)
    diffuse = image_node(nodes, os.path.join(folder, 'Diffuse.jpg'))
    rough = image_node(nodes, os.path.join(folder, 'Rough.jpg'), 'Non-Color')
    normal = image_node(nodes, os.path.join(folder, 'nor_gl.jpg'), 'Non-Color')
    normal_map = nodes.new('ShaderNodeNormalMap')
    links.new(coords.outputs['UV'], mapping.inputs['Vector'])
    for texture in (diffuse, rough, normal):
        links.new(mapping.outputs['Vector'], texture.inputs['Vector'])
    links.new(diffuse.outputs['Color'], shader.inputs['Base Color'])
    links.new(rough.outputs['Color'], shader.inputs['Roughness'])
    links.new(normal.outputs['Color'], normal_map.inputs['Color'])
    links.new(normal_map.outputs['Normal'], shader.inputs['Normal'])
    return mat


def floor_plane(low, high, mat):
    bpy.ops.mesh.primitive_plane_add()
    obj = bpy.context.active_object
    obj.name = 'floor'
    obj.scale = ((high[0] - low[0]) / 2, (high[1] - low[1]) / 2, 1)
    obj.location = ((high[0] + low[0]) / 2, (high[1] + low[1]) / 2, 0)
    obj.data.materials.append(mat)
    return obj


def fabric(name, color, roughness=0.95, bump=0.25):
    mat = material(name, color, roughness)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    noise = nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 900.0
    noise.inputs['Detail'].default_value = 3.0
    node = nodes.new('ShaderNodeBump')
    node.inputs['Strength'].default_value = bump
    node.inputs['Distance'].default_value = 0.002
    coords = nodes.new('ShaderNodeTexCoord')
    links.new(coords.outputs['Object'], noise.inputs['Vector'])
    links.new(noise.outputs['Fac'], node.inputs['Height'])
    links.new(node.outputs['Normal'], nodes['Principled BSDF'].inputs['Normal'])
    return mat


def recover(root, mat, only=None):
    """Re-covers a piece in a lighter fabric (the library's sofas are dark leather)."""
    for obj in bpy.data.objects:
        if obj.type != 'MESH' or not obj.parent or obj.parent is not root:
            continue
        for slot in obj.material_slots:
            if slot.material and (only is None or only in slot.material.name):
                slot.material = mat


def place(root, x, y, turn, z=0.0, scale=1.0):
    root.location = (x, y, z)
    root.rotation_euler = (0, 0, math.radians(turn))
    root.scale = (scale,) * 3


def window_wall(x0, depth, height, wall, index):
    """The left wall with a real opening, so the sky outside lights the room."""
    sill, head, y0, y1 = 0.85, 2.25, 1.0, 3.6
    t = 0.14
    parts = [
        ((x0 - t, 0, 0), (x0, y0, height)),
        ((x0 - t, y1, 0), (x0, depth, height)),
        ((x0 - t, y0, 0), (x0, y1, sill)),
        ((x0 - t, y0, head), (x0, y1, height)),
    ]
    for i, (low, high) in enumerate(parts):
        box(f'left_{i}', low, high, wall, index)
    frame = material('frame', (0.92, 0.92, 0.9), 0.35)
    f = 0.06
    box('frame_bottom', (x0 - 0.08, y0, sill - 0.04), (x0 + 0.1, y1, sill + 0.02), frame)
    box('frame_top', (x0 - 0.08, y0, head - 0.02), (x0 + 0.04, y1, head + 0.03), frame)
    box('frame_a', (x0 - 0.06, y0, sill), (x0 + 0.03, y0 + f, head), frame)
    box('frame_b', (x0 - 0.06, y1 - f, sill), (x0 + 0.03, y1, head), frame)
    box('frame_mid', (x0 - 0.05, (y0 + y1) / 2 - f / 2, sill), (x0 + 0.03, (y0 + y1) / 2 + f / 2, head), frame)
    return y0, y1


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument('--out-dir', required=True)
    parser.add_argument('--width', type=int, default=1600)
    parser.add_argument('--height', type=int, default=900)
    parser.add_argument('--samples', type=int, default=128)
    parser.add_argument('--hdri', default='kloofendal_43d_clear_puresky_2k.hdr')
    parser.add_argument('--sky-strength', type=float, default=3.0)
    parser.add_argument('--exposure', type=float, default=0.55)
    parser.add_argument('--sun-turn', type=float, default=200.0)
    args = parser.parse_args(argv)
    os.makedirs(args.out_dir, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)

    W, D, H = 6.0, 5.2, 2.8
    cx = W / 2
    wall = material('wall', (WALL_ALBEDO,) * 3, 0.9)
    ceiling = material('ceiling', (0.85, 0.85, 0.85), 0.9)
    trim = material('trim', (0.92, 0.92, 0.9), 0.4)
    t = 0.14
    floor_plane((0, 0), (W, D), parquet('herringbone_parquet', 2.2))
    box('back', (-t, D, 0), (W + t, D + t, H), wall, 1)
    box('right', (W, 0, 0), (W + t, D, H), wall, 1)
    box('ceiling', (-t, 0, H), (W + t, D, H + t), ceiling)
    window_wall(0.0, D, H, wall, 1)
    box('skirt_back', (0, D - 0.02, 0), (W, D, 0.12), trim)
    box('skirt_right', (W - 0.02, 0, 0), (W, D, 0.12), trim)

    box('rug', (cx - 1.9, 1.5, 0.0), (cx + 1.5, 4.5, 0.014), fabric('rug', (0.42, 0.37, 0.3)))

    linen = fabric('linen', (0.55, 0.5, 0.42), 0.95, 0.35)
    sage = fabric('sage', (0.3, 0.36, 0.28), 0.95, 0.35)
    sofa = load('sofa_02')
    recover(sofa, linen)
    place(sofa, cx, D - 0.55, 180)
    walnut = material('walnut', (0.16, 0.085, 0.045), 0.38)
    upholstery = fabric('upholstery', (0.5, 0.46, 0.38), 0.95, 0.4)
    chair = cad3ds.build(os.path.join(SUPPLIER, 'LN-S121_Lunar_Highback_Chair.3DS'), 0.0254, upholstery, walnut, 'lunar_lounge')
    second = cad3ds.build(os.path.join(SUPPLIER, 'MA-S111_Lounge_Chair.3DS'), 0.0254, sage, walnut, 'mandarin_lounge')
    place(second, cx - 1.9, 3.3, 330)
    place(chair, cx + 2.0, 3.4, 25)
    table = cad3ds.build(os.path.join(SUPPLIER, 'LN-T220-800_Lunar_Coffee_Table_S800.3DS'), 0.001, material('top', (0.7, 0.68, 0.64), 0.25), walnut, 'lunar_table')
    place(table, cx - 0.2, 3.0, 0)
    cabinet = load('modern_wooden_cabinet')
    place(cabinet, 1.6, D - 0.3, 180)
    ottoman = load('Ottoman_01')
    recover(ottoman, sage)
    place(ottoman, cx + 0.9, 3.7, 20)
    side = load('side_table_01')
    place(side, cx + 1.7, D - 0.4, 0)
    for name, x, y, z, s in (
        ('potted_plant_01', W - 0.6, D - 0.6, 0, 1.0),
        ('calathea_orbifolia_01', 0.6, 3.9, 0, 1.0),
        ('ceramic_vase_01', cx + 1.7, D - 0.4, 0.6, 1.0),
        ('ceramic_vase_03', 1.6, D - 0.3, 0.9, 1.0),
        ('throw_pillows_01', cx - 0.7, D - 0.5, 0.45, 1.0),
        ('wicker_basket_01', 0.5, 4.4, 0, 1.0),
    ):
        place(load(name), x, y, 0, z, s)
    frame_a = load('hanging_picture_frame_01')
    place(frame_a, cx - 0.3, D - 0.05, 180, 1.45)
    frame_b = load('hanging_picture_frame_02')
    place(frame_b, cx + 0.5, D - 0.05, 180, 1.35)
    lamp = load('modern_ceiling_lamp_01')
    place(lamp, cx, 3.0, 0, H - 0.5)

    render.remove_doubled_faces()

    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = args.width, args.height
    camera_data = bpy.data.cameras.new('showroom')
    camera_data.sensor_fit = 'VERTICAL'
    camera_data.sensor_height = 24.0
    camera_data.lens = render.lens_for_vertical_fov(60)
    camera = bpy.data.objects.new('showroom', camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.location = (W - 0.2, 0.15, 1.2)
    camera.matrix_world = render.look_at(camera.location, Vector((cx - 0.6, D, 1.0)))
    bpy.context.view_layer.update()

    world = bpy.data.worlds.new('world')
    world.use_nodes = True
    wn, wl = world.node_tree.nodes, world.node_tree
    environment = wn.new('ShaderNodeTexEnvironment')
    environment.image = bpy.data.images.load(os.path.join(ASSETS, 'hdri', args.hdri))
    turn = wn.new('ShaderNodeMapping')
    turn.inputs['Rotation'].default_value[2] = math.radians(args.sun_turn)
    coords = wn.new('ShaderNodeTexCoord')
    wl.links.new(coords.outputs['Generated'], turn.inputs['Vector'])
    wl.links.new(turn.outputs['Vector'], environment.inputs['Vector'])
    soften = wn.new('ShaderNodeHueSaturation')
    soften.inputs['Saturation'].default_value = 0.35
    wl.links.new(environment.outputs['Color'], soften.inputs['Color'])
    wl.links.new(soften.outputs['Color'], wn['Background'].inputs['Color'])
    wn['Background'].inputs['Strength'].default_value = args.sky_strength
    scene.world = world

    fill = render.add_light('AREA', Vector((cx - 0.5, 0.6, H - 0.3)), (math.radians(35), 0, 0), (1.0, 0.93, 0.82), 45, size=(3.0, 2.0))
    fill.visible_camera = False

    scene.render.engine = 'CYCLES'
    cycles = scene.cycles
    cycles.device = 'CPU'
    cycles.samples = args.samples
    cycles.use_denoising = True
    cycles.denoiser = 'OPENIMAGEDENOISE'
    cycles.max_bounces = 12
    cycles.sample_clamp_indirect = 10.0
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = args.exposure
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = os.path.join(args.out_dir, 'showroom_base.png')
    bpy.ops.render.render(write_still=True)

    # Mask: walls white, everything else black, no lighting.
    black = bpy.data.materials.new('mask_black')
    white_mat = bpy.data.materials.new('mask_white')
    for mat, value in ((black, 0.0), (white_mat, 1.0)):
        mat.use_nodes = True
        nodes = mat.node_tree.nodes
        nodes.clear()
        emission = nodes.new('ShaderNodeEmission')
        emission.inputs['Color'].default_value = (value, value, value, 1)
        output = nodes.new('ShaderNodeOutputMaterial')
        mat.node_tree.links.new(emission.outputs['Emission'], output.inputs['Surface'])
    for obj in bpy.data.objects:
        if obj.type != 'MESH':
            continue
        target = white_mat if obj.pass_index == 1 else black
        obj.data.materials.clear()
        obj.data.materials.append(target)
    for light in [o for o in bpy.data.objects if o.type == 'LIGHT']:
        bpy.data.objects.remove(light)
    sky = scene.world.node_tree.nodes['Background']
    for link in list(scene.world.node_tree.links):
        scene.world.node_tree.links.remove(link)
    sky.inputs['Color'].default_value = (0, 0, 0, 1)
    cycles.use_denoising = False
    cycles.samples = 16
    scene.render.filepath = os.path.join(args.out_dir, 'showroom_walls.png')
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    main(sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else sys.argv[1:])

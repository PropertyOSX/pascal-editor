"""Renders the brochure showroom: a styled room with neutral grey walls, plus a black-and-white picture of where the walls are.

Run with the bpy build used by the photo render service:
  python showroom.py --furniture room.glb --out-dir out [--width 1600 --height 900 --samples 128]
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


def wood_floor():
    mat = bpy.data.materials.new('floor')
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = nodes['Principled BSDF']
    coords = nodes.new('ShaderNodeTexCoord')
    mapping = nodes.new('ShaderNodeMapping')
    mapping.inputs['Rotation'].default_value[2] = math.radians(90)
    brick = nodes.new('ShaderNodeTexBrick')
    brick.inputs['Scale'].default_value = 6.0
    brick.inputs['Mortar Size'].default_value = 0.004
    brick.inputs['Brick Width'].default_value = 1.6
    brick.inputs['Row Height'].default_value = 0.16
    brick.inputs['Color1'].default_value = (0.36, 0.2, 0.1, 1)
    brick.inputs['Color2'].default_value = (0.3, 0.16, 0.08, 1)
    brick.inputs['Bias'].default_value = 0.0
    grain = nodes.new('ShaderNodeTexNoise')
    grain.inputs['Scale'].default_value = 5.0
    grain.inputs['Detail'].default_value = 8.0
    stretch = nodes.new('ShaderNodeMapping')
    stretch.inputs['Scale'].default_value = (1.0, 24.0, 1.0)
    tint = nodes.new('ShaderNodeMix')
    tint.data_type = 'RGBA'
    tint.blend_type = 'MULTIPLY'
    tint.inputs['Factor'].default_value = 0.55
    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (0.55, 0.5, 0.45, 1)
    ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1)
    bump = nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.12
    links.new(coords.outputs['Object'], mapping.inputs['Vector'])
    links.new(mapping.outputs['Vector'], brick.inputs['Vector'])
    links.new(coords.outputs['Object'], stretch.inputs['Vector'])
    links.new(stretch.outputs['Vector'], grain.inputs['Vector'])
    links.new(grain.outputs['Fac'], ramp.inputs['Fac'])
    links.new(brick.outputs['Color'], tint.inputs['A'])
    links.new(ramp.outputs['Color'], tint.inputs['B'])
    links.new(tint.outputs['Result'], shader.inputs['Base Color'])
    links.new(grain.outputs['Fac'], bump.inputs['Height'])
    links.new(bump.outputs['Normal'], shader.inputs['Normal'])
    shader.inputs['Roughness'].default_value = 0.32
    return mat


def furniture(path):
    """The furniture pieces from a saved room file, keyed by what they are."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    pieces = {}
    for obj in bpy.data.objects:
        if obj in before or obj.type != 'MESH' or render.kind_of(obj) != 'item':
            continue
        root = obj
        while root.parent and render.kind_of(root.parent) == 'item':
            root = root.parent
        names, walker = [obj.name], obj
        while walker is not root and walker.parent:
            walker = walker.parent
            names.append(walker.name)
        label = ' '.join(names).lower()
        for key in ('sofa', 'armchair', 'nightstand', 'console', 'woodentable'):
            if key in label:
                pieces[key] = root
    return pieces


def place(root, x, y, turn):
    root.parent = None
    root.location = (x, y, 0.0)
    root.rotation_euler = (0, 0, math.radians(turn))


def art(low_x, high_x, y, z0, z1):
    frame = material('frame', (0.62, 0.5, 0.25), 0.35, Metallic=0.9)
    canvas = bpy.data.materials.new('canvas')
    canvas.use_nodes = True
    nodes, links = canvas.node_tree.nodes, canvas.node_tree.links
    shader = nodes['Principled BSDF']
    noise = nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 2.2
    noise.inputs['Detail'].default_value = 5.0
    noise.inputs['Distortion'].default_value = 1.2
    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (0.05, 0.12, 0.2, 1)
    ramp.color_ramp.elements[1].color = (0.85, 0.7, 0.45, 1)
    coords = nodes.new('ShaderNodeTexCoord')
    links.new(coords.outputs['Object'], noise.inputs['Vector'])
    links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
    links.new(ramp.outputs['Color'], shader.inputs['Base Color'])
    shader.inputs['Roughness'].default_value = 0.6
    t = 0.05
    box('art_frame', (low_x, y - t, z0), (high_x, y, z1), frame)
    box('art_canvas', (low_x + 0.06, y - t - 0.01, z0 + 0.06), (high_x - 0.06, y - t, z1 - 0.06), canvas)


def lights(camera_position, centre):
    """A large soft key from above the camera, a weaker side fill and a faint ceiling bounce, so no wall is lit at a glancing angle."""
    key_at = Vector((camera_position.x - 0.8, 0.4, HEIGHT_M - 0.35))
    key = render.add_light('AREA', key_at, (centre - key_at).to_track_quat('-Z', 'Y').to_euler(), (1.0, 0.96, 0.9), 150, size=(4.5, 3.0))
    key.visible_camera = False
    fill_at = Vector((0.6, DEPTH_M * 0.45, 2.2))
    fill = render.add_light('AREA', fill_at, (centre - fill_at).to_track_quat('-Z', 'Y').to_euler(), (0.9, 0.94, 1.0), 40, size=(3.0, 3.0))
    fill.visible_camera = False
    top = render.add_light('AREA', Vector((WIDTH_M / 2, DEPTH_M / 2, HEIGHT_M - 0.05)), (math.pi, 0, 0), (1.0, 0.95, 0.88), 18, size=(2.4, 1.6))
    top.visible_camera = False


CX = WIDTH_M / 2


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument('--furniture', required=True)
    parser.add_argument('--out-dir', required=True)
    parser.add_argument('--width', type=int, default=1600)
    parser.add_argument('--height', type=int, default=900)
    parser.add_argument('--samples', type=int, default=128)
    args = parser.parse_args(argv)
    os.makedirs(args.out_dir, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    pieces = furniture(args.furniture)
    for obj in list(bpy.data.objects):
        if obj.type == 'MESH' and render.kind_of(obj) != 'item':
            bpy.data.objects.remove(obj)
    render.remove_doubled_faces()

    wall = material('wall', (WALL_ALBEDO,) * 3, 0.9)
    white = material('ceiling', (0.85, 0.85, 0.85), 0.9)
    t = 0.12
    box('floor', (0, 0, -0.05), (WIDTH_M, DEPTH_M, 0), wood_floor())
    box('back', (-t, DEPTH_M, 0), (WIDTH_M + t, DEPTH_M + t, HEIGHT_M), wall, 1)
    box('left', (-t, 0, 0), (0, DEPTH_M, HEIGHT_M), wall, 1)
    box('right', (WIDTH_M, 0, 0), (WIDTH_M + t, DEPTH_M, HEIGHT_M), wall, 1)
    box('ceiling', (-t, 0, HEIGHT_M), (WIDTH_M + t, DEPTH_M, HEIGHT_M + t), white)
    trim = material('trim', (0.9, 0.9, 0.88), 0.4)
    box('skirt_back', (0, DEPTH_M - 0.02, 0), (WIDTH_M, DEPTH_M, 0.14), trim)
    box('skirt_left', (0, 0, 0), (0.02, DEPTH_M, 0.14), trim)
    box('skirt_right', (WIDTH_M - 0.02, 0, 0), (WIDTH_M, DEPTH_M, 0.14), trim)
    rug = material('rug', (0.5, 0.45, 0.38), 0.95)
    box('rug', (CX - 1.6, 1.9, 0), (CX + 1.6, 4.3, 0.012), rug)
    art(CX - 1.2, CX + 1.2, DEPTH_M - 0.02, 1.3, 2.35)

    layout = {
        'sofa': (CX, DEPTH_M - 0.7, 0),
        'armchair': (CX - 2.1, 3.3, 35),
        'nightstand': (CX + 1.9, DEPTH_M - 0.4, 0),
        'console': (WIDTH_M - 0.4, 2.6, 270),
        'woodentable': (0.45, 2.4, 90),
    }
    for key, (x, y, turn) in layout.items():
        if key in pieces:
            place(pieces[key], x, y, turn)

    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = args.width, args.height
    camera_data = bpy.data.cameras.new('showroom')
    camera_data.sensor_fit = 'VERTICAL'
    camera_data.sensor_height = 24.0
    camera_data.lens = render.lens_for_vertical_fov(58)
    camera = bpy.data.objects.new('showroom', camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.location = (CX + 1.3, 0.3, 1.45)
    camera.matrix_world = render.look_at(camera.location, Vector((CX - 0.4, DEPTH_M, 1.15)))
    bpy.context.view_layer.update()
    lights(camera.location, Vector((CX, DEPTH_M / 2, 0.8)))

    world = bpy.data.worlds.new('world')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.8, 0.85, 0.95, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.08
    scene.world = world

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
    scene.view_settings.exposure = 0.0
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = os.path.join(args.out_dir, 'showroom_base.png')
    bpy.ops.render.render(write_still=True)

    # Mask: walls white, everything else black, no lighting.
    black = bpy.data.materials.new('mask_black')
    black.use_nodes = True
    white_mat = bpy.data.materials.new('mask_white')
    white_mat.use_nodes = True
    for mat, value in ((black, 0.0), (white_mat, 1.0)):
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
    scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (0, 0, 0, 1)
    cycles.use_denoising = False
    cycles.samples = 16
    scene.render.filepath = os.path.join(args.out_dir, 'showroom_walls.png')
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    main(sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else sys.argv[1:])

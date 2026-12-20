"""Draw one Pascal room with Blender Cycles. Run with the `bpy` Python package installed.

    python render.py --glb room.glb --out picture.png --pose '{"position":[..],"quaternion":[..],"fov":50}' \
        --width 1280 --height 720 --samples 96
"""

import argparse
import json
import math
import sys

import bpy
from mathutils import Matrix, Quaternion, Vector

# three.js is Y-up, Blender is Z-up: (x, y, z) -> (x, -z, y).
THREE_TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def camera_matrix(position, quaternion):
    x, y, z, w = quaternion
    rotation = Quaternion((w, x, y, z)).to_matrix().to_4x4()
    return THREE_TO_BLENDER @ Matrix.Translation(Vector(position)) @ rotation


def lens_for_vertical_fov(fov_degrees, sensor_height=24.0):
    return (sensor_height / 2) / math.tan(math.radians(fov_degrees) / 2)


def build_world():
    world = bpy.data.worlds.new('sky')
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    sky = nodes.new('ShaderNodeTexSky')
    sky.sky_type = 'MULTIPLE_SCATTERING'
    sky.sun_elevation = math.radians(38)
    sky.sun_rotation = math.radians(210)
    sky.sun_disc = False
    background = nodes['Background']
    background.inputs['Strength'].default_value = 0.4
    links.new(sky.outputs['Color'], background.inputs['Color'])
    bpy.context.scene.world = world


def add_sun():
    sun = bpy.data.lights.new('sun', 'SUN')
    sun.energy = 2.5
    sun.angle = math.radians(1.5)
    obj = bpy.data.objects.new('sun', sun)
    obj.rotation_euler = (math.radians(52), 0, math.radians(30))
    bpy.context.scene.collection.objects.link(obj)


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument('--glb', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--pose', required=True)
    parser.add_argument('--width', type=int, required=True)
    parser.add_argument('--height', type=int, required=True)
    parser.add_argument('--samples', type=int, default=96)
    args = parser.parse_args(argv)
    pose = json.loads(args.pose)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args.glb)

    scene = bpy.context.scene
    camera_data = bpy.data.cameras.new('photo')
    camera_data.sensor_fit = 'VERTICAL'
    camera_data.sensor_height = 24.0
    camera_data.lens = lens_for_vertical_fov(pose['fov'])
    camera = bpy.data.objects.new('photo', camera_data)
    camera.matrix_world = camera_matrix(pose['position'], pose['quaternion'])
    scene.collection.objects.link(camera)
    scene.camera = camera

    build_world()
    add_sun()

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
    scene.render.resolution_x = args.width
    scene.render.resolution_y = args.height
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'AgX'
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = args.out
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    main(sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else sys.argv[1:])

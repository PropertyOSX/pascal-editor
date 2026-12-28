"""Turn one Pascal room into a photoreal 3D page. Run with `bpy`, numpy, Pillow and opencv installed.

    python walkthrough.py --glb room.glb --out walkthrough.html --samples 96

Cycles works out the light on every surface once and it is saved onto them ("baked"), so the page only has
to show it. Everything the customer chose is kept as it is; the only additions are lights nobody can see.
"""

import argparse
import base64
import ctypes
import io
import json
import math
import os
import sys
import tempfile
import time
from pathlib import Path

import bpy  # first: it provides bmesh and mathutils
import bmesh  # isort: skip
import cv2
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image

from render import corners, kind_of, measure_room, remove_doubled_faces, switch_off_structure_glow

VIEWER = Path(__file__).parent / 'viewer'
LIGHT_RANGE = 8.0  # brightest baked value the page can show
# Lightmap pixels per metre, and limits. The floor has the most: that is where furniture's shadows are read.
DENSITY = {'floor': (115, 1024), 'wall': (64, 640), 'ceiling': (32, 320), 'slope': (64, 640), 'fitting': (130, 768), 'item': (260, 1024)}
SMALLEST = 112
SHELL = ('wall', 'floor', 'ceiling', 'slope')
STANDING = 1.75  # headroom somebody needs to walk about in a loft
MAX_TEXTURE = 2048
TEXTURE_BUDGET = 32e6  # pixels in all; past this a phone may run out of memory, so every picture is halved
EXPOSURE_LEVEL = 0.64
WARM = (1, 0.95, 0.89)
DAYLIGHT = (0.90, 0.95, 1.0)
SUNLIGHT = (1.0, 0.90, 0.76)
SOFT_FLOOR = 0.85  # floors rougher than this are carpet: they do not mirror the room


def report(progress):
    print(f'PROGRESS {progress:.3f}', flush=True)


def shader_of(material):
    if material is None or not material.use_nodes:
        return None
    return next((n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)


def is_glass(material):
    shader = shader_of(material)
    return shader is not None and (
        shader.inputs['Transmission Weight'].default_value > 0.5
        or (not shader.inputs['Alpha'].is_linked and shader.inputs['Alpha'].default_value < 0.6)
    )


def within(x, y, outline):
    inside = False
    for (ax, ay), (bx, by) in zip(outline, [*outline[1:], outline[0]]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            inside = not inside
    return inside


def activate(obj):
    for other in bpy.context.selected_objects:
        other.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def item_root(obj):
    """The furniture piece a mesh belongs to: the topmost parent still marked as an item."""
    root, parent = obj, obj.parent
    while parent is not None and kind_of(parent) == 'item':
        root, parent = parent, parent.parent
    return root


def flatten(objects, name, offset):
    """Join meshes into one object in room coordinates."""
    made = []
    for obj in objects:
        data = obj.data.copy()
        data.transform(offset @ obj.matrix_world)
        if obj.matrix_world.determinant() < 0:
            data.flip_normals()
        layers = data.uv_layers
        if not layers:
            layers.new(name='UVMap')
        layers[0].name = 'UVMap'
        while len(layers) > 1:
            layers.remove(layers[-1])
        copy = bpy.data.objects.new(name, data)
        bpy.context.scene.collection.objects.link(copy)
        made.append(copy)
    for other in bpy.context.selected_objects:
        other.select_set(False)
    for copy in made:
        copy.select_set(True)
    bpy.context.view_layer.objects.active = made[0]
    if len(made) > 1:
        bpy.ops.object.join()
    made[0].name = name
    return made[0]


def weld(obj):
    """Loose triangles would each get their own scrap of light and look speckled."""
    activate(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=0.00005, use_sharp_edge_from_normals=True)
    bpy.ops.object.mode_set(mode='OBJECT')


def take_faces(obj, chosen, name):
    """Move the faces `chosen(face)` picks into a new object. Returns it, or None."""
    source = bmesh.new()
    source.from_mesh(obj.data)
    picked = [f for f in source.faces if chosen(f)]
    if not picked:
        source.free()
        return None
    indices = {f.index for f in picked}
    data = obj.data.copy()
    copy = bmesh.new()
    copy.from_mesh(data)
    bmesh.ops.delete(copy, geom=[f for f in copy.faces if f.index not in indices], context='FACES')
    copy.to_mesh(data)
    copy.free()
    bmesh.ops.delete(source, geom=picked, context='FACES')
    source.to_mesh(obj.data)
    source.free()
    part = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(part)
    return part


def node_of(obj):
    """The Pascal node a mesh belongs to."""
    while obj is not None and not obj.get('kind'):
        obj = obj.parent
    return obj


def wall_facing(obj, inside):
    """The wall's inward direction, taken from its largest upright side, and its inner plane.

    `inside(x, y)` says whether there is floor there: in an L, or beside a chimney breast, the room is not
    always towards its middle."""
    sides = {}
    for face in obj.data.polygons:
        if abs(face.normal.z) > 0.1:
            continue
        key = (round(face.normal.x, 2), round(face.normal.y, 2))
        sides[key] = sides.get(key, 0) + face.area
    if not sides:
        return None
    axis = Vector((*max(sides, key=sides.get), 0)).normalized()
    points = [v.co for v in obj.data.vertices]
    along = Vector((-axis.y, axis.x, 0))
    middle = along * (min(p.dot(along) for p in points) + max(p.dot(along) for p in points)) / 2
    planes = {way: max(p.dot(axis * way) for p in points) for way in (1, -1)}
    floors = {way: inside(*(middle + axis * way * (plane + 0.12)).xy) for way, plane in planes.items()}
    if floors[1] == floors[-1]:
        # Not known from the floor: towards the middle of the room.
        way = 1 if -planes[1] + planes[-1] > 0 else -1
    else:
        way = 1 if floors[1] else -1
    return axis * way, planes[way]


class Room:
    """The customer's room, regrouped into the pieces the page needs, centred on the origin."""

    def __init__(self, glb):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=glb)
        remove_doubled_faces()
        switch_off_structure_glow()
        bpy.context.view_layer.update()
        low, high, _, _, _ = measure_room()
        floors = [o for o in bpy.data.objects if o.type == 'MESH' and o.data.polygons and kind_of(o) in ('slab', 'zone')]
        rooms = [o for o in floors if o.name.startswith('room:')] or [o for o in floors if o.name.startswith('surface')] or floors
        level = max((c.z for o in rooms for c in corners(o)), default=0.0)
        self.width, self.depth, self.height = high.x - low.x, high.y - low.y, high.z - level
        offset = Matrix.Translation((-(low.x + high.x) / 2, -(low.y + high.y) / 2, -level))
        sources = [o for o in bpy.data.objects if o.type == 'MESH' and o.data.polygons]
        self.baked, self.plain, self.glass, self.walls, self.boxes = {}, [], [], [], []
        self.roof, self.roof_glass = [], {}
        roof = [o for o in sources if kind_of(o) == 'block']
        sources = [o for o in sources if o not in roof]

        groups = {'floor': rooms, 'ceiling': [o for o in sources if kind_of(o) == 'ceiling']}
        for key, objects in groups.items():
            if objects:
                self.baked[key] = flatten(objects, key, offset)
        if 'ceiling' not in self.baked and not roof:
            self.baked['ceiling'] = self._lid()

        walls = [(f'wall{i}', flatten([o], f'wall{i}', offset)) for i, o in enumerate(o for o in sources if kind_of(o) == 'wall')]
        self._measure_walls(walls)
        self._trim_to_walls([obj for _, obj in walls])
        self._keep_facing('floor', 1)
        self._keep_facing('ceiling', -1)
        for key, obj in walls:
            self._add_wall(key, obj)
        self._add_roof(roof, offset)
        fittings = {}
        for obj in sources:
            if kind_of(obj) in ('door', 'window'):
                middle = offset @ (sum(corners(obj), Vector()) / 8)
                fittings.setdefault(self._nearest_wall(middle), []).append(obj)
        for i, (wall, objects) in enumerate(fittings.items()):
            self._add_piece(f'fitting{i}', flatten(objects, f'fitting{i}', offset), wall, window=True)

        pieces = {}
        structural = ('slab', 'zone', 'ceiling', 'wall', 'door', 'window', 'site', 'level', 'building', None)
        for obj in sources:
            kind = kind_of(obj)
            if kind == 'item':
                pieces.setdefault(item_root(obj).name, []).append(obj)
            elif kind not in structural:
                pieces.setdefault(f'{kind}:{(obj.parent or obj).name}', []).append(obj)
        for i, objects in enumerate(pieces.values()):
            piece = flatten(objects, f'item{i}', offset)
            box = [Vector(c) for c in piece.bound_box]
            self.boxes.append((min(c.x for c in box), min(c.y for c in box), max(c.x for c in box), max(c.y for c in box), min(c.z for c in box), max(c.z for c in box)))
            self._add_piece(f'item{i}', piece, None, window=False)

        keep = {*self.baked.values(), *self.plain, *(g for g, _ in self.glass)}
        for obj in list(bpy.data.objects):
            if obj not in keep:
                bpy.data.objects.remove(obj)

    def _add_roof(self, objects, offset):
        """Slopes, dormers and the windows in them. Each is seen only from under its own slope."""
        parts = {}
        for obj in objects:
            node = node_of(obj)
            parts.setdefault((not str(node.get('label', '')).startswith('Slope'), node.name), []).append(obj)
        for i, ((inset, _), meshes) in enumerate(sorted(parts.items(), key=lambda one: one[0])):
            names = []
            panes = [o for o in meshes if o.get('slotId') == 'pane']
            trims = [o for o in meshes if o.get('slotId') == 'trim']
            shell = [o for o in meshes if o not in panes and o not in trims]
            middle = offset @ (sum((sum(corners(o), Vector()) / 8 for o in meshes), Vector()) / len(meshes))
            if shell:
                piece = flatten(shell, f'slope{i}', offset)
                self.baked[f'slope{i}'] = piece
                names.append(piece.name)
                if not inset:
                    face = max(piece.data.polygons, key=lambda f: f.area)
                    self.roof.append({'n': face.normal.copy(), 'at': piece.data.vertices[face.vertices[0]].co.copy(), 'o': names})
                weld(piece)
            slope = min(self.roof, key=lambda one: abs((middle - one['at']).dot(one['n']))) if self.roof else None
            if trims:
                piece = flatten(trims, f'fitting{900 + i}', offset)
                self.baked[piece.name] = piece
                names.append(piece.name)
            if panes:
                piece = flatten(panes, f'glass_roof{i}', offset)
                inward = piece.data.polygons[0].normal.copy()
                across = Vector((-inward.y, inward.x, 0)).normalized()
                self.glass.append((piece, True))
                self.roof_glass[piece.name] = (inward, across)
                names.append(piece.name)
            if inset and slope:
                slope['o'] += names

    def ceiling_over(self, x, y):
        """The height of the ceiling over a place on the floor."""
        return min([self.height, *(one['at'].z - ((x - one['at'].x) * one['n'].x + (y - one['at'].y) * one['n'].y) / one['n'].z for one in self.roof)])

    def under(self, box, need):
        """The part of a box on the floor with this much height over it, or None. Slopes run square to the walls, so it is a box too."""
        (a, c, b, e), steps = box, 40
        spots = [(a + (b - a) * i / steps, c + (e - c) * j / steps) for i in range(steps + 1) for j in range(steps + 1)]
        free = [p for p in spots if self.ceiling_over(*p) >= need - 0.001]
        if not free:
            return None
        low, high = [min(p[k] for p in free) for k in (0, 1)], [max(p[k] for p in free) for k in (0, 1)]
        return (*low, *high) if high[0] - low[0] > 0.05 and high[1] - low[1] > 0.05 else None

    def _measure_walls(self, walls):
        """Which way each wall faces and the space it fills, then the clear room between them, as a grid of boxes."""
        floor = self.baked.get('floor')
        flat = [
            [tuple(floor.data.vertices[v].co.xy) for v in face.vertices]
            for face in (floor.data.polygons if floor else ()) if abs(face.normal.z) > 0.5
        ]

        def on_floor(x, y):
            return any(within(x, y, face) for face in flat)

        self.facing, self.solid = {}, {}
        for key, obj in walls:
            found = wall_facing(obj, on_floor)
            if found is None:
                continue
            inward, plane = found
            along = Vector((-inward.y, inward.x, 0))
            ends = [v.co.dot(along) for v in obj.data.vertices]
            self.facing[key] = found
            self.solid[key] = (inward, min(v.co.dot(inward) for v in obj.data.vertices), plane, along, min(ends), max(ends))

        w, d = self.width / 2, self.depth / 2
        self.lines = []
        for axis, edge in ((0, w), (1, d)):
            planes = {-edge, edge}
            for inward, plane in self.facing.values():
                if abs(inward[axis]) > 0.999:
                    planes.add(plane * (1 if inward[axis] > 0 else -1))
            kept = []
            for value in sorted(p for p in planes if abs(p) <= edge + 0.001):
                if not kept or value - kept[-1] > 0.002:
                    kept.append(value)
            self.lines.append(kept)
        xs, ys = self.lines
        self.cells = [
            (a, c, b, e) for a, b in zip(xs, xs[1:]) for c, e in zip(ys, ys[1:])
            if on_floor((a + b) / 2, (c + e) / 2) and not self._in_wall((a + b) / 2, (c + e) / 2)
        ] or [(-w, -d, w, d)]
        self.area = sum((b - a) * (e - c) for a, c, b, e in self.cells)

    def _in_wall(self, x, y, but=None):
        point = Vector((x, y, 0))
        return any(
            low + 0.001 < point.dot(inward) < plane - 0.001 and first < point.dot(along) < last
            for key, (inward, low, plane, along, first, last) in self.solid.items() if key != but
        )

    def clear(self, x, y, margin=0.0):
        """Whether a spot is in the room, that far from every wall."""
        return all(
            any(a <= x + dx <= b and c <= y + dy <= e for a, c, b, e in self.cells)
            for dx in ((-margin, margin) if margin else (0,)) for dy in ((-margin, margin) if margin else (0,))
        )

    def parts(self):
        """The room as a few big boxes, largest first: all of it when it is a plain rectangle."""
        xs, ys = self.lines
        left, found = set(self.cells), []
        while left:
            best, size = None, 0.0
            for i, a in enumerate(xs):
                for b in xs[i + 1:]:
                    for k, c in enumerate(ys):
                        for e in ys[k + 1:]:
                            if (b - a) * (e - c) <= size:
                                continue
                            inner = [cell for cell in left if cell[0] >= a - 0.001 and cell[2] <= b + 0.001 and cell[1] >= c - 0.001 and cell[3] <= e + 0.001]
                            if abs(sum((q[2] - q[0]) * (q[3] - q[1]) for q in inner) - (b - a) * (e - c)) < 0.001:
                                best, size = (a, c, b, e), (b - a) * (e - c)
            if best is None:
                break
            found.append(best)
            left = {cell for cell in left if not (cell[0] >= best[0] - 0.001 and cell[2] <= best[2] + 0.001 and cell[1] >= best[1] - 0.001 and cell[3] <= best[3] + 0.001)}
        return found or [(-self.width / 2, -self.depth / 2, self.width / 2, self.depth / 2)]

    def _trim_to_walls(self, walls):
        """Walls run past the corners, the ceiling over the walls and the floor into doorways. Those ends are never lit, so cut there."""
        flat = (self.baked.get('floor'), self.baked.get('ceiling'))
        for obj in (*walls, *flat):
            if obj is None:
                continue
            mesh = bmesh.new()
            mesh.from_mesh(obj.data)
            for axis in (0, 1):
                normal = Vector((1 - axis, axis, 0))
                for at in self.lines[axis]:
                    bmesh.ops.bisect_plane(mesh, geom=[*mesh.verts, *mesh.edges, *mesh.faces], plane_co=normal * at, plane_no=normal, dist=0.0005)
            if obj in flat:
                outside = [f for f in mesh.faces if not self.clear(*f.calc_center_median().xy)]
                bmesh.ops.delete(mesh, geom=outside, context='FACES')
            mesh.to_mesh(obj.data)
            mesh.free()

    def _lid(self):
        w, d, h = self.width / 2, self.depth / 2, self.height
        data = bpy.data.meshes.new('ceiling')
        data.from_pydata([(-w, d, h), (w, d, h), (w, -d, h), (-w, -d, h)], [], [(0, 1, 2, 3)])
        material = bpy.data.materials.new('ceiling')
        material.use_nodes = True
        shader_of(material).inputs['Base Color'].default_value = (0.88, 0.87, 0.85, 1)
        data.materials.append(material)
        data.uv_layers.new(name='UVMap')
        obj = bpy.data.objects.new('ceiling', data)
        bpy.context.scene.collection.objects.link(obj)
        return obj

    def _keep_facing(self, key, up):
        """Only the side people see, turned towards them."""
        obj = self.baked.get(key)
        if obj is None:
            return
        mesh = bmesh.new()
        mesh.from_mesh(obj.data)
        bmesh.ops.delete(mesh, geom=[f for f in mesh.faces if abs(f.normal.z) < 0.5], context='FACES')
        bmesh.ops.reverse_faces(mesh, faces=[f for f in mesh.faces if f.normal.z * up < 0])
        mesh.to_mesh(obj.data)
        mesh.free()
        weld(obj)

    def _add_wall(self, key, obj):
        facing = self.facing.get(key)
        if facing is None:
            self.plain.append(obj)
            return
        inward, plane = facing
        weld(obj)
        top = max(v.co.z for v in obj.data.vertices)
        # The outside and the top of a wall get no light from the room: the page paints them plain.
        outside = min(v.co.dot(inward) for v in obj.data.vertices)
        rim = take_faces(
            obj,
            lambda f: (f.normal.z > 0.9 and f.calc_center_median().z > top - 0.01)
            or (f.normal.dot(inward) < -0.9 and abs(f.calc_center_median().dot(inward) - outside) < 0.01)
            # Past a corner a face looks into the next wall, not into the room.
            or (f.normal.dot(inward) > 0.9 and abs(f.calc_center_median().dot(inward) - plane) < 0.01 and not self.clear(*(f.calc_center_median() + inward * 0.004).xy))
            or 0.1 < abs(f.normal.dot(inward)) < 0.9  # the slanted end where two walls join
            or 0.05 < f.normal.z < 0.95  # the top of a gable, under the roof
            or (f.normal.dot(inward) <= 0.9 and self._in_wall(*(f.calc_center_median() - f.normal * 0.004).xy, but=key))
            or (abs(f.normal.dot(inward)) < 0.1 and abs(f.normal.z) < 0.1 and self._at_end(f, obj, inward)),
            f'rim_{key}',
        )
        along = Vector((-inward.y, inward.x, 0))
        reach = [v.co.dot(along) for v in obj.data.vertices] or [0]
        names = []
        if rim:
            self.plain.append(rim)
            names.append(rim.name)
        if obj.data.polygons:
            self.baked[key] = obj
            names.append(key)
        self.walls.append({'n': [inward.x, -inward.y], 'p': plane, 'o': names, 'axis': inward, 'span': (min(reach), max(reach))})

    @staticmethod
    def _at_end(face, obj, inward):
        along = Vector((-inward.y, inward.x, 0))
        spots = [v.co.dot(along) for v in obj.data.vertices]
        here = face.calc_center_median().dot(along)
        return here < min(spots) + 0.01 or here > max(spots) - 0.01

    def _nearest_wall(self, point):
        if not self.walls:
            return None

        def far(wall):
            along = Vector((-wall['axis'].y, wall['axis'].x, 0))
            beyond = max(wall['span'][0] - point.dot(along), point.dot(along) - wall['span'][1], 0)
            return abs(point.dot(wall['axis']) - wall['p']) + beyond

        return min(range(len(self.walls)), key=lambda i: far(self.walls[i]))

    def _add_piece(self, key, obj, wall, window):
        names = [key]
        glassy = [i for i, slot in enumerate(obj.material_slots) if is_glass(slot.material)]
        if glassy:
            pane = take_faces(obj, lambda f: f.material_index in glassy, f'glass_{key}')
            if pane:
                self.glass.append((pane, window))
                names.append(pane.name)
        if obj.data.polygons:
            weld(obj)
            self.baked[key] = obj
        if wall is not None:
            self.walls[wall]['o'] += names

    def walkable(self):
        """The clear floor with headroom, or all of it when nobody could stand up straight anywhere."""
        if not self.roof:
            return self.cells
        return [free for cell in self.cells if (free := self.under(cell, STANDING))] or self.cells

    def standing_spot(self):
        """Where 'Step inside' puts people: clear of furniture, with the most room in front of them."""
        w, d = self.width / 2, self.depth / 2
        solid = [b for b in self.boxes if b[4] < 1.7 and b[5] > 0.15]
        middle = Vector((sum((b[0] + b[2]) / 2 for b in solid) / len(solid), sum((b[1] + b[3]) / 2 for b in solid) / len(solid))) if solid else Vector((0, 0))
        best, score = (0.0, 0.0), -1.0
        steps = 12
        for i in range(steps + 1):
            for j in range(steps + 1):
                x, y = (-w + 0.45) + (2 * w - 0.9) * i / steps, (-d + 0.45) + (2 * d - 0.9) * j / steps
                if not self.clear(x, y, 0.35) or (self.roof and self.ceiling_over(x, y) < STANDING) or any(b[0] - 0.3 < x < b[2] + 0.3 and b[1] - 0.3 < y < b[3] + 0.3 for b in solid):
                    continue
                reach = math.hypot(x - middle.x, y - middle.y)
                if reach > score:
                    best, score = (x, y), reach
        return [best[0], -best[1]], [middle.x, -middle.y]


def add_area(name, place, target, size, watts, color, spread=180):
    light = bpy.data.lights.new(name, 'AREA')
    light.shape = 'RECTANGLE'
    light.size, light.size_y = size
    light.energy, light.color, light.spread = watts, color, math.radians(spread)
    obj = bpy.data.objects.new(name, light)
    obj.location = place
    obj.rotation_euler = (Vector(target) - Vector(place)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(obj)
    return obj


def windows_of(room):
    """Each real window: its middle, the way into the room, its width and height."""
    found = []
    for pane, window in room.glass:
        if not window:
            continue
        points = [v.co for v in pane.data.vertices]
        middle = sum(points, Vector()) / len(points)
        if pane.name in room.roof_glass:
            inward, along = room.roof_glass[pane.name]
        else:
            index = room._nearest_wall(middle)
            if index is None:
                continue
            inward = room.walls[index]['axis']
            along = Vector((-inward.y, inward.x, 0))
        wide = max(p.dot(along) for p in points) - min(p.dot(along) for p in points)
        rise = inward.cross(along)
        tall = max(p.dot(rise) for p in points) - min(p.dot(rise) for p in points)
        if wide * tall > 0.05:
            found.append((middle, inward, along, wide, tall))
    return found


def add_sun(room, windows):
    """Low sun through the biggest window, slanting towards the longer side of the room."""
    middle, inward, along, _, _ = max(windows, key=lambda one: one[3] * one[4])
    side = 1 if middle.dot(along) < 0 else -1
    inward = Vector((inward.x, inward.y, 0)).normalized()
    heading = (inward * math.cos(math.radians(38)) + along * side * math.sin(math.radians(38))).normalized()
    direction = heading * math.cos(math.radians(36)) - Vector((0, 0, math.sin(math.radians(36))))
    light = bpy.data.lights.new('sun', 'SUN')
    light.energy, light.color, light.angle = 7.0, SUNLIGHT, math.radians(1.2)
    obj = bpy.data.objects.new('sun', light)
    obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(obj)


def light_room(room):
    """Designed lighting. With a window, daylight and a little sun lead and the lamps only fill; without one, the lamps do it all."""
    h = room.height
    windows = windows_of(room)
    glazing = sum(one[3] * one[4] for one in windows) / room.area
    lamps = 1.0 if not windows else max(0.35, 0.75 - 4 * glazing)
    room.light_from = Vector((0, 0, 1))
    if windows:
        add_sun(room, windows)
        biggest = max(windows, key=lambda one: one[3] * one[4])
        room.light_from = (-biggest[1] * 0.8 + Vector((0, 0, 0.6))).normalized()
    # Each part of an L gets lamps of its own, or its far end would be dark.
    for part, (low_x, low_y, high_x, high_y) in enumerate(room.parts()):
        w, d = (high_x - low_x) / 2, (high_y - low_y) / 2
        if part and 4 * w * d < 1:
            continue
        area = 4 * w * d / 22.0
        # Under a roof the lamps hang where there is height for them.
        box, h = (low_x, low_y, high_x, high_y), room.height
        while room.roof and h > room.height * 0.6:
            free = room.under(box, h)
            if free and (free[2] - free[0]) * (free[3] - free[1]) > w * d:
                low_x, low_y, high_x, high_y = free
                w, d = (high_x - low_x) / 2, (high_y - low_y) / 2
                break
            h -= room.height * 0.08
        cx, cy = (low_x + high_x) / 2, (low_y + high_y) / 2
        add_area(f'fill{part}', (cx, cy, h - 0.03), (cx, cy, 0), (w * 1.4, d * 1.4), 42 * area * lamps, (1, 0.98, 0.95))
        # Lamplight thrown on the ceiling, or it would hang over the room as a dark lid.
        add_area(f'up{part}', (cx, cy, h * 0.62), (cx, cy, h), (w * 1.2, d * 1.2), 26 * area * lamps, (1, 0.98, 0.95))
        spots = max(1, round(area))
        for i in range(spots):
            # Bigger rooms get more main lights along their longer side.
            shift = (i + 0.5) / spots * 2 - 1
            x, y = (-w * 0.52, -d * 0.6) if spots == 1 else ((w * shift * 0.8, -d * 0.6) if w > d else (-w * 0.52, d * shift * 0.8))
            add_area(f'key{part}{i}', (cx + x, cy + y, h * 0.86), (cx + x * -0.5, cy + y * -0.65, 0.25), (0.34, 0.34), 46 * (area if part else max(area, 0.5)) / spots * lamps, WARM, 150)
    for i, wall in enumerate(room.walls):
        inward = wall['axis']
        along = Vector((-inward.y, inward.x, 0))
        reach = wall['span']
        length = reach[1] - reach[0]
        if length < 0.3:
            continue
        near = inward * (wall['p'] + 0.38)
        h = room.height
        if room.roof:
            # Along a gable only as far as the ceiling is high; over a low wall there is no room for one.
            spots = [min(reach) + length * i / 40 for i in range(41)]
            heights = [room.ceiling_over(*(near + along * s).xy) for s in spots]
            h = max(heights)
            tall = [s for s, y in zip(spots, heights) if y > h - 0.02]
            reach, length = (min(tall), max(tall)), max(tall) - min(tall)
            if h < STANDING or length < 0.3:
                continue
        at = near + along * (max(reach) + min(reach)) / 2 + Vector((0, 0, h - 0.03))
        light = add_area(f'wash{i}', at, at - inward * 0.25 - Vector((0, 0, 1)), (0.08, 0.08), 2.4 * length * lamps, WARM, 150)
        turn = Matrix((along, along.cross(-Vector((0, 0, 1))), Vector((0, 0, 1)))).transposed()
        light.rotation_euler = turn.to_euler()
        light.data.size, light.data.size_y = length * 0.86, 0.08
    for i, (middle, inward, _, wide, tall) in enumerate(windows):
        light = add_area(f'day{i}', middle + inward * 0.03, middle + inward + Vector((0, 0, -0.2)), (wide * 0.95, tall * 0.95), 110 * wide * tall, DAYLIGHT, 170)
        light.visible_glossy = False


def surface_layout(obj, shell):
    """Give every face its own place in the lightmap. The model's own layout is used when nothing in it overlaps."""
    data = obj.data
    layer = data.uv_layers.new(name='LM', do_init=False)
    own = False
    if not shell:
        source = data.uv_layers['UVMap'].data
        uv = np.array([s.uv[:] for s in source], 'f8')
        low, span = uv.min(0), max(1e-9, float((uv.max(0) - uv.min(0)).max()))
        grid = 1024
        mask = {1: np.zeros((grid, grid), 'u1'), -1: np.zeros((grid, grid), 'u1')}
        total = 0.0
        flip = {}
        for face in data.polygons:
            pts = (uv[list(face.loop_indices)] - low) / span
            nxt = np.roll(pts, -1, 0)
            signed = float((pts[:, 0] * nxt[:, 1] - nxt[:, 0] * pts[:, 1]).sum() / 2)
            side = 1 if signed >= 0 else -1
            flip[face.index] = side
            total += abs(signed)
            cv2.fillPoly(mask[side], [np.round(pts * (grid - 1)).astype('i4')], 1)
        covered = float(mask[1].sum() + mask[-1].sum()) / grid**2
        own = covered > 0.02 and total <= covered * 1.05
        if own:
            for face in data.polygons:
                for loop in face.loop_indices:
                    layer.data[loop].uv = (uv[loop][0] - low[0] + (3 * span if flip[face.index] < 0 else 0), uv[loop][1] - low[1])
    data.uv_layers.active = layer
    activate(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    if own:
        bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.average_islands_scale()
        bpy.ops.uv.pack_islands(margin=0.004, rotate=True, shape_method='CONCAVE')
    else:
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.006, area_weight=0.0)
    bpy.ops.object.mode_set(mode='OBJECT')
    data.uv_layers['UVMap'].active_render = True
    data.uv_layers.active = data.uv_layers['LM']


def map_size(key, obj, quality):
    area = sum(f.area for f in obj.data.polygons)
    density, high = DENSITY[key.rstrip('0123456789')]
    size = math.sqrt(area) * density * quality
    return int(min(high * quality, max(SMALLEST * quality, size)) // 16 * 16) or 16


def smooth_normals(material):
    """Stitching and grain are finer than the light picture and would only speckle it; the page shades them itself."""
    shader = shader_of(material)
    if shader is None:
        return None
    links = [(link.from_socket, link.to_socket) for link in shader.inputs['Normal'].links]
    for link in list(shader.inputs['Normal'].links):
        material.node_tree.links.remove(link)
    return lambda: [material.node_tree.links.new(a, b) for a, b in links]


def bake(room, samples, quality):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    world = bpy.data.worlds.new('dark')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0, 0, 0, 1)
    scene.world = world
    cycles = scene.cycles
    cycles.device = 'CPU'
    cycles.max_bounces, cycles.diffuse_bounces = 6, 5
    cycles.sample_clamp_indirect = 8
    cycles.caustics_reflective = cycles.caustics_refractive = False
    cycles.use_denoising = False  # it does nothing for baked light; encode() cleans it instead
    cycles.use_adaptive_sampling = False
    scene.render.bake.margin = 6
    scene.render.threads_mode, scene.render.threads = 'FIXED', os.cpu_count() or 1

    jobs, shared = [], set()
    for key, obj in room.baked.items():
        shell = key.startswith(SHELL)
        surface_layout(obj, shell)
        for slot in obj.material_slots:
            # Each piece bakes into its own image, so materials cannot be shared between pieces.
            if slot.material is None:
                slot.material = bpy.data.materials.new('plain')
                slot.material.use_nodes = True
            elif slot.material.name in shared:
                slot.material = slot.material.copy()
            slot.material.use_nodes = True
            shared.add(slot.material.name)
        if not obj.material_slots:
            material = bpy.data.materials.new('plain')
            material.use_nodes = True
            obj.data.materials.append(material)
            shared.add(material.name)
        size = map_size(key, obj, quality)
        jobs.append((key, obj, shell, size, size * size * (2 if shell else 1)))
    for pane, _ in room.glass:
        pane.hide_render = True
    for rim in room.plain:
        rim.hide_render = False

    restore = [again for name in shared if (again := smooth_normals(bpy.data.materials[name]))]
    total, done, light = sum(j[4] for j in jobs), 0, {}
    report(0.05)
    for key, obj, shell, size, cost in jobs:
        image = bpy.data.images.new('LM_' + key, size, size, float_buffer=True, alpha=False)
        image.colorspace_settings.name = 'Non-Color'
        for slot in obj.material_slots:
            nodes = slot.material.node_tree.nodes
            node = nodes.new('ShaderNodeTexImage')
            node.image = image
            for other in nodes:
                other.select = False
            node.select = True
            nodes.active = node
        activate(obj)
        cycles.samples = samples * 2 if shell else samples
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=6, use_clear=True)
        pixels = np.empty(size * size * 4, np.float32)
        image.pixels.foreach_get(pixels)
        light[key] = (pixels.reshape(size, size, 4)[..., :3].copy(), shell)
        for slot in obj.material_slots:
            nodes = slot.material.node_tree.nodes
            for node in [n for n in nodes if n.type == 'TEX_IMAGE' and n.image == image]:
                nodes.remove(node)
        bpy.data.images.remove(image)
        done += cost
        print(f'BAKED {key} {size}px faces={len(obj.data.polygons)}', flush=True)
        report(0.05 + 0.88 * done / total)
    for again in restore:
        again()
    return light


def brightness(room, light):
    """Expose like a photographer: pale rooms down, dark rooms up, so every room lands at a similar level."""
    total = weight = 0.0
    for key, (pixels, shell) in light.items():
        if not shell:
            continue
        lit = pixels[pixels.sum(2) > 1e-6]
        if not len(lit):
            continue
        obj = room.baked[key]
        for face in obj.data.polygons:
            shader = shader_of(obj.material_slots[face.material_index].material) if obj.material_slots else None
            base = shader.inputs['Base Color'] if shader else None
            shade = 0.4 if base is None or base.is_linked else sum(base.default_value[:3]) / 3
            total += shade * face.area * float(np.median(lit))
            weight += face.area
    level = total / weight if weight else 0.3
    print(f'LEVEL {level:.3f}', flush=True)
    return round(min(2.4, max(0.45, EXPOSURE_LEVEL / max(level, 1e-3))), 3)


def denoiser():
    """Intel's Open Image Denoise, which comes inside Blender. (Its special filter for baked light is left out of Blender's copy.) None if it cannot be loaded."""
    try:
        library = ctypes.CDLL(str(next(Path(bpy.utils.resource_path('LOCAL')).parent.joinpath('lib').glob('libOpenImageDenoise.so*'))))
    except (OSError, StopIteration):
        return None
    pointer, size, text = ctypes.c_void_p, ctypes.c_size_t, ctypes.c_char_p
    for name, result, arguments in (
        ('oidnNewDevice', pointer, [ctypes.c_int]), ('oidnCommitDevice', None, [pointer]), ('oidnNewFilter', pointer, [pointer, text]),
        ('oidnSetSharedFilterImage', None, [pointer, text, pointer, ctypes.c_int, size, size, size, size, size]),
        ('oidnSetFilterBool', None, [pointer, text, ctypes.c_bool]), ('oidnCommitFilter', None, [pointer]), ('oidnExecuteFilter', None, [pointer]), ('oidnReleaseFilter', None, [pointer]),
        ('oidnGetDeviceError', ctypes.c_int, [pointer, ctypes.POINTER(text)]),
    ):
        function = getattr(library, name)
        function.restype, function.argtypes = result, arguments
    device = library.oidnNewDevice(1)  # the processor
    library.oidnCommitDevice(device)

    def clean(pixels):
        source, out = np.ascontiguousarray(pixels, 'f4'), np.empty_like(pixels, 'f4')
        height, width = source.shape[:2]
        task = library.oidnNewFilter(device, b'RT')
        library.oidnSetFilterBool(task, b'hdr', True)
        for name, image in ((b'color', source), (b'output', out)):
            library.oidnSetSharedFilterImage(task, name, image.ctypes.data, 3, width, height, 0, 0, 0)
        library.oidnCommitFilter(task)
        library.oidnExecuteFilter(task)
        library.oidnReleaseFilter(task)
        message = text()
        if library.oidnGetDeviceError(device, ctypes.byref(message)):
            print(f'DENOISE failed: {message.value}', file=sys.stderr, flush=True)
            return pixels
        return out

    return clean


def encode(pixels, shell, clean):
    """Clean the light image and store it as a small picture."""
    a = pixels.astype('f4')[::-1].copy()
    hole = a.sum(2) <= 1e-7
    v = a
    if hole.any() and not hole.all():
        fill, weight = v.copy(), 1 - hole.astype('f4')
        for _ in range(24):
            near, count = cv2.blur(fill * weight[..., None], (3, 3)), cv2.blur(weight, (3, 3))
            edge = (weight == 0) & (count > 0)
            fill[edge] = near[edge] / count[edge][:, None]
            weight[edge] = 1
        v = fill
    if clean:
        v = np.maximum(clean(v), 0)
    v = np.log1p(np.minimum(v, LIGHT_RANGE))
    if not clean:
        v = cv2.bilateralFilter(v, 9, 0.12, 3)
    if shell and max(v.shape) <= 384:
        v = cv2.resize(v, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
    x = np.clip(np.expm1(v) / LIGHT_RANGE, 0, 1)
    x = np.where(x <= 0.0031308, 12.92 * x, 1.055 * np.power(x, 1 / 2.4) - 0.055)
    x = x * 255 + np.random.default_rng(1).random(x.shape) - 0.5
    out = io.BytesIO()
    Image.fromarray(np.clip(x + 0.5, 0, 255).astype('u1')).save(out, 'WEBP', quality=94, method=4)
    return base64.b64encode(out.getvalue()).decode()


def floor_roughness(room):
    """How matt the floor is on average, from its number and its picture together."""
    obj = room.baked.get('floor')
    shader = shader_of(obj.material_slots[0].material) if obj and obj.material_slots else None
    if shader is None:
        return 1.0
    rough = shader.inputs['Roughness']
    if not rough.is_linked:
        return rough.default_value
    # glTF keeps roughness in the green channel, multiplied by a plain number.
    nodes, queue, value, factor = set(), [rough.links[0].from_node], None, 1.0
    while queue:
        node = queue.pop()
        if node in nodes:
            continue
        nodes.add(node)
        if node.type == 'TEX_IMAGE' and node.image:
            pixels = np.empty(len(node.image.pixels), np.float32)
            node.image.pixels.foreach_get(pixels)
            value = float(pixels[1::4].mean())
        if node.type == 'MATH' and node.operation == 'MULTIPLY':
            factor *= next((s.default_value for s in node.inputs[:2] if not s.is_linked), 1.0)
        queue += [link.from_node for s in node.inputs for link in s.links]
    return factor * (1.0 if value is None else value)


def export(room, light, out):
    used = {n.image for m in bpy.data.materials if m.use_nodes for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image}
    limit = MAX_TEXTURE
    while limit > 512 and sum(math.prod(min(limit / max(i.size), 1) * n for n in i.size) for i in used) > TEXTURE_BUDGET:
        limit //= 2
    for image in used:
        if max(image.size) > limit:
            k = limit / max(image.size)
            image.scale(max(1, round(image.size[0] * k)), max(1, round(image.size[1] * k)))
    for obj in bpy.data.objects:
        obj.hide_render = False
        obj.select_set(obj.type == 'MESH')
    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, 'room.glb')
        bpy.ops.export_scene.gltf(
            filepath=path, use_selection=True, export_image_format='WEBP', export_image_quality=82,
            export_yup=True, export_lights=False, export_cameras=False, export_animations=False,
        )
        glb = base64.b64encode(Path(path).read_bytes()).decode()
    stand, look = room.standing_spot()
    meta = {
        'w': room.width, 'd': room.depth, 'h': room.height, 'scale': LIGHT_RANGE, 'exposure': brightness(room, light),
        'walls': [{'n': wall['n'], 'p': wall['p'], 'o': wall['o']} for wall in room.walls],
        'roof': [{'n': [one['n'].x, one['n'].z, -one['n'].y], 'p': one['n'].dot(one['at']), 'o': one['o']} for one in room.roof],
        'sky': [pane.name for pane, window in room.glass if window],
        'up': [name for name, (inward, _) in room.roof_glass.items() if inward.z < -0.1],
        'glass': [pane.name for pane, window in room.glass if not window],
        'plain': [rim.name for rim in room.plain],
        'stand': stand, 'look': look,
        'floor': round(floor_roughness(room), 3), 'soft': SOFT_FLOOR,
        # The clear floor as boxes, in the page's own directions, so nobody walks through a chimney breast.
        'clear': [[round(v, 3) for v in (a, -e, b, -c)] for a, c, b, e in room.walkable()],
        'from': [room.light_from.x, room.light_from.z, -room.light_from.y],
    }
    clean = denoiser()
    maps = {key: encode(pixels, shell, clean) for key, (pixels, shell) in light.items()}
    page = (VIEWER / 'shell.html').read_text() + '<script>window.META=%s;window.LM=%s;window.ROOM="%s"</script><script>%s</script></body></html>' % (
        json.dumps(meta), json.dumps(maps), glb, (VIEWER / 'viewer.js').read_text().replace('</script', '<\\/script'),
    )
    Path(out).write_text(page)
    print(f'PAGE {len(page) / 1e6:.1f} MB pieces={len(room.baked)}', flush=True)


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument('--glb', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--samples', type=int, default=96)
    parser.add_argument('--quality', type=float, default=1.0, help='scales the size of the light images')
    args = parser.parse_args(argv)
    report(0.01)
    room = Room(args.glb)
    light_room(room)
    started = time.time()
    light = bake(room, args.samples, args.quality)
    wall, busy = time.time() - started, sum(os.times()[:2])
    print(f'TIME bake={wall:.0f}s cores={os.cpu_count()} busy={busy / max(wall, 1):.1f}', flush=True)
    export(room, light, args.out)
    report(1.0)


if __name__ == '__main__':
    main(sys.argv[1:])

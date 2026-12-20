import math
import unittest

try:
    import render
except ImportError:  # bpy is not installed
    render = None


@unittest.skipIf(render is None, 'bpy not installed')
class Camera(unittest.TestCase):
    def test_a_camera_looking_down_minus_z_in_the_studio_looks_along_plus_y_in_blender(self):
        m = render.camera_matrix([1, 2, 3], [0, 0, 0, 1])
        self.assertEqual([round(v, 6) for v in m.translation], [1, -3, 2])
        forward = m.to_3x3() @ render.Vector((0, 0, -1))
        self.assertEqual([round(v, 6) for v in forward], [0, 1, 0])
        up = m.to_3x3() @ render.Vector((0, 1, 0))
        self.assertEqual([round(v, 6) for v in up], [0, 0, 1])

    def test_turning_the_studio_camera_left_turns_it_left(self):
        half = math.sqrt(0.5)
        m = render.camera_matrix([0, 0, 0], [0, half, 0, half])  # 90 degrees about studio up
        forward = m.to_3x3() @ render.Vector((0, 0, -1))
        self.assertEqual([round(v, 6) for v in forward], [-1, 0, 0])

    def test_field_of_view_sets_the_lens(self):
        self.assertAlmostEqual(render.lens_for_vertical_fov(90), 12.0, places=6)


if __name__ == '__main__':
    unittest.main()

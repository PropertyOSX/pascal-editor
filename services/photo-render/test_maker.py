import csv
import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image

import maker

CASES = json.loads((Path(__file__).parent / 'maker-cases.json').read_text())
SPEC = {
    'area': {'w': 1.2, 'h': 0.8}, 'holes': [{'x': 0.5, 'y': 0.2, 'w': 0.2, 'h': 0.2}], 'crop': {'x': 0, 'y': 0, 'w': 1, 'h': 1},
    'styles': list(maker.STYLES), 'tile': {'w': 200, 'h': 200, 'grout': 3, 'colour': '#ffffff'},
    'mosaic': {'size': 20, 'grout': 2, 'colours': 4, 'colour': '#ffffff'},
}


def quarters(path, size=(600, 400)):
    """Red top left, green top right, blue bottom left, white bottom right."""
    w, h = size
    pixels = np.zeros((h, w, 3), 'u1')
    pixels[: h // 2, : w // 2], pixels[: h // 2, w // 2 :], pixels[h // 2 :, : w // 2], pixels[h // 2 :, w // 2 :] = (220, 20, 20), (20, 200, 20), (20, 20, 220), (250, 250, 250)
    Image.fromarray(pixels).save(path)


class Layout(unittest.TestCase):
    def test_shared_cases(self):
        for case in CASES['runs']:
            row = maker.runs(case['length'], case['size'], case['gap'])
            self.assertEqual(len(row), case['expect'], case)
            self.assertTrue(row[0][0] >= 0 and row[-1][0] + row[-1][1] <= case['length'] + 1e-9)
        t = CASES['tiles']
        plan = maker.tile_plan(t['w'], t['h'], t['tile'], t['holes'])
        self.assertEqual((len(plan), sum(x['cut'] for x in plan)), (t['count'], t['cut']))
        m = CASES['mosaic']
        self.assertEqual(maker.mosaic_grid(m['w'], m['h'], m['mosaic']), (m['columns'], m['rows']))

    def test_cuts_are_never_slivers(self):
        for mm in range(700, 4000, 37):
            widths = [w for _, w in maker.runs(mm / 1000, 0.6, 0.003)]
            self.assertGreater(min(widths), 0.049, mm)


class Make(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.TemporaryDirectory()
        picture = Path(cls.folder.name, 'in.png')
        quarters(picture)
        cls.out = Path(cls.folder.name, 'out')
        cls.result = maker.make(picture, SPEC, cls.out)

    @classmethod
    def tearDownClass(cls):
        cls.folder.cleanup()

    def test_wall_print_is_full_size(self):
        with Image.open(self.out / 'wall-print.jpg') as image:
            self.assertAlmostEqual(image.width / image.info['dpi'][0] * 0.0254, 1.2, delta=0.01)
            self.assertAlmostEqual(image.height / image.info['dpi'][1] * 0.0254, 0.8, delta=0.01)

    def test_every_preview_is_the_right_way_round(self):
        for style in maker.STYLES:
            with Image.open(self.out / f'preview-{style}.jpg') as image:
                w, h = image.size
                corners = [np.asarray(image.crop((int(x * w), int(y * h), int(x * w) + 40, int(y * h) + 40))).reshape(-1, 3).mean(0) for x, y in ((0.1, 0.1), (0.8, 0.1), (0.1, 0.8))]
            self.assertEqual([int(c.argmax()) for c in corners], [0, 1, 2], style)

    def test_tiles_are_full_size_and_complete(self):
        with zipfile.ZipFile(self.out / 'tiles.zip') as archive:
            pictures = [n for n in archive.namelist() if n.endswith('.jpg')]
            self.assertEqual(len(pictures), self.result['styles']['tiles']['tiles'])
            with Image.open(io.BytesIO(archive.read(pictures[0]))) as image:
                self.assertAlmostEqual(image.width / image.info['dpi'][0] * 25.4, 200, delta=1)

    def test_panels_cover_the_wall(self):
        with zipfile.ZipFile(self.out / 'mural-panels.zip') as archive:
            widths = []
            for name in sorted(n for n in archive.namelist() if n.endswith('.jpg')):
                with Image.open(io.BytesIO(archive.read(name))) as image:
                    widths.append(image.width / image.info['dpi'][0] * 0.0254)
        joined = sum(widths) - maker.OVERLAP * (len(widths) - 1) - 2 * maker.BLEED
        self.assertAlmostEqual(joined, 1.2, delta=0.015)

    def test_mosaic_counts_add_up(self):
        with zipfile.ZipFile(self.out / 'mosaic.zip') as archive:
            rows = list(csv.DictReader(io.StringIO(archive.read('colour-list.csv').decode())))
        self.assertEqual(sum(int(r['pieces']) for r in rows), self.result['styles']['mosaic']['pieces'])
        self.assertEqual(len(rows), 4)

    def test_only_what_was_asked_for_is_made(self):
        with tempfile.TemporaryDirectory() as folder:
            result = maker.make(Path(self.folder.name, 'in.png'), {**SPEC, 'styles': ['tiles']}, folder)
            self.assertEqual(list(result['styles']), ['tiles'])
            self.assertFalse(Path(folder, 'wall-print.jpg').exists())

    def test_a_small_picture_is_sharpened_up_and_marked(self):
        with tempfile.TemporaryDirectory() as folder:
            picture = Path(folder, 'small.png')
            quarters(picture, (150, 100))
            result = maker.make(picture, {**SPEC, 'styles': ['wallprint']}, Path(folder, 'out'))
        self.assertTrue(result['enlarged'])
        self.assertEqual(result['quality'], 'too_small')

    def test_silly_sizes_are_refused(self):
        for bad in ({'area': {'w': 90, 'h': 2}}, {'styles': []}, {'crop': {'x': 0.5, 'y': 0, 'w': 0.9, 'h': 1}}):
            with self.assertRaises(ValueError):
                maker.check({**SPEC, **bad})


if __name__ == '__main__':
    unittest.main()

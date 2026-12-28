"""One picture in, up to four wall finishes out, each at the wall's real size.

    python maker.py --image photo.jpg --spec spec.json --out folder

mural      wallpaper panels with overlaps, and a hanging plan
wallprint  one full-size picture for the wall printer
tiles      one picture per tile, numbered, and a laying plan
mosaic     a numbered laying chart and a count of pieces by colour

Lengths in the spec are metres, tile and mosaic sizes millimetres. x runs left to right and y up from the
floor, as someone facing the wall sees it. The layout maths is the same as apps/editor/lib/maker-layout.ts,
which draws the live preview: change both together (maker-cases.json checks them against each other).
"""

import argparse
import csv
import io
import json
import math
import sys
import zipfile
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageCms, ImageOps
from reportlab.lib.pagesizes import A3, A4, landscape
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

STYLES = ('mural', 'wallprint', 'tiles', 'mosaic')
MODEL = Path(__file__).parent / 'models' / 'upscale-x4.onnx'
MAX_SOURCE = 60_000_000  # pixels
MAX_UPSCALE = 12_000_000  # bigger pictures are sharp enough to enlarge plainly
MAX_TILES, MAX_PIECES = 3000, 60_000
MAX_MASTER = 160_000_000
MAX_DPI = 150
PREVIEW = 2048
PANEL, OVERLAP, BLEED = 0.5, 0.01, 0.05  # metres
JPEG = {'format': 'JPEG', 'quality': 93, 'subsampling': 0}

Image.MAX_IMAGE_PIXELS = MAX_SOURCE


def report(progress):
    print(f'PROGRESS {progress:.3f}', flush=True)


def hex_rgb(value):
    return tuple(int(value[i : i + 2], 16) for i in (1, 3, 5))


# ---- layout: keep in step with maker-layout.ts ----


def runs(length, size, gap):
    """Tiles along one direction, centred, as (start, length) of what shows. Ends are cut evenly, never to slivers."""
    whole = math.floor((length + gap) / (size + gap) + 1e-9)
    left = length - (whole * size + max(0, whole - 1) * gap)
    if whole == 0:
        return [(0.0, length)]
    if left < 2 * gap + 0.002:
        return [(left / 2 + i * (size + gap), size) for i in range(whole)]
    cut = (left - 2 * gap) / 2
    if cut < size * 0.25 and whole == 1:
        half = (length - gap) / 2
        return [(0.0, half), (half + gap, half)]
    if cut < size * 0.25:
        whole -= 1
        cut = (length - (whole * size + (whole - 1) * gap) - 2 * gap) / 2
    row = [(0.0, cut)]
    row += [(cut + gap + i * (size + gap), size) for i in range(whole)]
    return [*row, (length - cut, cut)]


def inside(box, hole):
    """How much of a box a door or window takes: 'all', 'part' or None."""
    x, y, w, h = box
    a, b = max(0, min(x + w, hole['x'] + hole['w']) - max(x, hole['x'])), max(0, min(y + h, hole['y'] + hole['h']) - max(y, hole['y']))
    share = a * b / (w * h)
    return 'all' if share > 0.999 else 'part' if share > 0.001 else None


def visible_middle(box, holes):
    """The middle of the biggest strip of a tile that no opening covers, so its number can be read."""
    x, y, w, h = box
    for hole in holes:
        if inside((x, y, w, h), hole) == 'part':
            strips = [(x, y, hole['x'] - x, h), (hole['x'] + hole['w'], y, x + w - hole['x'] - hole['w'], h), (x, y, w, hole['y'] - y), (x, hole['y'] + hole['h'], w, y + h - hole['y'] - hole['h'])]
            x, y, w, h = max(strips, key=lambda s: max(0, s[2]) * max(0, s[3]))
    return x + w / 2, y + h / 2


def tile_plan(w, h, tile, holes):
    """Every tile from top left: number, place, whether it needs cutting."""
    tw, th, gap = tile['w'] / 1000, tile['h'] / 1000, tile['grout'] / 1000
    columns, rows = runs(w, tw, gap), runs(h, th, gap)
    plan = []
    for r, (top, high) in enumerate(rows):
        for c, (left, wide) in enumerate(columns):
            box = (left, h - top - high, wide, high)
            lost = [inside(box, hole) for hole in holes]
            if 'all' in lost:
                continue
            cut = 'part' in lost or wide < tw - 1e-6 or high < th - 1e-6
            # Which side of the full tile shows: the first column and row lose their outer edge.
            shift = (tw - wide if c == 0 and len(columns) > 1 else 0, th - high if r == 0 and len(rows) > 1 else 0)
            plan.append({'n': len(plan) + 1, 'r': r + 1, 'c': c + 1, 'x': left, 'top': top, 'w': wide, 'h': high, 'cut': cut, 'shift': shift})
    return plan


def mosaic_grid(w, h, mosaic):
    pitch, gap = (mosaic['size'] + mosaic['grout']) / 1000, mosaic['grout'] / 1000
    return max(1, math.floor((w + gap) / pitch + 1e-9)), max(1, math.floor((h + gap) / pitch + 1e-9))


# ---- picture ----


def check(spec):
    """Refuse a spec that would be nonsense or far too much work."""
    area, crop, tile, mosaic = spec['area'], spec['crop'], spec['tile'], spec['mosaic']
    columns, rows = mosaic_grid(area['w'], area['h'], mosaic)
    tiles = len(runs(area['w'], tile['w'] / 1000, tile['grout'] / 1000)) * len(runs(area['h'], tile['h'] / 1000, tile['grout'] / 1000))
    ok = (
        0.1 <= area['w'] <= 20 and 0.1 <= area['h'] <= 6
        and min(crop['x'], crop['y']) >= -1e-6 and min(crop['w'], crop['h']) > 0.005
        and crop['x'] + crop['w'] <= 1.0001 and crop['y'] + crop['h'] <= 1.0001
        and 2 <= mosaic['colours'] <= 40
        and spec['styles'] and set(spec['styles']) <= set(STYLES)
        and ('tiles' not in spec['styles'] or tiles <= MAX_TILES)
        and ('mosaic' not in spec['styles'] or columns * rows <= MAX_PIECES)
    )
    if not ok:
        raise ValueError('These sizes cannot be made.')


def open_picture(path):
    with Image.open(path) as image:
        if image.format not in ('JPEG', 'PNG', 'WEBP'):
            raise ValueError('Use a JPG, PNG or WebP picture.')
        profile = image.info.get('icc_profile')
        image.load()
        image = ImageOps.exif_transpose(image)
    if profile:
        try:
            image = ImageCms.profileToProfile(image, ImageCms.ImageCmsProfile(io.BytesIO(profile)), ImageCms.createProfile('sRGB'), outputMode='RGB' if image.mode != 'RGBA' else 'RGBA')
        except ImageCms.PyCMSError:
            pass
    if image.mode in ('RGBA', 'LA', 'P', 'PA'):
        image = image.convert('RGBA')
        flat = Image.new('RGB', image.size, 'white')
        flat.paste(image, mask=image.getchannel('A'))
        image = flat
    return np.asarray(image.convert('RGB'))


def upscale(picture, on_progress):
    import onnxruntime

    session = onnxruntime.InferenceSession(str(MODEL), providers=['CPUExecutionProvider'])
    height, width = picture.shape[:2]
    out = np.empty((height * 4, width * 4, 3), 'u1')
    step, edge = 320, 20
    blocks = [(y, x) for y in range(0, height, step) for x in range(0, width, step)]
    for i, (y, x) in enumerate(blocks):
        y0, x0, y1, x1 = max(0, y - edge), max(0, x - edge), min(height, y + step + edge), min(width, x + step + edge)
        block = picture[y0:y1, x0:x1].transpose(2, 0, 1)[None].astype('f4') / 255
        big = (np.clip(session.run(None, {'x': block})[0][0], 0, 1) * 255 + 0.5).astype('u1').transpose(1, 2, 0)
        h, w = min(step, height - y), min(step, width - x)
        top, left = (y - y0) * 4, (x - x0) * 4
        out[y * 4 : (y + h) * 4, x * 4 : (x + w) * 4] = big[top : top + h * 4, left : left + w * 4]
        on_progress((i + 1) / len(blocks))
    return out


def grade(dpi):
    """How the customer's own picture holds up at this size, before any sharpening."""
    return 'great' if dpi >= 40 else 'good' if dpi >= 18 else 'soft' if dpi >= 8 else 'too_small'


def make_master(picture, spec, on_progress):
    """The chosen part of the picture at the area's real size. Returns it with its dots per inch."""
    height, width = picture.shape[:2]
    crop, area = spec['crop'], spec['area']
    x0, y0 = int(round(crop['x'] * width)), int(round(crop['y'] * height))
    part = picture[y0 : max(y0 + 1, int(round((crop['y'] + crop['h']) * height))), x0 : max(x0 + 1, int(round((crop['x'] + crop['w']) * width)))]
    wide, high = area['w'] / 0.0254, area['h'] / 0.0254
    native = min(part.shape[1] / wide, part.shape[0] / high)
    dpi = min(MAX_DPI, math.sqrt(MAX_MASTER / (wide * high)))
    enlarged = native * 1.3 < dpi and part.shape[0] * part.shape[1] <= MAX_UPSCALE
    if enlarged:
        part = upscale(part, on_progress)
    size = (max(1, round(wide * dpi)), max(1, round(high * dpi)))
    way = cv2.INTER_AREA if size[0] < part.shape[1] else cv2.INTER_LANCZOS4
    return cv2.resize(part, size, interpolation=way), dpi, native, enlarged


def jpeg(pixels, dpi):
    out = io.BytesIO()
    Image.fromarray(pixels).save(out, dpi=(dpi, dpi), **JPEG)
    return out.getvalue()


def small(pixels):
    k = min(1, PREVIEW / max(pixels.shape[:2]))
    return cv2.resize(pixels, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else pixels


# ---- plans ----


class Plan:
    """A page with the wall drawn to scale on it."""

    def __init__(self, title, spec, backdrop, notes):
        self.file = io.BytesIO()
        self.page = landscape(A3)
        self.pdf = canvas.Canvas(self.file, pagesize=self.page)
        self.spec, area = spec, spec['area']
        self.pdf.setTitle(title)
        self.pdf.setFont('Helvetica-Bold', 16)
        self.pdf.drawString(36, self.page[1] - 40, title)
        self.pdf.setFont('Helvetica', 10)
        for i, note in enumerate(notes):
            self.pdf.drawString(36, self.page[1] - 58 - i * 13, note)
        top = 70 + len(notes) * 13
        self.k = min((self.page[0] - 72) / area['w'], (self.page[1] - top - 50) / area['h'])
        self.x, self.y = (self.page[0] - area['w'] * self.k) / 2, 40
        if backdrop is not None:
            pale = (255 - (255 - small(backdrop).astype('f4')) * 0.45).astype('u1')
            self.pdf.drawImage(ImageReader(Image.fromarray(pale)), self.x, self.y, area['w'] * self.k, area['h'] * self.k)
        self.box(0, 0, area['w'], area['h'], 1.2)

    def box(self, x, y, w, h, line=0.4):
        self.pdf.setLineWidth(line)
        self.pdf.rect(self.x + x * self.k, self.y + y * self.k, w * self.k, h * self.k)

    def label(self, x, y, text, size):
        self.pdf.setFont('Helvetica-Bold', size)
        self.pdf.drawCentredString(self.x + x * self.k, self.y + y * self.k - size * 0.35, text)

    def done(self):
        for hole in self.spec['holes']:
            self.pdf.setFillGray(1)
            self.pdf.setLineWidth(1)
            self.pdf.rect(self.x + hole['x'] * self.k, self.y + hole['y'] * self.k, hole['w'] * self.k, hole['h'] * self.k, fill=1)
            self.pdf.setFillGray(0)
            self.label(hole['x'] + hole['w'] / 2, hole['y'] + hole['h'] / 2, 'Opening', 9)
        self.pdf.showPage()
        self.pdf.save()
        return self.file.getvalue()


def size_text(area):
    return f"{area['w'] * 1000:.0f} x {area['h'] * 1000:.0f} mm"


# ---- the four finishes: each returns (preview pixels, production file name, bytes, facts) ----


def make_wallprint(master, dpi, spec):
    return small(master), 'wall-print.jpg', jpeg(master, dpi), {'width_mm': round(spec['area']['w'] * 1000), 'height_mm': round(spec['area']['h'] * 1000), 'dpi': round(dpi)}


def make_mural(master, dpi, spec):
    area, per = spec['area'], dpi / 0.0254
    edge = round(BLEED * per)
    padded = cv2.copyMakeBorder(master, edge, edge, edge, edge, cv2.BORDER_REFLECT_101)
    step = PANEL - OVERLAP
    count = max(1, math.ceil((area['w'] - OVERLAP) / step - 1e-9))
    out = io.BytesIO()
    plan = Plan('Mural hanging plan', spec, master, [f"Wall area {size_text(area)}. {count} panels, hung left to right, each {PANEL * 1000:.0f} mm wide.", f'Each panel overlaps the one before by {OVERLAP * 1000:.0f} mm. {BLEED * 1000:.0f} mm spare at the top, bottom and outer edges to trim.'])
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_STORED) as archive:
        for i in range(count):
            left, right = i * step, min(area['w'], i * step + PANEL)
            x0 = 0 if i == 0 else edge + round(left * per)
            x1 = padded.shape[1] if i == count - 1 else edge + round(right * per)
            archive.writestr(f'panel-{i + 1:02d}-of-{count:02d}.jpg', jpeg(padded[:, x0:x1], dpi))
            plan.box(left, 0, right - left, area['h'], 0.6)
            plan.label((left + right) / 2, area['h'] * 0.06, str(i + 1), 20)
        archive.writestr('hanging-plan.pdf', plan.done())
    return small(master), 'mural-panels.zip', out.getvalue(), {'panels': count, 'panel_mm': round(PANEL * 1000), 'dpi': round(dpi)}


def make_tiles(master, dpi, spec):
    area, tile, per = spec['area'], spec['tile'], dpi / 0.0254
    plan = tile_plan(area['w'], area['h'], tile, spec['holes'])
    tw, th = round(tile['w'] / 1000 * per), round(tile['h'] / 1000 * per)
    pad = max(tw, th)
    padded = cv2.copyMakeBorder(master, pad, pad, pad, pad, cv2.BORDER_REFLECT_101) if pad < min(master.shape[:2]) else cv2.copyMakeBorder(master, pad, pad, pad, pad, cv2.BORDER_REPLICATE)
    shown = np.full_like(master, hex_rgb(tile['colour']))
    cuts = sum(t['cut'] for t in plan)
    sheet = Plan('Tile laying plan', spec, master, [f"Wall area {size_text(area)}. {len(plan)} tiles of {tile['w']} x {tile['h']} mm, {tile['grout']} mm grout. {cuts} need cutting (marked C).", 'Numbered from the top left, facing the wall. Cut tiles are printed whole: cut away the part that does not show.'])
    out, listing = io.BytesIO(), io.StringIO()
    rows = csv.writer(listing)
    rows.writerow(['tile', 'row', 'column', 'left_mm', 'top_mm', 'shows_width_mm', 'shows_height_mm', 'cut'])
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_STORED) as archive:
        for t in plan:
            x, y = round((t['x'] - t['shift'][0]) * per) + pad, round((t['top'] - t['shift'][1]) * per) + pad
            archive.writestr(f"tiles/tile-{t['n']:03d}-row{t['r']:02d}-col{t['c']:02d}.jpg", jpeg(padded[y : y + th, x : x + tw], dpi))
            a, b, c, d = round(t['x'] * per), round(t['top'] * per), round((t['x'] + t['w']) * per), round((t['top'] + t['h']) * per)
            shown[b:d, a:c] = master[b:d, a:c]
            low = area['h'] - t['top'] - t['h']
            sheet.box(t['x'], low, t['w'], t['h'])
            middle = visible_middle((t['x'], low, t['w'], t['h']), spec['holes'])
            sheet.label(*middle, f"{t['n']}{'C' if t['cut'] else ''}", max(4, min(16, t['w'] * sheet.k * 0.3, t['h'] * sheet.k * 0.5)))
            rows.writerow([t['n'], t['r'], t['c'], round(t['x'] * 1000), round(t['top'] * 1000), round(t['w'] * 1000), round(t['h'] * 1000), 'yes' if t['cut'] else ''])
        archive.writestr('laying-plan.pdf', sheet.done())
        archive.writestr('tile-list.csv', listing.getvalue())
    return small(shown), 'tiles.zip', out.getvalue(), {'tiles': len(plan), 'cut': cuts, 'dpi': round(dpi)}


def make_mosaic(master, dpi, spec):
    area, mosaic = spec['area'], spec['mosaic']
    cols, rows = mosaic_grid(area['w'], area['h'], mosaic)
    size, gap = mosaic['size'] / 1000, mosaic['grout'] / 1000
    pitch = size + gap
    left, top = (area['w'] - (cols * pitch - gap)) / 2, (area['h'] - (rows * pitch - gap)) / 2
    cells = cv2.resize(master, (cols, rows), interpolation=cv2.INTER_AREA)
    lab = cv2.cvtColor(cells.astype('f4') / 255, cv2.COLOR_RGB2LAB).reshape(-1, 3)
    wanted = min(mosaic['colours'], len(np.unique(cells.reshape(-1, 3), axis=0)))
    cv2.setRNGSeed(1)
    sample = lab if len(lab) <= 40000 else lab[np.random.default_rng(1).choice(len(lab), 40000, replace=False)]
    _, _, centres = cv2.kmeans(sample, wanted, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 40, 0.2), 3, cv2.KMEANS_PP_CENTERS)
    centres = centres[np.argsort(-centres[:, 0])]
    nearest = np.concatenate([((part[:, None] - centres[None]) ** 2).sum(2).argmin(1) for part in np.array_split(lab, max(1, len(lab) // 20000))]).reshape(rows, cols)
    palette = np.clip(cv2.cvtColor(centres[None].astype('f4'), cv2.COLOR_LAB2RGB)[0] * 255 + 0.5, 0, 255).astype('u1')
    used = np.ones((rows, cols), bool)
    for r in range(rows):
        for c in range(cols):
            box = (left + c * pitch, area['h'] - top - r * pitch - size, size, size)
            if any(inside(box, hole) == 'all' for hole in spec['holes']):
                used[r, c] = False
    counts = [int(((nearest == i) & used).sum()) for i in range(len(palette))]
    pieces = int(used.sum())

    scale = min(PREVIEW / max(area['w'], area['h']), 14 / size)
    shown = np.full((round(area['h'] * scale), round(area['w'] * scale), 3), hex_rgb(mosaic['colour']), 'u1')
    for r in range(rows):
        y0, y1 = round((top + r * pitch) * scale), max(round((top + r * pitch) * scale) + 1, round((top + r * pitch + size) * scale))
        for c in range(cols):
            x0 = round((left + c * pitch) * scale)
            shown[y0:y1, x0 : max(x0 + 1, round((left + c * pitch + size) * scale))] = palette[nearest[r, c]]

    listing = io.StringIO()
    table = csv.writer(listing)
    table.writerow(['colour', 'hex', 'pieces', 'pieces_with_5_percent_spare'])
    for i, count in enumerate(counts):
        table.writerow([i + 1, '#%02x%02x%02x' % tuple(palette[i]), count, math.ceil(count * 1.05)])
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('laying-chart.pdf', mosaic_chart(spec, nearest, used, palette, counts, shown))
        archive.writestr('colour-list.csv', listing.getvalue())
    return shown, 'mosaic.zip', out.getvalue(), {'pieces': pieces, 'colours': len(palette), 'columns': cols, 'rows': rows}


def mosaic_chart(spec, nearest, used, palette, counts, shown):
    """An overview, then the wall in sections of 30 by 40 pieces, each piece numbered with its colour."""
    rows, cols = nearest.shape
    across, down, cell = 30, 40, 17
    wide, high = math.ceil(cols / across), math.ceil(rows / down)
    file = io.BytesIO()
    pdf = canvas.Canvas(file, pagesize=A4)
    pdf.setTitle('Mosaic laying chart')
    mosaic, area = spec['mosaic'], spec['area']
    pdf.setFont('Helvetica-Bold', 16)
    pdf.drawString(36, A4[1] - 40, 'Mosaic laying chart')
    pdf.setFont('Helvetica', 10)
    pdf.drawString(36, A4[1] - 58, f"Wall area {size_text(area)}. {int(used.sum())} pieces of {mosaic['size']} mm, {mosaic['grout']} mm grout, {cols} across by {rows} down.")
    pdf.drawString(36, A4[1] - 71, f'{wide * high} sections, lettered across and numbered down from the top left, facing the wall.')
    k = min((A4[0] - 72) / area['w'], 330 / area['h'])
    base = A4[1] - 90 - area['h'] * k
    pdf.drawImage(ImageReader(Image.fromarray(shown)), 36, base, area['w'] * k, area['h'] * k)
    pdf.setFont('Helvetica', 8)
    for i, count in enumerate(counts):
        x, y = 36 + (i % 4) * 130, base - 24 - (i // 4) * 16
        pdf.setFillColorRGB(*(palette[i] / 255))
        pdf.rect(x, y, 11, 11, fill=1)
        pdf.setFillGray(0)
        pdf.drawString(x + 16, y + 2, f'{i + 1}: {count} pieces')
    pdf.showPage()
    dark = [sum(c * f for c, f in zip(colour, (0.3, 0.59, 0.11))) < 110 for colour in palette]
    for sy in range(high):
        for sx in range(wide):
            letters = chr(65 + sx) if sx < 26 else chr(64 + sx // 26) + chr(65 + sx % 26)
            pdf.setFont('Helvetica-Bold', 14)
            pdf.drawString(36, A4[1] - 40, f'Section {letters}{sy + 1}')
            pdf.setFont('Helvetica', 9)
            pdf.drawString(130, A4[1] - 40, f'Columns {sx * across + 1} to {min(cols, (sx + 1) * across)}, rows {sy * down + 1} to {min(rows, (sy + 1) * down)}')
            pdf.setFont('Helvetica', 7)
            pdf.setLineWidth(0.2)
            for r in range(sy * down, min(rows, (sy + 1) * down)):
                for c in range(sx * across, min(cols, (sx + 1) * across)):
                    x, y = 36 + (c - sx * across) * cell, A4[1] - 60 - (r - sy * down + 1) * cell
                    if not used[r, c]:
                        pdf.rect(x, y, cell, cell)
                        continue
                    colour = nearest[r, c]
                    pdf.setFillColorRGB(*(palette[colour] / 255))
                    pdf.rect(x, y, cell, cell, fill=1)
                    pdf.setFillGray(1 if dark[colour] else 0)
                    pdf.drawCentredString(x + cell / 2, y + cell / 2 - 2.5, str(colour + 1))
                    pdf.setFillGray(0)
            pdf.showPage()
    pdf.save()
    return file.getvalue()


MAKERS = {'mural': make_mural, 'wallprint': make_wallprint, 'tiles': make_tiles, 'mosaic': make_mosaic}


def make(image, spec, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    check(spec)
    report(0.03)
    picture = open_picture(image)
    # A light copy for the design screen, so the original never has to be sent back.
    Image.fromarray(small(picture)).save(out / 'picture.jpg', quality=88)
    master, dpi, native, enlarged = make_master(picture, spec, lambda done: report(0.05 + 0.6 * done))
    report(0.68)
    styles = [s for s in STYLES if s in spec['styles']]
    result = {'quality': grade(native), 'native_dpi': round(native, 1), 'enlarged': enlarged, 'styles': {}}
    for i, style in enumerate(styles):
        shown, name, data, facts = MAKERS[style](master, dpi, spec)
        Image.fromarray(small(shown)).save(out / f'preview-{style}.jpg', quality=88)
        (out / name).write_bytes(data)
        result['styles'][style] = {'file': name, 'bytes': len(data), **facts}
        report(0.7 + 0.28 * (i + 1) / len(styles))
    (out / 'result.json').write_text(json.dumps(result))
    return result


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument('--image', required=True)
    parser.add_argument('--spec', required=True)
    parser.add_argument('--out', required=True)
    args = parser.parse_args(argv)
    result = make(args.image, json.loads(Path(args.spec).read_text()), args.out)
    print('MADE ' + json.dumps(result), flush=True)


if __name__ == '__main__':
    main(sys.argv[1:])

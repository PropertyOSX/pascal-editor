import { z } from 'zod'

// One picture on a wall, at the wall's real size, as four finishes. The layout maths here draws the live
// preview; services/photo-render/maker.py makes the real files with the same maths, and
// maker-cases.json checks the two against each other. Lengths are metres, tile and piece sizes millimetres.
// x runs left to right and y up from the floor, as someone in the room facing the wall sees it.

export const ARTWORK_STYLES = [
  { id: 'mural', label: 'Mural', note: 'Wallpaper panels' },
  { id: 'wallprint', label: 'Wall print', note: 'Printed straight on the wall' },
  { id: 'tiles', label: 'Tile mural', note: 'One picture across tiles' },
  { id: 'mosaic', label: 'Mosaic', note: 'Made of small coloured pieces' },
] as const
export type ArtworkStyle = (typeof ARTWORK_STYLES)[number]['id']
const STYLE_IDS = ARTWORK_STYLES.map((style) => style.id) as [ArtworkStyle, ...ArtworkStyle[]]

export const TILE_SIZES = [
  [100, 100],
  [150, 150],
  [200, 200],
  [300, 300],
  [600, 600],
  [200, 100],
  [250, 400],
  [300, 600],
  [600, 300],
  [600, 1200],
] as const
export const PANEL = 0.5
export const PANEL_OVERLAP = 0.01
const MAX_TILES = 3000
const MAX_PIECES = 60_000

export type Hole = { x: number; y: number; w: number; h: number }
export type Tile = { w: number; h: number; grout: number }
export type Mosaic = { size: number; grout: number }
type Run = { at: number; size: number }

/** Tiles along one direction, centred. Ends are cut evenly and never to slivers. */
export function runs(length: number, size: number, gap: number): Run[] {
  let whole = Math.floor((length + gap) / (size + gap) + 1e-9)
  if (whole === 0) return [{ at: 0, size: length }]
  const left = length - (whole * size + (whole - 1) * gap)
  if (left < 2 * gap + 0.002)
    return Array.from({ length: whole }, (_, i) => ({ at: left / 2 + i * (size + gap), size }))
  let cut = (left - 2 * gap) / 2
  if (cut < size * 0.25 && whole === 1) {
    const half = (length - gap) / 2
    return [
      { at: 0, size: half },
      { at: half + gap, size: half },
    ]
  }
  if (cut < size * 0.25) {
    whole -= 1
    cut = (length - (whole * size + (whole - 1) * gap) - 2 * gap) / 2
  }
  return [
    { at: 0, size: cut },
    ...Array.from({ length: whole }, (_, i) => ({ at: cut + gap + i * (size + gap), size })),
    { at: length - cut, size: cut },
  ]
}

function covered(box: Hole, hole: Hole): 'all' | 'part' | null {
  const a = Math.max(0, Math.min(box.x + box.w, hole.x + hole.w) - Math.max(box.x, hole.x))
  const b = Math.max(0, Math.min(box.y + box.h, hole.y + hole.h) - Math.max(box.y, hole.y))
  const share = (a * b) / (box.w * box.h)
  return share > 0.999 ? 'all' : share > 0.001 ? 'part' : null
}

/** Every tile that is needed, from the top left; `top` is measured down from the top of the area. */
export function tilePlan(w: number, h: number, tile: Tile, holes: readonly Hole[]) {
  const [tw, th, gap] = [tile.w / 1000, tile.h / 1000, tile.grout / 1000]
  const columns = runs(w, tw, gap)
  const plan: { x: number; top: number; w: number; h: number; cut: boolean }[] = []
  for (const row of runs(h, th, gap)) {
    for (const column of columns) {
      const box = { x: column.at, y: h - row.at - row.size, w: column.size, h: row.size }
      const lost = holes.map((hole) => covered(box, hole))
      if (lost.includes('all')) continue
      const cut = lost.includes('part') || box.w < tw - 1e-6 || box.h < th - 1e-6
      plan.push({ x: box.x, top: row.at, w: box.w, h: box.h, cut })
    }
  }
  return plan
}

export function mosaicGrid(w: number, h: number, mosaic: Mosaic) {
  const pitch = (mosaic.size + mosaic.grout) / 1000
  const gap = mosaic.grout / 1000
  return {
    columns: Math.max(1, Math.floor((w + gap) / pitch + 1e-9)),
    rows: Math.max(1, Math.floor((h + gap) / pitch + 1e-9)),
  }
}

export const panelCount = (w: number) =>
  Math.max(1, Math.ceil((w - PANEL_OVERLAP) / (PANEL - PANEL_OVERLAP) - 1e-9))

export type Quality = 'great' | 'good' | 'soft' | 'too_small'
/** How the customer's own picture holds up at this size, before any sharpening. */
export function quality(pixelsAcross: number, metresAcross: number): Quality {
  const dpi = pixelsAcross / (metresAcross / 0.0254)
  return dpi >= 40 ? 'great' : dpi >= 18 ? 'good' : dpi >= 8 ? 'soft' : 'too_small'
}
export const QUALITY_TEXT: Record<Quality, string> = {
  great: 'Your picture is sharp enough for this wall.',
  good: 'Your picture will be sharpened up to fit. It will look good from normal distance.',
  soft: 'Your picture is small for this wall. It will be sharpened up, but will look soft close to.',
  too_small:
    'Your picture is too small for this wall. Use a bigger one, a smaller area, or choose the mosaic.',
}

export type Crop = { x: number; y: number; w: number; h: number }
/** The part of the picture that fills the area, for a zoom of 1 or more about a chosen middle (0 to 1). */
export function cropFor(
  picture: { width: number; height: number },
  area: { w: number; h: number },
  view: { zoom: number; x: number; y: number },
): Crop {
  const wanted = area.w / area.h
  const actual = picture.width / picture.height
  const w = Math.min(1, wanted / actual) / view.zoom
  const h = Math.min(1, actual / wanted) / view.zoom
  const hold = (middle: number, size: number) => Math.min(1 - size, Math.max(0, middle - size / 2))
  return { x: hold(view.x, w), y: hold(view.y, h), w, h }
}

const colour = z.string().regex(/^#[0-9a-f]{6}$/i)
const share = z.number().min(-0.0001).max(1.0001)
const box = z.object({
  x: z.number().min(-20).max(20),
  y: z.number().min(-20).max(20),
  w: z.number().positive().max(20),
  h: z.number().positive().max(20),
})
export const artworkSpec = z
  .object({
    sceneId: z.string().regex(/^[a-z0-9-]{1,64}$/),
    wall: z.number().int().min(0).max(39),
    /** Where the artwork sits on the wall, from its left edge and the floor. */
    place: z.object({ x: z.number().min(0).max(20), y: z.number().min(0).max(6) }),
    area: z.object({ w: z.number().min(0.1).max(20), h: z.number().min(0.1).max(6) }),
    /** Doors and windows, measured from the bottom left of the area. */
    holes: z.array(box).max(12),
    crop: z.object({ x: share, y: share, w: share, h: share }),
    styles: z.array(z.enum(STYLE_IDS)).min(1).max(4),
    tile: z.object({
      w: z.number().int().min(50).max(1200),
      h: z.number().int().min(50).max(1200),
      grout: z.number().min(1).max(10),
      colour,
    }),
    mosaic: z.object({
      size: z.number().int().min(8).max(50),
      grout: z.number().min(0.5).max(5),
      colours: z.number().int().min(2).max(40),
      colour,
    }),
  })
  .superRefine((spec, ctx) => {
    const problem = tooMuch(spec)
    if (problem) ctx.addIssue({ code: 'custom', message: problem })
  })
export type ArtworkSpec = z.infer<typeof artworkSpec>

export function tooMuch(
  spec: Pick<ArtworkSpec, 'styles' | 'area' | 'tile' | 'mosaic'>,
): string | null {
  const { area, tile, mosaic } = spec
  if (spec.styles.includes('tiles')) {
    const across = runs(area.w, tile.w / 1000, tile.grout / 1000).length
    if (across * runs(area.h, tile.h / 1000, tile.grout / 1000).length > MAX_TILES)
      return 'That is too many tiles. Choose a bigger tile.'
  }
  if (spec.styles.includes('mosaic')) {
    const { columns, rows } = mosaicGrid(area.w, area.h, mosaic)
    if (columns * rows > MAX_PIECES) return 'That is too many mosaic pieces. Choose a bigger piece.'
  }
  return null
}

type StyleResult = {
  file: string
  bytes: number
  dpi?: number
  panels?: number
  tiles?: number
  cut?: number
  pieces?: number
  colours?: number
}
export type ArtworkResult = {
  quality: Quality
  enlarged: boolean
  styles: Partial<Record<ArtworkStyle, StyleResult>>
}
export type Artwork = {
  id: string
  name: string
  state: 'uploading' | 'making' | 'ready' | 'failed'
  progress?: number
  error?: string
  spec: ArtworkSpec | null
  result: ArtworkResult | null
  /** When the customer confirmed the picture is theirs to use. */
  confirmedAt: string
  createdAt: string
}

export const previewUrl = (id: string, style: ArtworkStyle) =>
  `/api/designs/${id}/preview-${style}.jpg`

/** What was made, in a few words, for the catalogue. */
export function styleFacts(style: ArtworkStyle, made: StyleResult): string {
  if (style === 'mural') return `${made.panels} panels`
  if (style === 'tiles') return `${made.tiles} tiles, ${made.cut} cut`
  if (style === 'mosaic')
    return `${made.pieces?.toLocaleString('en-GB')} pieces, ${made.colours} colours`
  return 'One full-size print'
}

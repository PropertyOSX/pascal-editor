import type { Area, RoomWall } from './artwork-on-wall'
import {
  type ArtworkSpec,
  type ArtworkStyle,
  type Crop,
  mosaicGrid,
  PANEL,
  PANEL_OVERLAP,
  panelCount,
  tilePlan,
} from './maker-layout'

// The live picture of the wall on the Make your own screen. Everything here is only for looking at: the
// real files are made at full size by the service.

type Look = Pick<ArtworkSpec, 'tile' | 'mosaic' | 'holes'>
export type WallDrawing = { scale: number; left: number; top: number }

/** How big the wall is drawn in a canvas, leaving a margin. */
export function wallDrawing(
  canvas: { width: number; height: number },
  wall: RoomWall,
): WallDrawing {
  const margin = Math.min(canvas.width, canvas.height) * 0.06
  const scale = Math.min(
    (canvas.width - margin * 2) / wall.width,
    (canvas.height - margin * 2) / wall.height,
  )
  return {
    scale,
    left: (canvas.width - wall.width * scale) / 2,
    top: (canvas.height - wall.height * scale) / 2,
  }
}

/** The picture reduced to `count` colours, one pixel for each mosaic piece. */
function mosaicPixels(
  picture: CanvasImageSource & { width: number; height: number },
  crop: Crop,
  columns: number,
  rows: number,
  count: number,
) {
  const canvas = document.createElement('canvas')
  canvas.width = columns
  canvas.height = rows
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingQuality = 'high'
  context.drawImage(
    picture,
    crop.x * picture.width,
    crop.y * picture.height,
    crop.w * picture.width,
    crop.h * picture.height,
    0,
    0,
    columns,
    rows,
  )
  const image = context.getImageData(0, 0, columns, rows)
  const { data } = image
  const total = columns * rows
  const step = Math.max(1, Math.floor(total / 3000))
  const sample: number[] = []
  for (let i = 0; i < total; i += step) sample.push(i * 4)
  // Start from colours spread evenly from dark to light, then settle them (k-means).
  sample.sort((a, b) => lightness(data, a) - lightness(data, b))
  const centres = Array.from({ length: Math.min(count, sample.length) }, (_, i) => {
    const at = sample[Math.floor(((i + 0.5) * sample.length) / Math.min(count, sample.length))]!
    return [data[at]!, data[at + 1]!, data[at + 2]!]
  })
  const nearest = (at: number) => {
    let best = 0
    let least = Number.POSITIVE_INFINITY
    for (let c = 0; c < centres.length; c++) {
      const [r, g, b] = centres[c]!
      const d = (data[at]! - r!) ** 2 + (data[at + 1]! - g!) ** 2 + (data[at + 2]! - b!) ** 2
      if (d < least) {
        least = d
        best = c
      }
    }
    return best
  }
  for (let round = 0; round < 8; round++) {
    const sums = centres.map(() => [0, 0, 0, 0])
    for (const at of sample) {
      const sum = sums[nearest(at)]!
      sum[0]! += data[at]!
      sum[1]! += data[at + 1]!
      sum[2]! += data[at + 2]!
      sum[3]! += 1
    }
    sums.forEach((sum, c) => {
      if (sum[3]) centres[c] = [sum[0]! / sum[3], sum[1]! / sum[3], sum[2]! / sum[3]]
    })
  }
  for (let at = 0; at < data.length; at += 4) {
    const [r, g, b] = centres[nearest(at)]!
    data[at] = r!
    data[at + 1] = g!
    data[at + 2] = b!
  }
  context.putImageData(image, 0, 0)
  return canvas
}
const lightness = (data: Uint8ClampedArray, at: number) =>
  data[at]! * 0.3 + data[at + 1]! * 0.59 + data[at + 2]! * 0.11

export function drawWall(
  canvas: HTMLCanvasElement,
  wall: RoomWall,
  area: Area,
  picture: (CanvasImageSource & { width: number; height: number }) | null,
  crop: Crop,
  style: ArtworkStyle,
  look: Look,
) {
  const context = canvas.getContext('2d')!
  const { scale, left, top } = wallDrawing(canvas, wall)
  const floor = top + wall.height * scale
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#e9e5dc'
  context.fillRect(left, top, wall.width * scale, wall.height * scale)
  const x = left + area.x * scale
  const y = floor - (area.y + area.h) * scale
  const [w, h] = [area.w * scale, area.h * scale]
  if (picture) {
    const source = [
      crop.x * picture.width,
      crop.y * picture.height,
      crop.w * picture.width,
      crop.h * picture.height,
    ] as const
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    if (style === 'mosaic') {
      const { columns, rows } = mosaicGrid(area.w, area.h, look.mosaic)
      const pitch = ((look.mosaic.size + look.mosaic.grout) / 1000) * scale
      const gap = (look.mosaic.grout / 1000) * scale
      const x0 = x + (w - (columns * pitch - gap)) / 2
      const y0 = y + (h - (rows * pitch - gap)) / 2
      context.fillStyle = look.mosaic.colour
      context.fillRect(x, y, w, h)
      const pieces = mosaicPixels(picture, crop, columns, rows, look.mosaic.colours)
      context.imageSmoothingEnabled = false
      context.drawImage(pieces, x0, y0, columns * pitch, rows * pitch)
      if (pitch >= 3) {
        context.fillStyle = look.mosaic.colour
        const line = Math.max(0.5, gap)
        for (let c = 1; c <= columns; c++)
          context.fillRect(x0 + c * pitch - line, y0, line, rows * pitch)
        for (let r = 1; r <= rows; r++)
          context.fillRect(x0, y0 + r * pitch - line, columns * pitch, line)
      }
    } else if (style === 'tiles') {
      context.fillStyle = look.tile.colour
      context.fillRect(x, y, w, h)
      context.save()
      context.beginPath()
      // At screen size a real grout line can be thinner than a pixel; keep it just visible.
      const thin = Math.max(0, (1 - (look.tile.grout / 1000) * scale) / 2)
      for (const tile of tilePlan(area.w, area.h, look.tile, look.holes))
        context.rect(
          x + tile.x * scale + thin,
          y + tile.top * scale + thin,
          Math.max(0.5, tile.w * scale - thin * 2),
          Math.max(0.5, tile.h * scale - thin * 2),
        )
      context.clip()
      context.drawImage(picture, ...source, x, y, w, h)
      context.restore()
    } else {
      context.drawImage(picture, ...source, x, y, w, h)
      if (style === 'mural') {
        context.strokeStyle = 'rgba(255,255,255,0.75)'
        context.lineWidth = 1
        context.setLineDash([6, 5])
        for (let i = 1; i < panelCount(area.w); i++) {
          const at = x + i * (PANEL - PANEL_OVERLAP) * scale
          context.beginPath()
          context.moveTo(at, y)
          context.lineTo(at, y + h)
          context.stroke()
        }
        context.setLineDash([])
      }
    }
  } else {
    context.fillStyle = '#d9d2c4'
    context.fillRect(x, y, w, h)
  }
  for (const hole of wall.holes) {
    context.fillStyle = '#f7f5f0'
    context.strokeStyle = '#8b857a'
    context.lineWidth = 1.5
    const box = [
      left + hole.x * scale,
      floor - (hole.y + hole.h) * scale,
      hole.w * scale,
      hole.h * scale,
    ] as const
    context.fillRect(...box)
    context.strokeRect(...box)
  }
  context.strokeStyle = '#20211f'
  context.lineWidth = 1.5
  context.strokeRect(left, top, wall.width * scale, wall.height * scale)
}

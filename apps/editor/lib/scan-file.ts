import type { Object3D } from 'three'
import { ringOf, type Scan, ScanError, type ScanFitting, type ScanWall } from './room-scan'
import { insideRoom, type Point } from './room-shape'

// Reads what iPhone room scanning apps save: Apple's RoomPlan as JSON, or as a USDZ model whose parts are
// named Wall, Door, Window, Opening and Floor. Everything happens in the browser; the scan is not uploaded.

export const SCAN_TYPES = '.usdz,.json,model/vnd.usdz+zip,application/json'
const LARGEST = 80 * 1024 * 1024
type Spot = [number, number, number]

export async function readScan(file: File): Promise<Scan> {
  if (file.size > LARGEST)
    throw new ScanError(
      'This file is over 80 MB, so it is probably a photo scan. Save the room plan instead.',
    )
  const data = await file.arrayBuffer()
  const head = new Uint8Array(data, 0, Math.min(2, data.byteLength))
  if (head[0] === 0x50 && head[1] === 0x4b) {
    const { USDLoader } = await import('three/examples/jsm/loaders/USDLoader.js')
    let model: Object3D
    try {
      model = new USDLoader().parse(data)
    } catch (error) {
      console.error('Reading a scan failed', error)
      throw new ScanError('This file could not be opened. Save the scan again as USDZ or JSON.')
    }
    return scanFromModel(model)
  }
  let json: unknown
  try {
    json = JSON.parse(new TextDecoder().decode(data))
  } catch {
    throw new ScanError(
      'This is not a room scan. Choose a USDZ or JSON file saved by your scanning app.',
    )
  }
  return scanFromJson(json)
}

type Surface = { dimensions: number[]; transform: number[]; corners: Spot[] }

/** One of RoomPlan's flat surfaces: a size, where it stands, and its corners when it is not a rectangle. */
function surfaceOf(raw: unknown): Surface | null {
  const { dimensions, transform, polygonCorners } = (raw ?? {}) as Record<string, unknown>
  const numbers = (list: unknown) => (Array.isArray(list) ? list.flat(2) : []).map(Number)
  const [size, matrix] = [numbers(dimensions), numbers(transform)]
  if (
    size.length < 2 ||
    matrix.length !== 16 ||
    [...size, ...matrix].some((n) => !Number.isFinite(n))
  )
    return null
  const [w, h] = [size[0]! / 2, size[1]! / 2]
  const own = Array.isArray(polygonCorners) ? polygonCorners.map(numbers) : []
  const flat =
    own.length > 2 && own.every((p) => p.length >= 2 && p.every(Number.isFinite))
      ? own.map((p): Spot => [p[0]!, p[1]!, p[2] ?? 0])
      : ([
          [-w, -h, 0],
          [w, -h, 0],
          [w, h, 0],
          [-w, h, 0],
        ] as Spot[])
  const corners = flat.map(
    ([x, y, z]) =>
      [0, 1, 2].map(
        (row) => matrix[row]! * x + matrix[4 + row]! * y + matrix[8 + row]! * z + matrix[12 + row]!,
      ) as Spot,
  )
  return { dimensions: size, transform: matrix, corners }
}

export function scanFromJson(json: unknown): Scan {
  const room = (json ?? {}) as Record<string, unknown>
  const list = (key: string) =>
    (Array.isArray(room[key]) ? (room[key] as unknown[]) : [])
      .map(surfaceOf)
      .filter((one): one is Surface => one !== null)
  const pieces = (key: string, kind: ScanFitting['kind']) =>
    list(key)
      .map(({ corners }) => fittingOf(corners, kind))
      .filter((one) => one !== null)
  const floors = list('floors')
  return {
    walls: list('walls')
      .map(({ corners }) => wallOf(corners))
      .filter((wall) => wall !== null),
    fittings: [
      ...pieces('doors', 'door'),
      ...pieces('windows', 'window'),
      ...pieces('openings', 'opening'),
    ],
    floor:
      floors.length === 1 && floors[0]!.corners.length > 2
        ? floors[0]!.corners.map(([x, , z]): Point => [x, z])
        : undefined,
  }
}

const PART = /^(wall|door|window|opening)s?[_ -]?\d*(_grp)?(_\d+)*$/i

export function scanFromModel(model: Object3D): Scan {
  model.updateMatrixWorld(true)
  const walls: Spot[][] = []
  const fittings: ScanFitting[] = []
  model.traverse((node) => {
    const mesh = node as Object3D & { geometry?: { attributes: { position?: Reader } } }
    const position = mesh.geometry?.attributes.position
    if (!position) return
    let kind: string | undefined
    for (let part: Object3D | null = node; part && !kind; part = part.parent)
      kind = part.name.match(PART)?.[1]?.toLowerCase()
    if (!kind) return
    const e = node.matrixWorld.elements
    const spots = Array.from({ length: position.count }, (_, i): Spot => {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)]
      return [0, 1, 2].map((r) => e[r]! * x + e[4 + r]! * y + e[8 + r]! * z + e[12 + r]!) as Spot
    })
    if (kind === 'wall') walls.push(spots)
    else {
      const fitting = fittingOf(spots, kind as ScanFitting['kind'])
      if (fitting) fittings.push(fitting)
    }
  })
  return { walls: innerFaces(walls), fittings }
}
type Reader = {
  count: number
  getX(i: number): number
  getY(i: number): number
  getZ(i: number): number
}

/** The line on the plan that a set of points stands along, and how far they reach either side of it. */
function lineOf(spots: Spot[]) {
  const n = spots.length
  const [mx, mz] = [0, 2].map((k) => spots.reduce((sum, p) => sum + p[k]!, 0) / n) as Point
  let [xx, xz, zz] = [0, 0, 0]
  for (const [x, , z] of spots) {
    xx += (x - mx) ** 2
    xz += (x - mx) * (z - mz)
    zz += (z - mz) ** 2
  }
  const angle = Math.atan2(2 * xz, xx - zz) / 2
  const along: Point = [Math.cos(angle), Math.sin(angle)]
  const us = spots.map(([x, , z]) => (x - mx) * along[0] + (z - mz) * along[1])
  const vs = spots.map(([x, , z]) => (z - mz) * along[0] - (x - mx) * along[1])
  const at = (u: number, v: number): Point => [
    mx + along[0] * u - along[1] * v,
    mz + along[1] * u + along[0] * v,
  ]
  return {
    along,
    at,
    us,
    u0: Math.min(...us),
    u1: Math.max(...us),
    v0: Math.min(...vs),
    v1: Math.max(...vs),
    y0: Math.min(...spots.map((p) => p[1])),
    y1: Math.max(...spots.map((p) => p[1])),
  }
}

/** A wall along one side of its thickness (`v`), or down its middle. */
function wallOf(spots: Spot[], v?: number): ScanWall | null {
  const line = lineOf(spots)
  if (line.u1 - line.u0 < 0.1 || line.y1 - line.y0 < 0.3) return null
  const side = v ?? (line.v0 + line.v1) / 2
  return {
    from: line.at(line.u0, side),
    to: line.at(line.u1, side),
    bottom: line.y0,
    top: topEdge(spots.map((p, i): [number, number] => [line.us[i]! - line.u0, p[1]])),
  }
}

/** The outline over the top of some points, ignoring the doors and windows cut below it. */
function topEdge(points: [number, number][]) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || b[1] - a[1])
  const edge: [number, number][] = []
  for (const p of sorted) {
    // Points straight below another at the same place are the wall's own height, not its top.
    if (edge.length && p[0] - edge.at(-1)![0] < 0.01) {
      if (p[1] > edge.at(-1)![1]) edge.at(-1)![1] = p[1]
      continue
    }
    while (edge.length > 1) {
      const [a, b] = [edge.at(-2)!, edge.at(-1)!]
      if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) < 0) break
      edge.pop()
    }
    edge.push([...p])
  }
  return edge
}

function fittingOf(spots: Spot[], kind: ScanFitting['kind']): ScanFitting | null {
  const line = lineOf(spots)
  const [width, height] = [line.u1 - line.u0, line.y1 - line.y0]
  if (width < 0.2 || height < 0.2) return null
  return {
    kind,
    at: line.at((line.u0 + line.u1) / 2, (line.v0 + line.v1) / 2),
    along: line.along,
    width,
    height,
    bottom: line.y0,
  }
}

/** Walls in a model are solid. The room is measured between the sides that face into it. */
function innerFaces(solid: Spot[][]): ScanWall[] {
  const walls = solid.flatMap((spots) => {
    const wall = wallOf(spots)
    return wall ? [{ spots, wall }] : []
  })
  if (walls.length < 3) return walls.map(({ wall }) => wall)
  const { ring } = ringOf(walls.map(({ wall }) => wall))
  return walls.map(({ spots, wall }) => {
    const { at, u0, u1, v0, v1 } = lineOf(spots)
    if (v1 - v0 < 0.02) return wall
    const u = (u0 + u1) / 2
    const into = insideRoom({ polygon: ring }, ...at(u, v1 + 0.15))
    return wallOf(spots, into ? v1 : v0) ?? wall
  })
}

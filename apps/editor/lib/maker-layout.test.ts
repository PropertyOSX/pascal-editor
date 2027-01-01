import { describe, expect, test } from 'bun:test'
import cases from '../../../services/photo-render/maker-cases.json'
import { areaBounds, artworkMaterial, holesIn, roomWalls } from './artwork-on-wall'
import {
  artworkSpec,
  cropFor,
  mosaicGrid,
  panelCount,
  quality,
  runs,
  tilePlan,
} from './maker-layout'
import { blankRoom } from './property-scenes'

describe('layout matches the files the service makes', () => {
  test('runs, tiles and mosaic', () => {
    for (const c of cases.runs) expect(runs(c.length, c.size, c.gap)).toHaveLength(c.expect)
    const { tiles, mosaic } = cases
    const plan = tilePlan(tiles.w, tiles.h, tiles.tile, tiles.holes)
    expect(plan).toHaveLength(tiles.count)
    expect(plan.filter((tile) => tile.cut)).toHaveLength(tiles.cut)
    expect(mosaicGrid(mosaic.w, mosaic.h, mosaic.mosaic)).toEqual({
      columns: mosaic.columns,
      rows: mosaic.rows,
    })
    expect(panelCount(4)).toBe(9)
  })
})

describe('crop', () => {
  test('fills the area without stretching and stays inside the picture', () => {
    const crop = cropFor({ width: 1600, height: 900 }, { w: 4, h: 2.4 }, { zoom: 1.5, x: 1, y: 0 })
    expect((crop.w * 1600) / (crop.h * 900)).toBeCloseTo(4 / 2.4, 6)
    expect(crop.x + crop.w).toBeCloseTo(1, 9)
    expect(crop.y).toBe(0)
  })
  test('small pictures are marked', () => {
    expect(quality(8000, 4)).toBe('great')
    expect(quality(400, 4)).toBe('too_small')
  })
})

describe('on the wall', () => {
  const room = { width: 5, length: 4, height: 2.6, number: 1 }
  const graph = blankRoom(room)
  const nodes = graph.nodes as never
  const walls = roomWalls(nodes, room)
  const shaped = {
    ...room,
    shape: {
      cut: { corner: 'ne', width: 2, length: 1.5 },
      features: [{ id: 'f1', kind: 'chimney', wall: 's', from: 1.5, width: 1.6, depth: 0.4 }],
    },
  } as const
  const all = roomWalls(blankRoom(shaped as never).nodes as never, shaped as never)

  test('every face of an L with a chimney breast is its own wall, at its clear size', () => {
    expect(all.map((wall) => [wall.name, Number(wall.width.toFixed(3))])).toEqual([
      ['Wall 1', 3],
      ['Wall 2', 1.5],
      ['Wall 3', 2],
      ['Wall 4', 2.5],
      ['Wall 5, left alcove', 1.5],
      ['Wall 5, chimney breast, left side', 0.4],
      ['Wall 5, chimney breast, front', 1.6],
      ['Wall 5, chimney breast, right side', 0.4],
      ['Wall 5, right alcove', 1.9],
      ['Wall 6', 4],
    ])
  })

  test('four walls with their clear sizes, numbered like the wall buttons', () => {
    expect(walls.map((wall) => wall.index)).toEqual([0, 1, 2, 3])
    expect(walls.map((wall) => Number(wall.width.toFixed(3)))).toEqual([5, 4, 5, 4])
  })

  test('the picture reads left to right and the right way up on every wall', () => {
    const area = { x: 0.5, y: 0.4, w: 2, h: 1.5 }
    for (const wall of [...walls, ...all]) {
      const { repeat, offset } = artworkMaterial(wall, area, 'artwork-x', 'mural').texture
      const at = (across: number, up: number) => {
        const x = wall.corner.x + wall.right.x * across
        const z = wall.corner.z + wall.right.z * across
        // The same rule as applyWorldPlanarWallUVs.
        const n = wall.normal
        const u = Math.abs(n.x) >= Math.abs(n.z) ? (n.x >= 0 ? z : -z) : n.z >= 0 ? x : -x
        return [u * repeat[0] + offset[0], (1 - (wall.floor + up)) * repeat[1] + offset[1]]
      }
      expect(at(0.5, 0.4)[0]).toBeCloseTo(0, 2)
      expect(at(0.5, 0.4)[1]).toBeCloseTo(0, 2)
      expect(at(2.5, 1.9)[0]).toBeCloseTo(1, 2)
      expect(at(2.5, 1.9)[1]).toBeCloseTo(1, 2)
      const bounds = areaBounds(wall, area)
      expect(bounds.u1 - bounds.u0).toBeCloseTo(2, 6)
    }
  })

  test('a door standing on the level is measured from the top of the floor', () => {
    const door = { type: 'door', position: [1.05, 1, 0], width: 0.8, height: 2 }
    const north = walls[0]!
    const withDoor = {
      ...(nodes as Record<string, object>),
      door,
      [north.id]: { ...(nodes as Record<string, object>)[north.id], children: ['door'] },
    }
    const [hole] = roomWalls(withDoor as never, room)[0]!.holes
    expect(hole!.x).toBeCloseTo(0.6, 6)
    expect(hole!.y).toBe(0)
    expect(hole!.h).toBeCloseTo(2 - north.floor, 6)
  })

  test('openings are measured from the corner of the area', () => {
    const wall = { ...walls[0]!, holes: [{ x: 1, y: 0.9, w: 1, h: 1 }] }
    expect(holesIn(wall, { x: 0.5, y: 0.4, w: 2, h: 1.5 })).toEqual([
      { x: 0.5, y: 0.5, w: 1, h: 1 },
    ])
    expect(holesIn(wall, { x: 3, y: 0, w: 1, h: 1 })).toEqual([])
  })
})

test('a spec with far too many pieces is refused', () => {
  const spec = {
    sceneId: 'room-1',
    wall: 0,
    place: { x: 0, y: 0 },
    area: { w: 10, h: 3 },
    holes: [],
    crop: { x: 0, y: 0, w: 1, h: 1 },
    styles: ['mosaic'],
    tile: { w: 300, h: 300, grout: 3, colour: '#ffffff' },
    mosaic: { size: 10, grout: 1, colours: 12, colour: '#ffffff' },
  }
  expect(artworkSpec.safeParse(spec).success).toBe(false)
  expect(artworkSpec.safeParse({ ...spec, styles: ['tiles'] }).success).toBe(true)
})

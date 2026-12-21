import { describe, expect, test } from 'bun:test'
import { parseHex, recolour } from './showroom-recolour'

const pixel = (r: number, g: number, b: number) => new Uint8ClampedArray([r, g, b, 255])

describe('showroom recolour', () => {
  test('reads six digit hex colours only', () => {
    expect(parseHex('#2b3a52')).toEqual([43, 58, 82])
    expect(parseHex('red')).toBeNull()
    expect(parseHex('#fff')).toBeNull()
  })

  test('leaves everything outside the wall untouched', () => {
    const out = new Uint8ClampedArray(4)
    recolour(pixel(120, 130, 140), pixel(0, 0, 0), [43, 58, 82], out)
    expect([...out]).toEqual([120, 130, 140, 255])
  })

  test('a wall pixel takes the new colour and keeps its shading', () => {
    const lit = new Uint8ClampedArray(4)
    const shaded = new Uint8ClampedArray(4)
    // The same grey wall, once in light and once in shadow.
    recolour(pixel(190, 190, 190), pixel(255, 255, 255), [43, 58, 82], lit)
    recolour(pixel(100, 100, 100), pixel(255, 255, 255), [43, 58, 82], shaded)
    expect(lit[2]).toBeGreaterThan(lit[0]!)
    expect(shaded[0]).toBeLessThan(lit[0]!)
    expect(shaded[2]).toBeLessThan(lit[2]!)
  })

  test('a wall painted the same grey as the render does not change', () => {
    // 0.6 linear albedo is sRGB 203.
    const out = new Uint8ClampedArray(4)
    recolour(pixel(150, 150, 150), pixel(255, 255, 255), [203, 203, 203], out)
    expect(Math.abs(out[0]! - 150)).toBeLessThanOrEqual(1)
  })

  test('edge pixels blend between the old and new colour', () => {
    const out = new Uint8ClampedArray(4)
    recolour(pixel(190, 190, 190), pixel(128, 128, 128), [43, 58, 82], out)
    expect(out[0]).toBeLessThan(190)
    expect(out[0]).toBeGreaterThan(80)
  })
})

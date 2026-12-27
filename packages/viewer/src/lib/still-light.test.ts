import { describe, expect, test } from 'bun:test'
import { Object3D, PerspectiveCamera } from 'three'
import {
  STILL_LIGHT_DELAY_MS,
  STILL_LIGHT_PASSES,
  StillLightClock,
  viewSignature,
} from './still-light'

function finish(clock: StillLightClock, from: number): number {
  let now = from
  while (clock.due(now)) clock.advance(now++)
  return now
}

describe('StillLightClock', () => {
  test('does nothing while the view keeps changing', () => {
    const clock = new StillLightClock()
    for (let i = 0; i < 100; i++) {
      const now = i * 16
      clock.observe(i, now)
      expect(clock.due(now)).toBe(false)
      expect(clock.strength(now)).toBe(0)
    }
  })

  test('runs its passes once still, fades in, then rests', () => {
    const clock = new StillLightClock()
    clock.observe(1, 0)
    expect(clock.due(STILL_LIGHT_DELAY_MS - 1)).toBe(false)
    const end = finish(clock, STILL_LIGHT_DELAY_MS)
    expect(clock.pass).toBe(STILL_LIGHT_PASSES)
    expect(clock.busy(end)).toBe(true)
    expect(clock.strength(end + 10_000)).toBe(1)
    expect(clock.busy(end + 10_000)).toBe(false)
  })

  test('drops the light at once when the view moves', () => {
    const clock = new StillLightClock()
    clock.observe(1, 0)
    const end = finish(clock, STILL_LIGHT_DELAY_MS)
    clock.observe(2, end + 5000)
    expect(clock.strength(end + 5000)).toBe(0)
    expect(clock.due(end + 5000)).toBe(false)
  })
})

describe('viewSignature', () => {
  test('changes with the camera, an object or the scene version, and only then', () => {
    const camera = new PerspectiveCamera()
    const chair = new Object3D()
    const sign = (version = 0) => {
      camera.updateMatrixWorld()
      chair.updateMatrixWorld()
      return viewSignature(camera, [chair], [version])
    }
    const start = sign()
    expect(sign()).toBe(start)
    expect(sign(1)).not.toBe(start)
    chair.position.x = 0.01
    const moved = sign()
    expect(moved).not.toBe(start)
    camera.position.z = 1
    expect(sign()).not.toBe(moved)
  })
})

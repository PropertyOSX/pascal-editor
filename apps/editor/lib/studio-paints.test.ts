import { describe, expect, it } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { STUDIO_PAINTS } from './studio-paints'

const here = dirname(fileURLToPath(import.meta.url))
const publicDir = resolve(here, '../public')
const builtIn = readFileSync(resolve(here, '../../../packages/core/src/material-library.ts'), 'utf8')

describe('studio paints', () => {
  it('have unique ids that do not clash with the built-in library', () => {
    const ids = STUDIO_PAINTS.map((paint) => paint.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(builtIn.includes(`id: '${id}'`)).toBe(false)
  })

  it('offer a matt and a silk sheen for every colour', () => {
    const matt = STUDIO_PAINTS.filter((paint) => paint.id.startsWith('studio-paint-matt-'))
    const silk = STUDIO_PAINTS.filter((paint) => paint.id.startsWith('studio-paint-silk-'))
    expect(matt.length).toBeGreaterThan(0)
    expect(silk.length).toBe(matt.length)
    for (const paint of matt) {
      const roughness = paint.preset.mapProperties.roughness
      const silkTwin = silk.find((s) => s.id === paint.id.replace('-matt-', '-silk-'))
      expect(silkTwin).toBeDefined()
      expect(roughness).toBeGreaterThan(silkTwin!.preset.mapProperties.roughness)
    }
  })

  it('use real colours, sane sheen and map files that ship with the app', () => {
    for (const paint of STUDIO_PAINTS) {
      expect(paint.preset.mapProperties.color).toMatch(/^#[0-9a-f]{6}$/i)
      expect(paint.preset.mapProperties.roughness).toBeGreaterThan(0.2)
      expect(paint.preset.mapProperties.roughness).toBeLessThanOrEqual(1)
      for (const map of Object.values(paint.preset.maps)) {
        expect(existsSync(join(publicDir, map as string))).toBe(true)
      }
    }
  })
})

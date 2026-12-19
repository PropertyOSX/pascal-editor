import { describe, expect, it } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { STUDIO_ITEMS } from './studio-items'

const here = dirname(fileURLToPath(import.meta.url))
const publicDir = resolve(here, '../public')
const builtInCatalog = readFileSync(
  resolve(here, '../../../packages/editor/src/components/ui/item-catalog/catalog-items.tsx'),
  'utf8',
)

describe('studio items', () => {
  it('ship their model, thumbnail and a CC0 licence note', () => {
    for (const item of STUDIO_ITEMS) {
      for (const url of [item.src, item.thumbnail]) {
        expect(url.startsWith('/items/')).toBe(true)
        expect(existsSync(join(publicDir, url))).toBe(true)
      }
      const readme = join(publicDir, dirname(item.src), 'README.md')
      expect(readFileSync(readme, 'utf8')).toContain('CC0 1.0')
    }
  })

  it('do not reuse a built-in item id', () => {
    for (const item of STUDIO_ITEMS) {
      expect(builtInCatalog.includes(`id: '${item.id}'`)).toBe(false)
    }
    expect(new Set(STUDIO_ITEMS.map((item) => item.id)).size).toBe(STUDIO_ITEMS.length)
  })

  it('list sane dimensions', () => {
    for (const item of STUDIO_ITEMS) {
      for (const metres of item.dimensions ?? []) {
        expect(metres).toBeGreaterThan(0.2)
        expect(metres).toBeLessThan(3)
      }
    }
  })
})

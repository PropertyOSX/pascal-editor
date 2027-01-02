import { describe, expect, test } from 'bun:test'
import type { AssetInput, MaterialCatalogItem } from '@pascal-app/core'
import {
  actionsFor,
  type BrochureFilters,
  colourFamily,
  filterEntries,
  filterOptions,
  itemEntries,
  NO_FILTERS,
  PAGE_SIZE,
  pageCount,
  pageOf,
  paintEntries,
  priceText,
} from './brochure-model'
import { cataloguePrices } from './catalogue-prices'

const paint = (id: string, label: string, color: string, roughness: number, surfaces: string[]) =>
  ({
    id,
    label,
    category: 'colors',
    surfaces,
    previewColor: color,
    preset: { maps: {}, mapProperties: { roughness } },
  }) as unknown as MaterialCatalogItem

const MATERIALS = [
  paint('a', 'Matt Sage', '#a3ad98', 0.93, ['wall', 'ceiling']),
  paint('b', 'Silk Deep Navy', '#2b3a52', 0.42, ['wall']),
  paint('c', 'Matt Chalk', '#ebe8e1', 0.93, ['wall', 'ceiling', 'floor']),
]
const ASSETS = [
  {
    id: 'mid-century-lounge-chair',
    name: 'Mid Century Lounge Chair',
    category: 'furniture',
    thumbnail: '/t.webp',
    src: '/m.glb',
    dimensions: [1, 1, 1],
    tags: ['chair'],
  },
  {
    id: 'unpriced',
    name: 'Floor Lamp',
    category: 'lighting',
    thumbnail: '/t.webp',
    src: '/m.glb',
    dimensions: [1, 1, 1],
  },
] as unknown as AssetInput[]

const entries = [...paintEntries(MATERIALS), ...itemEntries(ASSETS)]
const filters = (change: Partial<BrochureFilters>) => ({ ...NO_FILTERS, ...change })

describe('brochure model', () => {
  test('puts swatches into plain colour families', () => {
    expect(colourFamily('#a3ad98')).toBe('Green')
    expect(colourFamily('#2b3a52')).toBe('Blue')
    expect(colourFamily('#ebe8e1')).toBe('White')
    expect(colourFamily('#3b3d40')).toBe('Grey')
    expect(colourFamily(undefined)).toBeNull()
    expect(colourFamily('navy')).toBeNull()
  })

  test('searches names and filters by category, colour family, finish and favourites', () => {
    const none = new Set<string>()
    expect(filterEntries(entries, filters({ search: 'navy' }), none).map((e) => e.id)).toEqual([
      'b',
    ])
    expect(
      filterEntries(entries, filters({ category: 'lighting' }), none).map((e) => e.id),
    ).toEqual(['unpriced'])
    expect(filterEntries(entries, filters({ family: 'Green' }), none).map((e) => e.id)).toEqual([
      'a',
    ])
    expect(filterEntries(entries, filters({ finish: 'Silk' }), none).map((e) => e.id)).toEqual([
      'b',
    ])
    expect(
      filterEntries(entries, filters({ favouritesOnly: true }), new Set(['c'])).map((e) => e.id),
    ).toEqual(['c'])
  })

  test('a colour or finish filter never matches an item', () => {
    expect(
      filterEntries(entries, filters({ family: 'Green' }), new Set()).some(
        (e) => e.kind === 'item',
      ),
    ).toBe(false)
  })

  test('shows a filter only when the entries can fill it', () => {
    expect(filterOptions(paintEntries(MATERIALS.slice(0, 1))).finishes).toEqual([])
    expect(filterOptions(entries).finishes).toEqual(['Matt', 'Silk'])
    expect(filterOptions(entries).categories).toEqual(['colors', 'furniture', 'lighting'])
  })

  test('sorts and pages', () => {
    const sorted = filterEntries(entries, filters({ sort: 'name-desc' }), new Set())
    expect(sorted[0]!.name >= sorted.at(-1)!.name).toBe(true)
    const many = Array.from({ length: PAGE_SIZE * 2 + 1 }, (_, i) => i)
    expect(pageCount(many.length)).toBe(3)
    expect(pageOf(many, 2)).toEqual([PAGE_SIZE * 2])
    expect(pageCount(0)).toBe(1)
  })

  test('offers only the actions that fit the entry', () => {
    const [sage, navy, chalk, chair] = [entries[0]!, entries[1]!, entries[2]!, entries[3]!]
    expect(actionsFor(sage).map((a) => a.id)).toEqual(['wall', 'walls', 'ceiling'])
    expect(actionsFor(navy).map((a) => a.id)).toEqual(['wall', 'walls'])
    expect(actionsFor(chalk).map((a) => a.id)).toEqual(['wall', 'walls', 'ceiling', 'floor'])
    expect(actionsFor(chair).map((a) => a.id)).toEqual(['place'])
  })

  test('a missing price says so', () => {
    expect(priceText(entries[3]!, { ...cataloguePrices(), item: () => 89900 })).toBe('£899.00')
    expect(priceText(entries[4]!, cataloguePrices())).toBe('Price on request')
    expect(priceText(entries[0]!, cataloguePrices())).toBe('Price on request')
  })
})

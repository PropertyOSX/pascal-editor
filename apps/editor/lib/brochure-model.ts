import type { AssetInput, MaterialCatalogItem } from '@pascal-app/core'
import type { Prices } from './catalogue-prices'
import type { FittedFeature } from './feature'

// What the brochure shows, built only from what the catalogue really holds. A filter appears only
// when the entries carry what it needs; a missing price is "Price on request", never a guess.
export type PaintSurface = 'wall' | 'ceiling' | 'floor'

export type BrochureEntry =
  | {
      kind: 'paint'
      id: string
      name: string
      category: string
      colour: string | null
      family: string | null
      finish: string | null
      description: string | null
      surfaces: PaintSurface[]
      material: MaterialCatalogItem
    }
  | {
      kind: 'item'
      id: string
      name: string
      category: string
      thumbnail: string
      dimensions: [number, number, number]
      tags: string[]
      asset: AssetInput
    }
  | {
      kind: 'feature'
      id: string
      name: string
      category: string
      tags: string[]
      feature: FittedFeature
    }

export const PAGE_SIZE = 12

/** A plain colour family for a swatch, or null when the colour is missing or not a six digit hex. */
export function colourFamily(hex: string | undefined): string | null {
  const match = hex ? /^#([0-9a-f]{6})$/i.exec(hex) : null
  if (!match) return null
  const value = Number.parseInt(match[1]!, 16)
  const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((c) => c / 255) as [
    number,
    number,
    number,
  ]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const lightness = (max + min) / 2
  const spread = max - min
  if (spread < 0.08 || lightness > 0.93 || lightness < 0.06)
    return lightness > 0.85 ? 'White' : lightness < 0.12 ? 'Black' : 'Grey'
  const saturation = spread / (1 - Math.abs(2 * lightness - 1))
  if (saturation < 0.1) return lightness > 0.6 ? 'Stone' : 'Grey'
  let hue: number
  if (max === r) hue = ((g - b) / spread + 6) % 6
  else if (max === g) hue = (b - r) / spread + 2
  else hue = (r - g) / spread + 4
  hue *= 60
  if (hue < 15 || hue >= 345) return 'Red'
  if (hue < 45) return lightness > 0.55 ? 'Stone' : 'Orange'
  if (hue < 70) return 'Yellow'
  if (hue < 165) return 'Green'
  if (hue < 255) return 'Blue'
  return 'Purple'
}

const finishOf = (material: MaterialCatalogItem): string | null => {
  const properties = material.preset.mapProperties as { roughness?: unknown } | undefined
  const roughness = properties?.roughness
  if (typeof roughness !== 'number') return null
  return roughness > 0.8 ? 'Matt' : roughness > 0.3 ? 'Silk' : 'Gloss'
}

const paintSurfaces = (material: MaterialCatalogItem): PaintSurface[] => {
  const surfaces = (material.surfaces ?? []) as string[]
  return (['wall', 'ceiling', 'floor'] as const).filter((surface) => surfaces.includes(surface))
}

export function paintEntries(materials: readonly MaterialCatalogItem[]): BrochureEntry[] {
  return materials.map((material) => ({
    kind: 'paint' as const,
    id: material.id,
    name: material.label,
    category: material.category,
    colour: material.previewColor ?? null,
    family: colourFamily(material.previewColor),
    finish: finishOf(material),
    description: material.description ?? null,
    surfaces: paintSurfaces(material),
    material,
  }))
}

export function itemEntries(assets: readonly AssetInput[]): BrochureEntry[] {
  return assets.map((asset) => ({
    kind: 'item' as const,
    id: asset.id,
    name: asset.name,
    category: asset.category,
    thumbnail: asset.thumbnail,
    dimensions: asset.dimensions as [number, number, number],
    tags: asset.tags ?? [],
    asset,
  }))
}

const sentence = (code: string) => {
  const words = code.replaceAll('_', ' ').replace(/\btv\b/, 'TV')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function featureEntries(features: readonly FittedFeature[]): BrochureEntry[] {
  return features.map((feature) => ({
    kind: 'feature' as const,
    id: feature.id,
    name: feature.name,
    category: sentence(feature.category),
    tags: [...feature.roomTypes, ...feature.styles].map(sentence),
    feature,
  }))
}

export type BrochureFilters = {
  search: string
  category: string
  family: string
  finish: string
  favouritesOnly: boolean
  sort: 'name' | 'name-desc'
}

export const NO_FILTERS: BrochureFilters = {
  search: '',
  category: '',
  family: '',
  finish: '',
  favouritesOnly: false,
  sort: 'name',
}

export function filterEntries(
  entries: readonly BrochureEntry[],
  filters: BrochureFilters,
  favourites: ReadonlySet<string>,
): BrochureEntry[] {
  const search = filters.search.trim().toLowerCase()
  const kept = entries.filter((entry) => {
    if (filters.favouritesOnly && !favourites.has(entry.id)) return false
    if (filters.category && entry.category !== filters.category) return false
    if (filters.family && (entry.kind !== 'paint' || entry.family !== filters.family)) return false
    if (filters.finish && (entry.kind !== 'paint' || entry.finish !== filters.finish)) return false
    if (!search) return true
    const text = [entry.name, entry.category, entry.kind === 'paint' ? '' : entry.tags.join(' ')]
    return text.join(' ').toLowerCase().includes(search)
  })
  kept.sort((a, b) => a.name.localeCompare(b.name))
  return filters.sort === 'name-desc' ? kept.reverse() : kept
}

/** The values a filter can take, from the entries themselves; empty means the filter is not shown. */
export function filterOptions(entries: readonly BrochureEntry[]) {
  const unique = (values: (string | null)[]) =>
    [...new Set(values.filter((value): value is string => Boolean(value)))].sort()
  const paints = entries.filter((entry) => entry.kind === 'paint')
  const families = unique(paints.map((entry) => (entry.kind === 'paint' ? entry.family : null)))
  const finishes = unique(paints.map((entry) => (entry.kind === 'paint' ? entry.finish : null)))
  return {
    categories: unique(entries.map((entry) => entry.category)),
    families: families.length > 1 ? families : [],
    finishes: finishes.length > 1 ? finishes : [],
  }
}

export const pageCount = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE))
export const pageOf = <T>(list: readonly T[], page: number) =>
  list.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

export type ApplyAction =
  | { id: 'wall'; label: string }
  | { id: 'walls'; label: string }
  | { id: 'ceiling'; label: string }
  | { id: 'floor'; label: string }
  | { id: 'place'; label: string }

/** The buttons that make sense for this entry; nothing is offered that the studio cannot do with it. */
export function actionsFor(entry: BrochureEntry): ApplyAction[] {
  if (entry.kind === 'item') return [{ id: 'place', label: 'Place in room' }]
  if (entry.kind === 'feature') return []
  const actions: ApplyAction[] = []
  if (entry.surfaces.includes('wall')) {
    actions.push({ id: 'wall', label: 'Apply to selected wall' })
    actions.push({ id: 'walls', label: 'Apply to all walls' })
  }
  if (entry.surfaces.includes('ceiling')) actions.push({ id: 'ceiling', label: 'Apply to ceiling' })
  if (entry.surfaces.includes('floor')) actions.push({ id: 'floor', label: 'Apply to floor' })
  return actions
}

export function priceText(entry: BrochureEntry, prices: Prices): string {
  // What a feature costs depends on the wall, so the price is beside each wall.
  if (entry.kind === 'feature') return 'Made to fit'
  if (entry.kind !== 'item') return 'Price on request'
  const pence = prices.item(entry.id)
  return pence === null ? 'Price on request' : `£${(pence / 100).toFixed(2)}`
}

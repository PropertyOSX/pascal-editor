import type { AssetInput, MaterialCatalogItem } from '@pascal-app/core'
import { type FittedFeature, readFeature, readStyle, type StudioStyle } from './feature'

// The Cocoon back office publishes the items customers may use as a paged manifest. The studio
// asks for it and shows what comes back next to its own pieces. Nothing is read from Cocoon's
// database directly, and anything not served from Cocoon's own address is dropped.
export type StudioCatalogue = {
  assets: AssetInput[]
  materials: MaterialCatalogItem[]
  features: FittedFeature[]
  styles: StudioStyle[]
}
export const EMPTY_CATALOGUE: StudioCatalogue = {
  assets: [],
  materials: [],
  features: [],
  styles: [],
}

const MAX_PAGES = 20

/** The Cocoon address from the environment, or null (the link is off) when unset or not https. */
export function catalogueOrigin(value: string | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url.origin : null
  } catch {
    return null
  }
}

const onOrigin = (value: unknown, origin: string) =>
  typeof value === 'string' && value.startsWith(`${origin}/`)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function goodAsset(value: unknown, origin: string): value is AssetInput {
  if (!isRecord(value)) return false
  const { id, name, category, src, thumbnail, floorPlanUrl, dimensions } = value
  return (
    typeof id === 'string' &&
    typeof name === 'string' &&
    typeof category === 'string' &&
    onOrigin(src, origin) &&
    onOrigin(thumbnail, origin) &&
    (floorPlanUrl === undefined || onOrigin(floorPlanUrl, origin)) &&
    Array.isArray(dimensions) &&
    dimensions.length === 3 &&
    dimensions.every((side) => typeof side === 'number' && side > 0 && Number.isFinite(side))
  )
}

function goodMaterial(value: unknown, origin: string): value is MaterialCatalogItem {
  if (!isRecord(value)) return false
  const { id, label, category, surfaces, preset } = value
  if (typeof id !== 'string' || typeof label !== 'string' || typeof category !== 'string')
    return false
  if (!Array.isArray(surfaces) || !surfaces.length) return false
  const maps = isRecord(preset) && isRecord(preset.maps) ? preset.maps : {}
  return Object.values(maps).every((url) => onOrigin(url, origin))
}

export function acceptManifestPage(page: unknown, origin: string) {
  if (!isRecord(page) || page.version !== 1) throw new Error('Unknown catalogue format')
  const assets = Array.isArray(page.assets) ? page.assets : []
  const materials = Array.isArray(page.materials) ? page.materials : []
  const next = typeof page.next === 'string' && page.next ? page.next : null
  return {
    // Cocoon asks for a ceiling piece to be drawn the way it hangs.
    assets: assets
      .filter((asset) => goodAsset(asset, origin))
      .map((asset) => (asset.attachTo === 'ceiling' ? { ...asset, hangs: true } : asset)),
    materials: materials.filter((material) =>
      goodMaterial(material, origin),
    ) as MaterialCatalogItem[],
    dropped: assets.length + materials.length,
    next,
  }
}

type Fetcher = (url: string) => Promise<{ ok: boolean; json: () => Promise<unknown> }>

/** A list Cocoon may not publish yet. Without it the studio is as it was, so a fault only leaves it out. */
async function optionalList<T>(
  origin: string,
  fetcher: Fetcher,
  brand: string,
  key: 'features' | 'styles',
  read: (value: unknown, origin: string) => T | null,
): Promise<T[]> {
  const found: T[] = []
  let after: string | null = null
  try {
    for (let pages = 0; pages < MAX_PAGES; pages++) {
      const query = new URLSearchParams({ brand })
      if (after) query.set('after', after)
      const response = await fetcher(`${origin}/api/catalogue/${key}?${query}`)
      if (!response.ok) return []
      const page = await response.json()
      if (!isRecord(page) || page.version !== 1 || !Array.isArray(page[key])) return []
      found.push(
        ...page[key].flatMap((one) => {
          const good = read(one, origin)
          return good ? [good] : []
        }),
      )
      after = typeof page.next === 'string' && page.next ? page.next : null
      if (!after) break
    }
  } catch {
    return []
  }
  return found
}

/** Every published item for the brand, page by page, keeping the ones that pass the checks. */
export async function fetchStudioCatalogue(
  origin: string,
  fetcher: Fetcher,
  brand = 'decoratus',
): Promise<StudioCatalogue> {
  const extras = Promise.all([
    optionalList(origin, fetcher, brand, 'features', readFeature),
    optionalList(origin, fetcher, brand, 'styles', readStyle),
  ])
  const result = { assets: [] as AssetInput[], materials: [] as MaterialCatalogItem[] }
  let after: string | null = null
  for (let pages = 0; pages < MAX_PAGES; pages++) {
    const query = new URLSearchParams({ brand })
    if (after) query.set('after', after)
    const response = await fetcher(`${origin}/api/catalogue/manifest?${query}`)
    if (!response.ok) throw new Error('The catalogue is not available')
    const page = acceptManifestPage(await response.json(), origin)
    result.assets.push(...page.assets)
    result.materials.push(...page.materials)
    if (!page.next) break
    after = page.next
  }
  const [features, styles] = await extras
  return { ...result, features, styles }
}

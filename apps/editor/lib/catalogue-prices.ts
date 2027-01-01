import type { Recipe } from '@pascal-app/core/procedural-items'
import { type FittedFeature, featureRefOf, priceFeature, readOffer, withVat } from './feature'
import type { StudioCatalogue } from './studio-catalogue'
import { priceInPence } from './studio-prices'

export type Prices = {
  /** One of a product, VAT included; null is "Price on request". */
  item: (assetId: string) => number | null
  /** A feature as it stands in the room, supplied and fitted; null is "Price on request". */
  feature: (node: PlacedFeature) => number | null
}
type PlacedFeature = {
  type: string
  metadata?: unknown
  recipe?: unknown
  parameters?: unknown
  slots?: Record<string, string>
}

const NONE: Pick<StudioCatalogue, 'assets' | 'materials' | 'features'> = {
  assets: [],
  materials: [],
  features: [],
}

/** What things cost now, from what Cocoon publishes. Nothing is guessed: a gap in the facts is no price. */
export function cataloguePrices({ assets, materials, features } = NONE): Prices {
  const items = new Map(
    assets.map((asset) => {
      const offer = readOffer(asset)
      const single = offer?.unit === 'each' && offer.packQuantity === 1
      const pence = offer && single ? withVat(offer) : null
      return [asset.id, pence === null ? null : Math.round(pence)] as const
    }),
  )
  const finishes = new Map(
    materials.map((material) => {
      const offer = readOffer(material)
      return [
        material.id,
        offer ? [offer.salePence, offer.packQuantity, offer.unit, offer.vatIncluded].join('/') : '',
      ]
    }),
  )
  const byId = new Map<string, FittedFeature>(features.map((feature) => [feature.id, feature]))
  return {
    item: (id) => (items.has(id) ? items.get(id)! : priceInPence(id)),
    feature: (node) => {
      const ref = featureRefOf(node)
      const feature = ref && byId.get(ref.id)
      // A feature that has changed since it was placed is not the one its price is for.
      if (!feature || feature.version !== ref.version) return null
      try {
        const { pence } = priceFeature(
          feature,
          {
            recipe: node.recipe as Recipe,
            parameters: node.parameters as Record<string, number>,
            slots: node.slots,
          },
          // A finish without a price is unlike every other, so choosing it asks for a price.
          (id) => finishes.get(id) || id,
        )
        return pence
      } catch {
        return null
      }
    },
  }
}

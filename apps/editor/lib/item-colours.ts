import type { MaterialCatalogItem } from '@pascal-app/core'
import { slotLabelFromId } from '@pascal-app/core'

// What a customer may make each part of a piece in. A model names its parts ("slot_fabric"), and a part is
// offered the finishes that suit it first: fabric on a cushion, timber on a leg, stone on a worktop.

type Group = 'fabric' | 'wood' | 'stone' | 'metal' | 'colour'
const LABELS: Record<string, string> = {
  fabric: 'Fabric',
  cushion: 'Scatter cushions',
  headboard: 'Headboard',
  bedding: 'Bedding',
  throw: 'Throw',
  doors: 'Doors',
  cabinet: 'Cabinet',
  handles: 'Handles',
  worktop: 'Worktop',
  top: 'Top',
  base: 'Base',
  legs: 'Legs',
  rug: 'Rug',
  pattern: 'Rug pattern',
  shade: 'Shade',
  shade2: 'Shade',
  body: 'Body',
  body_two: 'Small vase',
}
const SUITS: [RegExp, Group[]][] = [
  [/^(fabric|cushion|headboard|bedding|throw|rug|pattern|shade|seat|upholstery)$/, ['fabric']],
  [/^(metal|handles?|frame)$/, ['metal']],
  [/^(top|worktop)$/, ['stone', 'wood']],
  [/^(doors?|cabinet)$/, ['colour', 'wood']],
  [/^(wood|base|legs?)$/, ['wood', 'metal']],
]
const ANY: Group[] = ['colour', 'stone', 'wood', 'metal', 'fabric']

function groupOf(one: MaterialCatalogItem): Group {
  if (['fabric', 'leather', 'carpet'].includes(one.category)) return 'fabric'
  if (one.category === 'wood') return 'wood'
  if (['stone', 'tile', 'concrete'].includes(one.category)) return 'stone'
  const metal = one.category === 'metal' || (one.preset?.mapProperties?.metalness ?? 0) > 0.5
  return metal ? 'metal' : 'colour'
}

export type PartColours = {
  slot: string
  label: string
  suits: MaterialCatalogItem[]
  others: MaterialCatalogItem[]
}

export function partColours(
  slots: readonly string[],
  materials: readonly MaterialCatalogItem[],
): PartColours[] {
  const usable = materials.filter((one) => one.surfaces?.includes('furniture'))
  const names = Object.keys(LABELS)
  const place = (slot: string) => (names.includes(slot) ? names.indexOf(slot) : names.length)
  return [...new Set(slots)]
    .sort((a, b) => place(a) - place(b))
    .map((slot) => {
    const groups = SUITS.find(([name]) => name.test(slot))?.[1] ?? ANY
    const rank = (one: MaterialCatalogItem) => groups.indexOf(groupOf(one))
    return {
      slot,
      label: LABELS[slot] ?? slotLabelFromId(slot),
      suits: usable.filter((one) => rank(one) >= 0).sort((a, b) => rank(a) - rank(b)),
      others: usable.filter((one) => rank(one) < 0),
    }
  })
}

import { evaluateRecipe, parseRecipe, type Recipe } from '@pascal-app/core/procedural-items'

// Features as the Cocoon back office publishes them: a drawing that works out its own parts at any
// size, the sizes it may be made in, the finishes it may be made with, and what it is built from.

export type Offer = {
  salePence: number
  unit: string
  packQuantity: number
  vatIncluded: boolean | null
}
type Limit = { min: number | null; max: number | null }
type MaterialRule = 'fixed' | 'part_count' | 'part_length' | 'part_area'
export type FeatureMaterialLine = {
  name: string
  variantId: string
  packCode: string | null
  rule: MaterialRule
  partId: string | null
  shapeId: string | null
  axes: string | null
  quantity: number | null
  quantityUnit: string
  wastagePercent: number | null
  offer: Offer | null
}
export type FittedFeature = {
  id: string
  version: number
  name: string
  description: string
  category: string
  roomTypes: string[]
  styles: string[]
  pictures: { url: string; alt: string }[]
  limitsMm: { width: Limit; height: Limit; depth: Limit }
  recipe: unknown
  allowedFinishes: { partId: string; slotId: string; finishAssetIds: string[] }[]
  materials: FeatureMaterialLine[]
  fitting: {
    minutes: number | null
    rate: { saleMinor: number; unit: string } | null
    electricianNeeded: boolean | null
    siteMeasureNeeded: boolean | null
  }
}

export type StyleRequirement = { productType: string; surface: string; min: number; max: number }
export type StudioStyle = {
  id: string
  code: string
  name: string
  description: string
  palette: string[]
  preferredMaterials: string[]
  rooms: { roomType: string; requirements: StyleRequirement[] }[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const records = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : [])
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const texts = (value: unknown) =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []
const number = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null
const flag = (value: unknown) => (typeof value === 'boolean' ? value : null)
const RULES: readonly string[] = ['fixed', 'part_count', 'part_length', 'part_area']

export function readOffer(value: unknown): Offer | null {
  if (!isRecord(value)) return null
  const [salePence, packQuantity] = [number(value.salePence), number(value.packQuantity)]
  if (salePence === null || !Number.isSafeInteger(salePence) || salePence < 0) return null
  if (!packQuantity || packQuantity < 0) return null
  return { salePence, packQuantity, unit: text(value.unit), vatIncluded: flag(value.vatIncluded) }
}

const limit = (value: unknown): Limit =>
  isRecord(value) ? { min: number(value.min), max: number(value.max) } : { min: null, max: null }

/** A published feature the studio can draw and fit, or null for one it cannot. */
export function readFeature(value: unknown, origin: string): FittedFeature | null {
  if (!isRecord(value)) return null
  const [id, name, version] = [text(value.id), text(value.name), number(value.version)]
  if (!id || !name || version === null) return null
  const limits = isRecord(value.limitsMm) ? value.limitsMm : {}
  const limitsMm = {
    width: limit(limits.width),
    height: limit(limits.height),
    depth: limit(limits.depth),
  }
  for (const side of [limitsMm.width, limitsMm.height])
    if (side.min === null || side.max === null || side.min > side.max) return null
  try {
    const recipe = parseRecipe(value.recipe)
    if (!['width', 'height'].every((key) => recipe.parameters.some((one) => one.id === key)))
      return null
    evaluateRecipe(recipe)
  } catch {
    return null
  }
  const fitting = isRecord(value.fitting) ? value.fitting : {}
  const rate = isRecord(fitting.rate) ? fitting.rate : null
  const saleMinor = number(rate?.saleMinor)
  return {
    id,
    name,
    version,
    description: text(value.description),
    category: text(value.category),
    roomTypes: texts(value.roomTypes),
    styles: texts(value.styles),
    pictures: records(value.pictures)
      .map((one) => ({ url: text(one.url), alt: text(one.alt) }))
      .filter((one) => one.url.startsWith(`${origin}/`)),
    limitsMm,
    recipe: value.recipe,
    allowedFinishes: records(value.allowedFinishes).map((one) => ({
      partId: text(one.partId),
      slotId: text(one.slotId),
      finishAssetIds: texts(one.finishAssetIds),
    })),
    materials: records(value.materials).map((one) => ({
      name: text(one.name),
      variantId: text(one.variantId),
      packCode: text(one.packCode) || null,
      // An unknown rule is kept, without a quantity, so the feature is never priced as if it were not there.
      rule: (RULES.includes(text(one.rule)) ? one.rule : 'fixed') as MaterialRule,
      partId: text(one.partId) || null,
      shapeId: text(one.shapeId) || null,
      axes: text(one.axes) || null,
      quantity: RULES.includes(text(one.rule)) ? number(one.quantity) : null,
      quantityUnit: text(one.quantityUnit),
      wastagePercent: number(one.wastagePercent),
      offer: readOffer(one.offer),
    })),
    fitting: {
      minutes: number(fitting.minutes),
      rate: saleMinor === null ? null : { saleMinor, unit: text(rate?.unit) },
      electricianNeeded: flag(fitting.electricianNeeded),
      siteMeasureNeeded: flag(fitting.siteMeasureNeeded),
    },
  }
}

export function readStyle(value: unknown): StudioStyle | null {
  if (!isRecord(value) || !text(value.id) || !text(value.code) || !text(value.name)) return null
  return {
    id: text(value.id),
    code: text(value.code),
    name: text(value.name),
    description: text(value.description),
    palette: texts(value.palette).filter((hex) => /^#[0-9a-f]{6}$/i.test(hex)),
    preferredMaterials: texts(value.preferredMaterials),
    rooms: records(value.rooms).map((room) => ({
      roomType: text(room.roomType),
      requirements: records(room.requirements).map((one) => ({
        productType: text(one.productType),
        surface: text(one.surface),
        min: number(one.min) ?? 0,
        max: number(one.max) ?? 0,
      })),
    })),
  }
}

/** What a placed feature remembers of the one it was made from. */
export type FeatureRef = { id: string; version: number }
type PlacedNode = { type: string; metadata?: unknown }

export function featureRefOf(node: PlacedNode): FeatureRef | null {
  if (node.type !== 'procedural-item' || !isRecord(node.metadata)) return null
  const ref = node.metadata.feature
  if (!isRecord(ref) || typeof ref.id !== 'string' || typeof ref.version !== 'number') return null
  return { id: ref.id, version: ref.version }
}

const VAT = 1.2
const unitOf = (unit: string) => (unit === 'm²' ? 'm2' : unit)

/** What the customer pays for one pack, VAT included, or null when it is not known whether VAT is in it. */
export const withVat = (offer: Offer): number | null =>
  offer.vatIncluded === null ? null : offer.salePence * (offer.vatIncluded ? 1 : VAT)

type Evaluated = ReturnType<typeof evaluateRecipe>

/** How much of a material the feature takes at this size, in the unit of the line; null when it cannot be told. */
function measure(line: FeatureMaterialLine, built: Evaluated): number | null {
  if (line.quantity === null || !(line.quantity > 0)) return null
  if (line.rule === 'fixed') return line.quantity
  const shapes = built.shapes.filter((shape) => shape.partId === line.partId)
  if (line.rule === 'part_count')
    return new Set(shapes.map((shape) => shape.id.split(':')[1])).size * line.quantity
  const axes = [...(line.axes ?? '')].map((axis) => 'xyz'.indexOf(axis))
  if (axes.length !== (line.rule === 'part_length' ? 1 : 2) || axes.includes(-1)) return null
  const own = shapes.filter((shape) => shape.id.split(':')[2] === line.shapeId)
  if (!own.length) return null
  return (
    own.reduce((sum, shape) => sum + axes.reduce((size, axis) => size * shape.size[axis]!, 1), 0) *
    line.quantity
  )
}

export type FeaturePrice = {
  /** Supply and fit, VAT included; null when any part of it has no price. */
  pence: number | null
  materials: { name: string; quantity: number; unit: string; packs: number; pence: number }[]
  fittingPence: number | null
}

function fittingPence(
  { minutes, rate }: FittedFeature['fitting'],
  width: number,
  height: number,
): number | null {
  if (!rate) return null
  const each = { each: 1, m: width, m2: width * height }[rate.unit]
  if (each !== undefined) return Math.round(rate.saleMinor * each)
  // Time is charged as the time it takes; a day is eight hours.
  const perMinute = { hour: 1 / 60, day: 1 / 480 }[rate.unit]
  return perMinute === undefined || minutes === null
    ? null
    : Math.round(rate.saleMinor * minutes * perMinute)
}

/** A finish whose price is not the same as its alternatives changes the cost by an amount we do not hold. */
function finishChangesPrice(
  feature: FittedFeature,
  slots: Record<string, string>,
  finishPrice: (assetId: string) => string,
) {
  return Object.entries(slots).some(([slotId, ref]) => {
    const allowed = feature.allowedFinishes
      .filter((one) => one.slotId === slotId)
      .flatMap((one) => one.finishAssetIds)
    if (!allowed.includes(ref.replace(/^library:/, ''))) return true
    return new Set(allowed.map(finishPrice)).size > 1
  })
}

/** Count the parts, add the waste, round up to whole packs, then add the fitting. */
export function priceFeature(
  feature: FittedFeature,
  placed: { recipe: Recipe; parameters: Record<string, number>; slots?: Record<string, string> },
  finishPrice: (assetId: string) => string = () => '',
): FeaturePrice {
  const built = evaluateRecipe(placed.recipe, placed.parameters)
  const needs = new Map<string, { line: FeatureMaterialLine; quantity: number }>()
  let known =
    feature.materials.length > 0 && !finishChangesPrice(feature, placed.slots ?? {}, finishPrice)
  for (const line of feature.materials) {
    const amount = measure(line, built)
    const same = line.offer && unitOf(line.offer.unit) === unitOf(line.quantityUnit)
    if (amount === null || line.wastagePercent === null || !same) {
      known = false
      continue
    }
    const key = `${line.variantId}/${line.packCode ?? ''}`
    const need = needs.get(key) ?? { line, quantity: 0 }
    need.quantity += amount * (1 + line.wastagePercent / 100)
    needs.set(key, need)
  }
  const materials = [...needs.values()].flatMap(({ line, quantity }) => {
    const each = withVat(line.offer!)
    if (each === null) {
      known = false
      return []
    }
    const packs = Math.ceil(quantity / line.offer!.packQuantity - 1e-9)
    return [
      {
        name: line.name,
        quantity,
        unit: line.quantityUnit,
        packs,
        pence: Math.round(packs * each),
      },
    ]
  })
  const fitting = fittingPence(feature.fitting, built.dimensions[0], built.dimensions[1])
  const supply = materials.reduce((sum, line) => sum + line.pence, 0)
  return {
    pence: known && fitting !== null ? supply + fitting : null,
    materials,
    fittingPence: fitting,
  }
}

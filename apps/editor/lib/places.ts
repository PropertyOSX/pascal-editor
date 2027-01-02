import type { AssetInput } from '@pascal-app/core'
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'

// Where a product may go. Cocoon lists the places; the 3D file is made for one of them (`attachTo`), and for
// another it is turned here so the side that is fixed meets the new surface. The product stays the same one.

export type Place = 'floor' | 'table' | 'wall' | 'ceiling'
const PLACES: readonly Place[] = ['floor', 'table', 'wall', 'ceiling']
type Spot = 'stand' | 'wall' | 'ceiling'
type Triple = [number, number, number]

const spotOf = (place: Place): Spot =>
  place === 'floor' || place === 'table' ? 'stand' : (place as Spot)
const madeFor = (asset: AssetInput): Spot =>
  asset.attachTo === 'ceiling' ? 'ceiling' : asset.attachTo ? 'wall' : 'stand'

/** The places Cocoon gives, or null for a product from before they were asked for. */
export function placesOf(asset: object | undefined): Place[] | null {
  const given = (asset as { places?: unknown } | undefined)?.places
  if (!Array.isArray(given)) return null
  const places = PLACES.filter((place) => given.includes(place))
  return places.length ? places : null
}

/** The product as it goes in this place, turned and measured for it. */
export function assetOn<T extends AssetInput>(asset: T, place: Place): T {
  const [from, to] = [madeFor(asset), spotOf(place)]
  if (from === to) return asset
  const [wide = 1, tall = 1, deep = 1] = asset.dimensions ?? []
  // Against a wall the back of a model is at 0 and it comes forward; set into one, or standing, it is centred.
  const back = asset.attachTo === 'wall' ? -deep / 2 : 0
  const move = new Matrix4()
  let dimensions: Triple = [wide, tall, deep]
  if (from === 'stand' && to === 'wall') move.makeTranslation(0, 0, deep / 2)
  else if (from === 'wall' && to === 'stand') move.makeTranslation(0, 0, -deep / 2 - back)
  else if (from === 'ceiling' && to === 'wall') {
    // What was held to the ceiling is now the back, and what hung down comes out into the room.
    move.makeTranslation(0, deep / 2, tall).multiply(new Matrix4().makeRotationX(-Math.PI / 2))
    dimensions = [wide, deep, tall]
  } else if (from === 'wall' && to === 'ceiling') {
    move
      .makeTranslation(0, deep + back, -tall / 2)
      .multiply(new Matrix4().makeRotationX(Math.PI / 2))
    dimensions = [wide, deep, tall]
  }
  const spin = new Quaternion()
  const at = new Vector3()
  move
    .multiply(
      new Matrix4().compose(
        new Vector3(...((asset.offset ?? [0, 0, 0]) as Triple)),
        new Quaternion().setFromEuler(new Euler(...((asset.rotation ?? [0, 0, 0]) as Triple))),
        new Vector3(1, 1, 1),
      ),
    )
    .decompose(at, spin, new Vector3())
  const turn = new Euler().setFromQuaternion(spin)
  const { attachTo: _made, surface: _top, hangs: _hangs, ...rest } = asset
  return {
    ...rest,
    dimensions,
    offset: at.toArray(),
    rotation: [turn.x, turn.y, turn.z],
    ...(to === 'wall' ? { attachTo: 'wall-side' } : to === 'ceiling' ? { attachTo: 'ceiling', hangs: true } : {}),
  } as T
}

/** What a customer can choose between for a product that goes in more than one kind of place. */
export function placeChoices(asset: AssetInput): { place: Place; label: string; on: boolean }[] {
  const places = placesOf(asset) ?? []
  const choices = (['stand', 'wall', 'ceiling'] as const).flatMap((spot) => {
    const here = places.filter((place) => spotOf(place) === spot)
    const label =
      spot === 'wall' ? 'Wall' : spot === 'ceiling' ? 'Ceiling' : here.length > 1 ? 'Floor or table' : here[0] === 'table' ? 'Table' : 'Floor'
    return here.length ? [{ place: here[0]!, label, on: spot === madeFor(asset) }] : []
  })
  return choices.length > 1 ? choices : []
}

/** Where a surface finish may not go, said so that a customer knows what to do; null when it may. */
export function finishRefusal(
  finish: { label: string; surfaces?: readonly string[] } | null | undefined,
  surface: 'wall' | 'floor' | 'ceiling',
): string | null {
  if (!finish?.surfaces?.length || finish.surfaces.includes(surface)) return null
  const names = { wall: 'walls', floor: 'floors', ceiling: 'ceilings' }
  const allowed = (['wall', 'floor', 'ceiling'] as const)
    .filter((one) => finish.surfaces!.includes(one))
    .map((one) => names[one])
  return allowed.length
    ? `${finish.label} is for ${allowed.join(' and ')}, not ${names[surface]}.`
    : `${finish.label} is not for ${names[surface]}.`
}

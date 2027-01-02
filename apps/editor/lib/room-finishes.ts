import { type AnyNode, toLibraryMaterialRef } from '@pascal-app/core'
import { roomWalls } from './artwork-on-wall'
import type { PlannedFinish } from './auto-room'
import { basketTotal, type ServiceRates, serviceLines } from './basket'
import type { NodeWrite } from './room-resize'
import type { ShapedRoom } from './room-shape'
import { SERVICE_RATES_PENCE_PER_M2 } from './studio-prices'

type Nodes = Readonly<Record<string, AnyNode | undefined>>
type Room = ShapedRoom & { height: number }

/** The writes that put a finish on every wall, the floor or the flat ceiling, as painting them by hand does. */
export function finishWrites(
  nodes: Nodes,
  room: Room,
  finishes: readonly { surface: PlannedFinish['surface']; material: { id: string } }[],
): NodeWrite[] {
  return finishes.flatMap(({ surface, material }) => {
    const ref = toLibraryMaterialRef(material.id)
    const onSlot = (id: string, slot: string): NodeWrite => ({
      id,
      data: { slots: { ...(nodes[id] as { slots?: object }).slots, [slot]: ref } },
    })
    if (surface === 'wall') return roomWalls(nodes, room).map((wall) => onSlot(wall.id, wall.face))
    const all = Object.values(nodes)
    const zone = all.find((node) => node?.type === 'zone')
    // The floor's look belongs to the room; Pascal works the slab under it out again and drops paint put there.
    if (surface === 'floor' && zone)
      return [{ id: zone.id, data: { floor: { ...zone.floor, finish: ref } } }]
    const type = surface === 'floor' ? 'slab' : 'ceiling'
    return all.flatMap((node) => (node?.type === type ? [onSlot(node.id, 'surface')] : []))
  })
}

/** What fitting a finish adds to the room's basket: nothing where there is one already, null when it has no price. */
export function finishFittingPence(
  nodes: Nodes,
  room: Room,
  surface: PlannedFinish['surface'],
  rates: ServiceRates = SERVICE_RATES_PENCE_PER_M2,
): number | null {
  const after: Record<string, AnyNode | undefined> = { ...nodes }
  for (const { id, data } of finishWrites(nodes, room, [{ surface, material: { id: 'any' } }]))
    after[id] = { ...after[id], ...data } as AnyNode
  const lines = (all: Nodes) => serviceLines(all as never, room, rates)
  const [before, now] = [lines(nodes), lines(after)]
  const area = (all: typeof now) => all.reduce((sum, line) => sum + line.area, 0)
  if (area(now) <= area(before)) return 0
  if (now.some((line) => line.pence === null)) return null
  return Math.max(0, basketTotal(now) - basketTotal(before))
}

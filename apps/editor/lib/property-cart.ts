import {
  type BasketLine,
  basketLines,
  basketTotal,
  type ServiceLine,
  type ServiceRates,
  serviceLines,
} from './basket'
import { cataloguePrices, type Prices } from './catalogue-prices'
import { SERVICE_RATES_PENCE_PER_M2 } from './studio-prices'

type Nodes = Parameters<typeof basketLines>[0]
type RoomSize = Parameters<typeof serviceLines>[1]

export type RoomCart = {
  id: string
  name: string
  items: BasketLine[]
  services: ServiceLine[]
  itemsTotal: number
  servicesTotal: number
  total: number
}

export type PropertyCart = {
  rooms: RoomCart[]
  itemCount: number
  serviceCount: number
  total: number
}

/** One saved room's basket: what is in it and the fitting its finishes call for. */
export function roomCart(
  room: { id: string; name: string },
  nodes: Nodes,
  size: RoomSize,
  prices: Prices = cataloguePrices(),
  rates: ServiceRates = SERVICE_RATES_PENCE_PER_M2,
): RoomCart {
  const items = basketLines(nodes, prices)
  const services = serviceLines(nodes, size, rates)
  const itemsTotal = basketTotal(items)
  const servicesTotal = basketTotal(services)
  return { ...room, items, services, itemsTotal, servicesTotal, total: itemsTotal + servicesTotal }
}

/** The master cart: every room's basket, in order, added up. */
export function propertyCart(rooms: RoomCart[]): PropertyCart {
  return {
    rooms,
    itemCount: rooms.reduce((sum, room) => sum + room.items.length, 0),
    serviceCount: rooms.reduce((sum, room) => sum + room.services.length, 0),
    total: rooms.reduce((sum, room) => sum + room.total, 0),
  }
}

import { useSyncExternalStore } from 'react'
import type { Area } from './design-on-wall'
import type { DesignStyle } from './maker-layout'
import type { PlacedDesign } from './put-design-on-wall'

/** A placed design to make again, for a new place where doors or windows cut it differently. */
export type MakerStart = {
  designId: string
  wall: number
  area: Area
  style: DesignStyle
  replaces: PlacedDesign
}

/** Designs made again for a new place, and the placed one each takes over from when it goes on the wall. */
export const remadeFor = new Map<string, PlacedDesign>()

let open: { start?: MakerStart } | null = null
const listeners = new Set<() => void>()
const set = (next: typeof open) => {
  open = next
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Whether the Make your own screen is open, and what it opened with. */
export const maker = { open: (start?: MakerStart) => set({ start }), close: () => set(null) }
export const useMaker = () =>
  useSyncExternalStore(
    subscribe,
    () => open,
    () => null,
  )

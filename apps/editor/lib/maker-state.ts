import { useSyncExternalStore } from 'react'
import type { Area } from './artwork-on-wall'
import type { ArtworkStyle } from './maker-layout'
import type { PlacedArtwork } from './put-artwork-on-wall'

/** A placed artwork to make again, for a new place where doors or windows cut it differently. */
export type MakerStart = {
  artworkId: string
  wall: number
  area: Area
  style: ArtworkStyle
  replaces: PlacedArtwork
}

/**
 * The placed artwork that one made again takes over from when it goes on the wall. Making takes minutes, so it
 * is kept in the browser: a refresh meanwhile must not leave both on the wall.
 */
const KEPT = 'decoratus:remade:'
export const remadeFor = {
  set(artworkId: string, replaces: PlacedArtwork) {
    try {
      localStorage.setItem(KEPT + artworkId, JSON.stringify(replaces))
    } catch {}
  },
  get(artworkId: string): PlacedArtwork | undefined {
    try {
      return JSON.parse(localStorage.getItem(KEPT + artworkId) ?? 'null') ?? undefined
    } catch {
      return undefined
    }
  },
}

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

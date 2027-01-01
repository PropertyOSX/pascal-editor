import { useSyncExternalStore } from 'react'
import type { MakerStart } from './maker-state'

/** What the room says about the artwork being moved. */
export type MoveNote = {
  /** Something to tell the customer, or null for the usual hint. */
  text: string | null
  /** A place the artwork has to be made again for. */
  remake?: MakerStart
}

let note: MoveNote | null = null
const listeners = new Set<() => void>()

/** Null while no artwork is chosen. */
export const moveNote = {
  set(next: MoveNote | null) {
    if (next?.text === note?.text && next?.remake === note?.remake && !next === !note) return
    note = next
    for (const listener of listeners) listener()
  },
}
export const useMoveNote = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => note,
    () => null,
  )

import { useSyncExternalStore } from 'react'

// While the curtain is open the room is a still picture: the view, the items and the paint all wait.
let open = false
const listeners = new Set<() => void>()

export const curtainState = {
  get: () => open,
  set(next: boolean) {
    if (next === open) return
    open = next
    for (const listener of listeners) listener()
  },
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

export const useCurtainOpen = () =>
  useSyncExternalStore(curtainState.subscribe, curtainState.get, () => false)

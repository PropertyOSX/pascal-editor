import { useSyncExternalStore } from 'react'

let open = false
const listeners = new Set<() => void>()
const set = (next: boolean) => {
  open = next
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Whether the Make your own screen is open. */
export const maker = { open: () => set(true), close: () => set(false) }
export const useMakerOpen = () =>
  useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  )

import { useSyncExternalStore } from 'react'

// Whether the brochure is open, and the customer's favourites. Favourites live in this browser for
// now; saving them against the customer account is the next step. They never touch the basket.
const KEY = 'studio-favourites-v1'
export type BrochureTab = 'paint' | 'items' | 'features'

let open = false
let tab: BrochureTab = 'paint'
let favourites: ReadonlySet<string> = new Set()
let loaded = false
const listeners = new Set<() => void>()
const notify = () => {
  for (const listener of listeners) listener()
}

function load() {
  if (loaded || typeof window === 'undefined') return
  loaded = true
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]')
    if (Array.isArray(stored))
      favourites = new Set(stored.filter((id): id is string => typeof id === 'string'))
  } catch {
    // Unreadable storage only means no favourites yet.
  }
}

export function toggleFavourite(id: string) {
  load()
  const next = new Set(favourites)
  if (!next.delete(id)) next.add(id)
  favourites = next
  try {
    window.localStorage.setItem(KEY, JSON.stringify([...next]))
  } catch {
    // The heart still works for this visit when storage is full or blocked.
  }
  notify()
}

export const brochure = {
  open(next: BrochureTab) {
    tab = next
    open = true
    notify()
  },
  close() {
    open = false
    notify()
  },
  setTab(next: BrochureTab) {
    tab = next
    notify()
  },
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

export const useBrochureOpen = () =>
  useSyncExternalStore(
    brochure.subscribe,
    () => open,
    () => false,
  )
export const useBrochureTab = () =>
  useSyncExternalStore(
    brochure.subscribe,
    () => tab,
    () => 'paint' as BrochureTab,
  )
export const useFavourites = () =>
  useSyncExternalStore(
    brochure.subscribe,
    () => {
      load()
      return favourites
    },
    () => new Set<string>() as ReadonlySet<string>,
  )

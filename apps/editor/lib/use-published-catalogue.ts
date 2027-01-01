'use client'

import { registerLibraryMaterials } from '@pascal-app/core'
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { cataloguePrices } from './catalogue-prices'
import { EMPTY_CATALOGUE, type StudioCatalogue } from './studio-catalogue'

const empty = EMPTY_CATALOGUE
let current = empty
let pending = false
let checkedAt = 0
const listeners = new Set<() => void>()
const snapshot = () => current
const serverSnapshot = () => empty

export async function refresh(staffToken?: string) {
  if (pending || Date.now() - checkedAt < 30_000) return
  pending = true
  try {
    const response = await fetch(
      staffToken ? '/api/staff-room?catalogue=1' : '/api/studio-catalogue',
      {
        ...(staffToken
          ? {
              headers: { Authorization: 'Room ' + staffToken },
              credentials: 'omit' as const,
              redirect: 'error' as const,
            }
          : {}),
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      },
    )
    if (!response.ok) return
    const found: StudioCatalogue = await response.json()
    if (!Array.isArray(found.assets) || !Array.isArray(found.materials)) return
    const next = { ...empty, ...found }
    checkedAt = Date.now()
    if (JSON.stringify(next) === JSON.stringify(current)) return
    // Keep previously used presets resolvable in already-open rooms.
    registerLibraryMaterials(next.materials)
    current = next
    for (const notify of listeners) notify()
  } catch {
    // A temporary outage should not prevent editing or clear the last good list.
  } finally {
    pending = false
  }
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}

export function useRoomCatalogue(enabled: boolean, staffToken?: string) {
  useEffect(() => {
    if (!enabled) return
    const reload = () => {
      if (!document.hidden) void refresh(staffToken)
    }
    reload()
    const timer = window.setInterval(reload, 60_000)
    document.addEventListener('visibilitychange', reload)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', reload)
    }
  }, [enabled, staffToken])
}

export function usePublishedCatalogue() {
  useEffect(() => {
    void refresh()
  }, [])
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot)
}

/** The prices of the list as it is now. */
export function usePrices() {
  const catalogue = usePublishedCatalogue()
  return useMemo(() => cataloguePrices(catalogue), [catalogue])
}

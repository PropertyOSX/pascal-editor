'use client'

import { registerLibraryMaterials } from '@pascal-app/core'
import { useEffect, useSyncExternalStore } from 'react'
import type { StudioCatalogue } from './studio-catalogue'

const empty: StudioCatalogue = { assets: [], materials: [] }
let current = empty
let pending = false
let checkedAt = 0
const listeners = new Set<() => void>()
const snapshot = () => current
const serverSnapshot = () => empty

async function refresh() {
  if (pending || Date.now() - checkedAt < 30_000) return
  pending = true
  try {
    const response = await fetch('/api/studio-catalogue', {
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) return
    const next: StudioCatalogue = await response.json()
    if (!Array.isArray(next.assets) || !Array.isArray(next.materials)) return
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

export function useRoomCatalogue(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    const reload = () => {
      if (!document.hidden) void refresh()
    }
    reload()
    const timer = window.setInterval(reload, 60_000)
    document.addEventListener('visibilitychange', reload)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', reload)
    }
  }, [enabled])
}

export function usePublishedCatalogue() {
  useEffect(() => {
    void refresh()
  }, [])
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot)
}

'use client'

import { sceneRegistry } from '@pascal-app/core'
import { hideFromScene, showInScene } from '@pascal-app/viewer'
import { useFrame } from '@react-three/fiber'
import { useRef, useSyncExternalStore } from 'react'
import type { Object3D } from 'three'

// The cutaway decides which walls stand in the way at frame priority 0; the picture is drawn at 1.
const AFTER_CUTAWAY = 0.5

let gone: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()
const NONE: ReadonlySet<string> = new Set()

/** The walls out of view just now, for anything drawn over the room that belongs to one of them. */
export const useGoneWalls = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => gone,
    () => NONE,
  )

/**
 * Takes the walls between the camera and the room out of view completely, with the doors, windows and
 * pictures on them, instead of leaving Pascal's dotted veil. They cannot be clicked while they are gone.
 */
export function ClearWalls() {
  const hidden = useRef(new Map<string, Object3D>())
  useFrame(() => {
    const now = new Map<string, Object3D>()
    for (const id of sceneRegistry.byType.wall ?? []) {
      const wall = sceneRegistry.nodes.get(id)
      if (wall?.userData.wallHidden !== true) continue
      now.set(id, wall)
      // Every frame, so a part that finishes loading behind a hidden wall is hidden too.
      wall.traverse((part) => hideFromScene(part, 'cutaway'))
    }
    for (const [id, wall] of hidden.current)
      if (now.get(id) !== wall) wall.traverse((part) => showInScene(part, 'cutaway'))
    hidden.current = now
    if (now.size === gone.size && [...now.keys()].every((id) => gone.has(id))) return
    gone = new Set(now.keys())
    for (const listener of listeners) listener()
  }, AFTER_CUTAWAY)
  return null
}

'use client'

import { type AnyNodeId, sceneRegistry, useScene } from '@pascal-app/core'
import { hideFromScene, showInScene, useViewer } from '@pascal-app/viewer'
import { useFrame } from '@react-three/fiber'
import { useRef, useSyncExternalStore } from 'react'
import type { Object3D } from 'three'
import type { RoomInfo } from '@/lib/property-rooms'
import { overPart } from '@/lib/room-loft'
import { FLOOR_BUILD_UP, partKeyOf } from '@/lib/room-parts'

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
 * Seen from over the roof, a slope goes the same way with its windows and dormers.
 */
export function ClearWalls({ room }: { room: RoomInfo }) {
  const hidden = useRef(new Map<string, Object3D>())
  useFrame(({ camera }) => {
    const now = new Map<string, Object3D>()
    const roof = new Set<string>()
    for (const id of sceneRegistry.byType.wall ?? []) {
      const wall = sceneRegistry.nodes.get(id)
      if (wall?.userData.wallHidden !== true) continue
      now.set(id, wall)
      // Every frame, so a part that finishes loading behind a hidden wall is hidden too.
      wall.traverse((part) => hideFromScene(part, 'cutaway'))
    }
    // A room being sent for its 3D page is sent whole.
    if (room.shape?.slopes?.length && !useViewer.getState().isExporting) {
      const { nodes } = useScene.getState()
      const { x, y, z } = camera.position
      for (const id of sceneRegistry.byType.block ?? []) {
        const node = nodes[id as AnyNodeId]
        const key = node && partKeyOf(node)
        const part = sceneRegistry.nodes.get(id)
        if (!key || !part || !overPart(room, key, [x, y - FLOOR_BUILD_UP, z])) continue
        now.set(id, part)
        roof.add(id)
        part.traverse((one) => hideFromScene(one, 'cutaway'))
      }
    }
    for (const [id, wall] of hidden.current)
      if (now.get(id) !== wall) wall.traverse((part) => showInScene(part, 'cutaway'))
    hidden.current = now
    const walls = [...now.keys()].filter((id) => !roof.has(id))
    if (walls.length === gone.size && walls.every((id) => gone.has(id))) return
    gone = new Set(walls)
    for (const listener of listeners) listener()
  }, AFTER_CUTAWAY)
  return null
}

'use client'

import {
  type AnyNode,
  type AnyNodeId,
  isApplyingRemoteSceneChange,
  runWithoutNodeWriteLock,
  useScene,
} from '@pascal-app/core'
import { useEffect } from 'react'
import { fitFloorItem } from '@/lib/customer-nav'
import type { RoomInfo } from '@/lib/property-rooms'

type Floor = {
  id: string
  type: string
  parentId?: string | null
  position: [number, number, number]
  rotation: [number, number, number]
  surfaceBinding?: { u: number; v: number }
  metadata?: { isTransient?: boolean } | null
  asset?: { dimensions?: [number, number, number]; attachTo?: string }
}

const OFF = 1e-3

/**
 * Furniture can be dragged anywhere with the mouse; this pulls anything left outside the room's
 * clear floor back in, so dropping a chair through a wall is not possible.
 */
export function FloorKeeper({ room }: { room: RoomInfo }) {
  useEffect(() => {
    let fixing = false
    const keep = () => {
      if (fixing || isApplyingRemoteSceneChange()) return
      const { nodes } = useScene.getState()
      const moves: { id: AnyNodeId; data: Partial<AnyNode> }[] = []
      for (const node of Object.values(nodes) as unknown as Floor[]) {
        if (node.type !== 'item' || node.asset?.attachTo || node.metadata?.isTransient) continue
        if ((nodes[node.parentId as AnyNodeId] as { type?: string } | undefined)?.type !== 'level')
          continue
        const [width, height, depth] = node.asset?.dimensions ?? [1, 1, 1]
        const fitted = fitFloorItem(
          room,
          { width, height, depth },
          {
            x: node.position[0],
            z: node.position[2],
            spin: node.rotation[1],
          },
        )
        if (
          Math.abs(fitted.x - node.position[0]) < OFF &&
          Math.abs(fitted.z - node.position[2]) < OFF
        )
          continue
        moves.push({
          id: node.id as AnyNodeId,
          data: {
            position: [fitted.x, node.position[1], fitted.z],
            ...(node.surfaceBinding && {
              surfaceBinding: { ...node.surfaceBinding, u: fitted.x, v: fitted.z },
            }),
          } as unknown as Partial<AnyNode>,
        })
      }
      if (!moves.length) return
      fixing = true
      try {
        runWithoutNodeWriteLock(() => useScene.getState().updateNodes(moves))
      } finally {
        fixing = false
      }
    }
    keep()
    return useScene.subscribe(keep)
  }, [room])
  return null
}

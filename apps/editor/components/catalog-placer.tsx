'use client'

import {
  type AnyNodeId,
  type AssetInput,
  ItemNode,
  runAsSingleSceneHistoryStep,
  runWithoutNodeWriteLock,
  useScene,
} from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { useEffect } from 'react'
import { fitFloorItem } from '@/lib/customer-nav'
import type { RoomInfo } from '@/lib/property-rooms'

function placeInMiddle(asset: AssetInput, room: RoomInfo) {
  const levelId = useViewer.getState().selection.levelId
  if (!levelId) return
  const [width, , depth] = asset.dimensions ?? [1, 1, 1]
  const spot = fitFloorItem(room, { width, depth }, { x: 0, z: 0, spin: 0 })
  const node = ItemNode.parse({
    position: [spot.x, 0, spot.z],
    name: asset.name,
    asset,
    parentId: levelId,
  })
  runAsSingleSceneHistoryStep(useScene, () =>
    runWithoutNodeWriteLock(() => useScene.getState().createNode(node, levelId as AnyNodeId)),
  )
  if (useScene.getState().nodes[node.id as AnyNodeId]) {
    useViewer.getState().setSelection({ selectedIds: [node.id as AnyNodeId] })
  }
}

/**
 * Choosing a floor item in the catalogue drops it in the middle of the room and selects it, so the
 * navigation sliders move it from there. Wall and ceiling items keep Pascal's own placement.
 */
export function CatalogPlacer({ room }: { room: RoomInfo }) {
  useEffect(
    () =>
      useEditor.subscribe((state) => {
        const asset = state.selectedItem
        if (!asset || asset.attachTo || state.mode !== 'build') return
        // Clear the choice first so choosing the same tile again places another one.
        useEditor.setState({ selectedItem: null })
        placeInMiddle(asset, room)
        const editor = useEditor.getState()
        editor.setMode('select')
        editor.setTool(null)
      }),
    [room],
  )
  return null
}

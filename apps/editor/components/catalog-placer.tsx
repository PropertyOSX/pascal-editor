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
import { useEffect, useState } from 'react'
import { fitFloorItem } from '@/lib/customer-nav'
import type { RoomInfo } from '@/lib/property-rooms'

// Returns why an item could not be added, or null when it was.
function placeInMiddle(asset: AssetInput, room: RoomInfo): string | null {
  if (useScene.getState().readOnly)
    return 'The room is read-only right now, so nothing can be added.'
  const levelId = useViewer.getState().selection.levelId
  if (!levelId) return 'The studio has no room selected to put this in.'
  try {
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
    if (!useScene.getState().nodes[node.id as AnyNodeId])
      return 'The studio did not accept this item.'
    useViewer.getState().setSelection({ selectedIds: [node.id as AnyNodeId] })
    return null
  } catch (error) {
    return `This item could not be added: ${error instanceof Error ? error.message.slice(0, 160) : String(error)}`
  }
}

/**
 * Choosing a floor item in the catalogue drops it in the middle of the room and selects it, so the
 * navigation sliders move it from there. Wall and ceiling items keep Pascal's own placement.
 */
export function CatalogPlacer({ room }: { room: RoomInfo }) {
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(
    () =>
      useEditor.subscribe((state) => {
        const asset = state.selectedItem
        if (!asset || asset.attachTo || state.mode !== 'build') return
        // Clear the choice first so choosing the same tile again places another one.
        useEditor.setState({ selectedItem: null })
        setProblem(placeInMiddle(asset, room))
        const editor = useEditor.getState()
        editor.setMode('select')
        editor.setTool(null)
      }),
    [room],
  )
  useEffect(() => {
    if (!problem) return
    const timer = setTimeout(() => setProblem(null), 10_000)
    return () => clearTimeout(timer)
  }, [problem])
  return problem ? (
    <p
      className="pointer-events-none absolute bottom-16 left-1/2 z-30 max-w-sm -translate-x-1/2 rounded bg-zinc-950/80 px-3 py-1.5 text-center text-red-300 text-xs"
      role="alert"
    >
      {problem}
    </p>
  ) : null
}

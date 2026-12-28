'use client'

import { type AnyNodeId, sceneRegistry, useScene } from '@pascal-app/core'
import { exportSceneToGlb } from '@pascal-app/editor'
import { heldReasons, materialTextureLoadState, useViewer } from '@pascal-app/viewer'
import { useThree } from '@react-three/fiber'
import { useEffect } from 'react'
import type { Mesh, PerspectiveCamera } from 'three'
import { photoExporter } from '@/lib/photo-export'

const nextFrames = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )

/**
 * A wall or part of the roof the export would leave out: still the three-corner stand-in it has until a frame builds it, or
 * taken out of view (`clear-walls`) until a frame puts it back. Frames can be slow, or stop.
 */
const partMissing = () =>
  [...(sceneRegistry.byType.block ?? [])].some((id) => {
    let [drawn, seen] = [false, true]
    sceneRegistry.nodes.get(id)?.traverse((one) => {
      if (!(one as Mesh).isMesh) return
      drawn = true
      if (heldReasons(one)?.has('cutaway')) seen = false
    })
    return !drawn || !seen
  }) ||
  [...(sceneRegistry.byType.wall ?? [])].some((id) => {
    const node = useScene.getState().nodes[id as AnyNodeId]
    // Where a slope comes down to the floor there is no wall to draw.
    if (node?.type === 'wall' && node.topProfile?.every(([, height]) => height <= 0)) return false
    const wall = sceneRegistry.nodes.get(id) as Mesh | undefined
    if (!wall) return true
    const corners = wall.geometry?.getAttribute('position')?.count ?? 0
    return corners <= 3 || wall.userData.wallHidden === true || !wall.layers.isEnabled(0)
  })

/** Inside the 3D canvas: lets the Photo Curtain export the room as it looks now and read the camera. */
export function PhotoBridge() {
  const scene = useThree((state) => state.scene)
  const camera = useThree((state) => state.camera)
  const invalidate = useThree((state) => state.invalidate)

  useEffect(() => {
    photoExporter.set({
      exportRoom: async () => {
        try {
          // Instanced kinds swap their placeholder for real geometry while exporting.
          useViewer.getState().setExporting(true)
          // Walls turned see-through for the camera are drawn without their pictures and patterns.
          useViewer.getState().setWallMode('up')
          await nextFrames()
          for (let i = 0; i < 100 && partMissing(); i++) {
            invalidate()
            await new Promise((resolve) => setTimeout(resolve, 100))
          }
          if (partMissing()) throw new Error('The room is still drawing. Please try again.')
          // A picture still on its way would be missing from the result.
          for (let i = 0; i < 80 && materialTextureLoadState().pending > 0; i++)
            await new Promise((resolve) => setTimeout(resolve, 250))
          const group = scene.getObjectByName('scene-renderer')
          if (!group) throw new Error('The room is not ready to export yet.')
          return await exportSceneToGlb(group, useScene.getState().nodes, {
            textures: 'embed',
            purpose: 'portable',
            onlyVisible: true,
            animations: 'none',
            timeoutMs: 120_000,
          })
        } finally {
          useViewer.getState().setExporting(false)
          useViewer.getState().setWallMode('cutaway')
        }
      },
      pose: () => {
        const view = camera as PerspectiveCamera
        return {
          position: [view.position.x, view.position.y, view.position.z],
          quaternion: [view.quaternion.x, view.quaternion.y, view.quaternion.z, view.quaternion.w],
          fov: view.fov,
        }
      },
    })
    return () => photoExporter.set(null)
  }, [scene, camera, invalidate])

  return null
}

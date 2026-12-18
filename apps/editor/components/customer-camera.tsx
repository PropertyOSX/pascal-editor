'use client'
import { useEditor } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { CameraControls, CameraControlsImpl } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import { Box3, Vector3 } from 'three'
import { cameraBox, containEye, type RoomInfo } from '@/lib/property-rooms'

export function CustomerMode() {
  useLayoutEffect(() => {
    const sync = () => {
      const editor = useEditor.getState()
      if (editor.workspaceMode !== 'edit') editor.setWorkspaceMode('edit')
      if (editor.isFirstPersonMode) editor.setFirstPersonMode(false)
      if (editor.isCaptureMode) editor.setCaptureMode(false)
      if (editor.viewMode !== '3d') editor.setViewMode('3d')
      const viewer = useViewer.getState()
      if (viewer.cameraMode !== 'perspective') viewer.setCameraMode('perspective')
      if (viewer.wallMode !== 'up') viewer.setWallMode('up')
    }
    sync()
    useEditor.getState().setPhase('building')
    useEditor.getState().setActiveSidebarPanel('build')
    const off = useEditor.subscribe(sync),
      stop = useViewer.subscribe(sync)
    return () => {
      off()
      stop()
    }
  }, [])
  return null
}

export function CustomerCamera({ room }: { room: RoomInfo }) {
  const control = useRef<CameraControlsImpl>(null)
  const camera = useThree((s) => s.camera)
  const bounds = cameraBox(room)
  const { x, z, eye, margin } = bounds
  const distance = Math.min(0.06, margin / 2)
  const action = CameraControlsImpl.ACTION
  useLayoutEffect(() => {
    const c = control.current
    if (!c) return
    const oldNear = camera.near
    camera.near = Math.min(0.02, margin / 4)
    camera.updateProjectionMatrix()
    c.setBoundary(new Box3(new Vector3(-x, eye - distance, -z), new Vector3(x, eye + distance, z)))
    c.boundaryEnclosesCamera = true
    c.setLookAt(0, eye, z * 0.65, 0, eye, z * 0.65 - distance, false)
    c.update(0)
    useEditor.getState().setOpeningCameraSettled(true)
    return () => {
      camera.near = oldNear
      camera.updateProjectionMatrix()
    }
  }, [camera, x, z, eye, distance, margin])
  // Keep the final pose inside even when a tool asks to frame a selection.
  useFrame(() => {
    containEye(camera.position, bounds)
    camera.updateMatrixWorld()
  })
  return (
    <CameraControls
      ref={control}
      makeDefault
      minDistance={distance}
      maxDistance={distance}
      minPolarAngle={0.15}
      maxPolarAngle={Math.PI - 0.15}
      truckSpeed={20}
      mouseButtons={{
        left: action.ROTATE,
        right: action.SCREEN_PAN,
        middle: action.NONE,
        wheel: action.NONE,
      }}
      touches={{ one: action.TOUCH_ROTATE, two: action.TOUCH_SCREEN_PAN, three: action.NONE }}
    />
  )
}

'use client'
import { useEditor } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { CameraControls, CameraControlsImpl } from '@react-three/drei'
import { useLayoutEffect, useRef } from 'react'
import { Box3, Vector3 } from 'three'
import { orbitView, type RoomInfo } from '@/lib/property-rooms'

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
      if (viewer.wallMode !== 'cutaway') viewer.setWallMode('cutaway')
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
  const view = orbitView(room)
  const { x, y, z } = view.pan
  const action = CameraControlsImpl.ACTION
  useLayoutEffect(() => {
    const c = control.current
    if (!c) return
    c.setBoundary(new Box3(new Vector3(-x, 0, -z), new Vector3(x, y, z)))
    c.setTarget(view.target.x, view.target.y, view.target.z, false)
    c.rotateTo(Math.PI / 5, Math.PI / 3, false)
    c.dollyTo(view.start, false)
    c.update(0)
    useEditor.getState().setOpeningCameraSettled(true)
  }, [x, y, z, view.start, view.target.x, view.target.y, view.target.z])
  return (
    <CameraControls
      ref={control}
      makeDefault
      minDistance={view.minDistance}
      maxDistance={view.maxDistance}
      minPolarAngle={0.2}
      maxPolarAngle={Math.PI / 2 - 0.05}
      smoothTime={0.2}
      draggingSmoothTime={0.07}
      mouseButtons={{
        left: action.ROTATE,
        right: action.SCREEN_PAN,
        middle: action.DOLLY,
        wheel: action.DOLLY,
      }}
      touches={{
        one: action.TOUCH_ROTATE,
        two: action.TOUCH_DOLLY_SCREEN_PAN,
        three: action.NONE,
      }}
    />
  )
}

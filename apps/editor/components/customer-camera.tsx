'use client'
import { useEditor } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { CameraControls, CameraControlsImpl } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Box3, Vector3 } from 'three'
import { liveView } from '@/lib/live-view'
import { orbitView, type RoomInfo, surfaceView, wallView } from '@/lib/property-rooms'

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

type Vector3Like = { x: number; y: number; z: number }
const VIEW_EVENT = 'customer-view'
const WALL_NAMES = ['Wall 1', 'Wall 2', 'Wall 3', 'Wall 4']

type CustomerView = 'room' | 'floor' | 'ceiling' | 0 | 1 | 2 | 3

export function WallTabs() {
  const [active, setActive] = useState<CustomerView>('room')
  const show = (view: CustomerView) => {
    setActive(view)
    window.dispatchEvent(new CustomEvent<CustomerView>(VIEW_EVENT, { detail: view }))
  }
  const tab = (view: CustomerView, label: string) => (
    <button
      aria-pressed={active === view}
      className={`rounded px-2 py-1 text-xs font-medium ${active === view ? 'bg-accent' : ''}`}
      key={label}
      onClick={() => show(view)}
      type="button"
    >
      {label}
    </button>
  )
  return (
    <div className="flex flex-wrap items-center gap-1">
      {tab('room', 'Whole room')}
      {WALL_NAMES.map((name, i) => tab(i as CustomerView, name))}
      {tab('floor', 'Floor')}
      {tab('ceiling', 'Ceiling')}
    </div>
  )
}

/** Lets the toolbar's Curtain follow the live camera from outside the 3D canvas. */
export function LiveViewBridge() {
  const camera = useThree((s) => s.camera)
  useEffect(() => {
    liveView.camera = camera
    return () => {
      if (liveView.camera === camera) liveView.camera = null
    }
  }, [camera])
  return null
}

export function CustomerCamera({ room }: { room: RoomInfo }) {
  const control = useRef<CameraControlsImpl>(null)
  const camera = useThree((s) => s.camera)
  const view = orbitView(room)
  const { x, y, z } = view.pan
  const action = CameraControlsImpl.ACTION
  const lens = useRef<number | null>(null)
  const sideLimit = Math.PI / 2 - 0.05
  const setLens = (fov: number | null) => {
    if (!('fov' in camera)) return
    lens.current ??= camera.fov as number
    camera.fov = fov ?? lens.current
    camera.updateProjectionMatrix()
  }
  const showRoom = (c: CameraControlsImpl, animate: boolean) => {
    c.maxPolarAngle = sideLimit
    c.setTarget(view.target.x, view.target.y, view.target.z, animate)
    c.rotateTo(Math.PI / 5, Math.PI / 3, animate)
    c.dollyTo(view.start, animate)
  }
  useEffect(() => () => setLens(null), [])
  useLayoutEffect(() => {
    const c = control.current
    if (!c) return
    c.setBoundary(new Box3(new Vector3(-x, 0, -z), new Vector3(x, y, z)))
    showRoom(c, false)
    c.update(0)
    useEditor.getState().setOpeningCameraSettled(true)
  }, [x, y, z, view.start, view.target.x, view.target.y, view.target.z])
  useEffect(() => {
    const onView = (event: Event) => {
      const c = control.current
      if (!c) return
      const next = (event as CustomEvent<CustomerView>).detail
      setLens(null)
      if (next === 'room') return showRoom(c, true)
      const fov = 'fov' in camera ? (camera.fov as number) : 50
      const aspect = 'aspect' in camera ? (camera.aspect as number) : 1.5
      c.maxPolarAngle = next === 'ceiling' ? Math.PI - 0.1 : sideLimit
      let w: { position: Vector3Like; target: Vector3Like }
      if (typeof next === 'number') {
        w = wallView(room, next, fov, aspect)
      } else {
        const surface = surfaceView(room, next, fov, aspect)
        if (next === 'ceiling') setLens(surface.fov)
        w = surface
      }
      c.setLookAt(
        w.position.x,
        w.position.y,
        w.position.z,
        w.target.x,
        w.target.y,
        w.target.z,
        true,
      )
    }
    window.addEventListener(VIEW_EVENT, onView)
    return () => window.removeEventListener(VIEW_EVENT, onView)
  })
  return (
    <CameraControls
      ref={control}
      makeDefault
      minDistance={view.minDistance}
      maxDistance={view.maxDistance}
      minPolarAngle={0.2}
      maxPolarAngle={sideLimit}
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
        two: action.TOUCH_DOLLY_TRUCK,
        three: action.NONE,
      }}
    />
  )
}

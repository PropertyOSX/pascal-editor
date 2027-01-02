'use client'
import { useScene } from '@pascal-app/core'
import { getMovingNode, useEditor, useInteractionScope } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { CameraControls, CameraControlsImpl } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Vector3 } from 'three'
import { NAV_EVENT, type NavCommand, navViewStore } from '@/lib/customer-nav'
import {
  orbitView,
  type RoomInfo,
  roomFillDistance,
  surfaceView,
  wallView,
} from '@/lib/property-rooms'
import { roomLevelId } from '@/lib/room-level'
import { isSettledHungItem } from '@/lib/room-lock'
import { roomOutline } from '@/lib/room-shape'

export function CustomerMode() {
  useLayoutEffect(() => {
    const sync = () => {
      const editor = useEditor.getState()
      if (editor.workspaceMode !== 'edit') editor.setWorkspaceMode('edit')
      if (editor.isFirstPersonMode) editor.setFirstPersonMode(false)
      if (editor.isCaptureMode) editor.setCaptureMode(false)
      if (editor.viewMode !== '3d') editor.setViewMode('3d')
      // Pascal's carry-the-item move puts an item back where it started when it ends uncommitted,
      // which undoes the navigation buttons; wall and ceiling items move only through those buttons.
      const carried = getMovingNode() as {
        type: string
        asset?: { attachTo?: string }
        metadata?: { isTransient?: boolean } | null
      } | null
      if (carried && isSettledHungItem(carried)) editor.setMovingNode(null)
      const viewer = useViewer.getState()
      if (viewer.cameraMode !== 'perspective') viewer.setCameraMode('perspective')
      // Exporting needs every wall solid (photo-bridge); the see-through ones come back after it.
      if (viewer.wallMode !== 'cutaway' && !viewer.isExporting) viewer.setWallMode('cutaway')
      // The room is one level; the level list is hidden, so always stand on it.
      const levelId = roomLevelId(useScene.getState().nodes as never)
      if (levelId && viewer.selection.levelId !== levelId)
        viewer.setSelection({ levelId: levelId as never })
    }
    sync()
    useEditor.getState().setPhase('building')
    useEditor.getState().setActiveSidebarPanel('build')
    const off = useEditor.subscribe(sync),
      stop = useViewer.subscribe(sync),
      carrying = useInteractionScope.subscribe(sync)
    return () => {
      off()
      stop()
      carrying()
    }
  }, [])
  return null
}

type Vector3Like = { x: number; y: number; z: number }
export const VIEW_EVENT = 'customer-view'

type CustomerView = 'room' | 'floor' | 'ceiling' | number

export function WallTabs({ room }: { room: RoomInfo }) {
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
      {roomOutline(room).sides.map((side, i) => tab(i, side.name))}
      {tab('floor', 'Floor')}
      {tab('ceiling', 'Ceiling')}
    </div>
  )
}

export function CustomerCamera({ room }: { room: RoomInfo }) {
  const control = useRef<CameraControlsImpl | null>(null)
  // The drawing layer can swap the camera controls for a new one; the panel must follow whichever is live.
  const [live, setLive] = useState<CameraControlsImpl | null>(null)
  const attach = useCallback((c: CameraControlsImpl | null) => {
    control.current = c
    if (c) setLive(c)
  }, [])
  const camera = useThree((s) => s.camera)
  const getThree = useThree((s) => s.get)
  const view = orbitView(room)
  const { x, y, z } = view.pan
  const action = CameraControlsImpl.ACTION
  const lens = useRef<number | null>(null)
  // Camera limits are lifted for now: any angle, any distance, anywhere.
  const sideLimit = Math.PI
  const setLens = (fov: number | null) => {
    if (!('fov' in camera)) return
    lens.current ??= camera.fov as number
    camera.fov = fov ?? lens.current
    camera.updateProjectionMatrix()
  }
  const showRoom = (c: CameraControlsImpl, animate: boolean) => {
    c.maxPolarAngle = sideLimit
    c.setTarget(view.target.x, view.target.y, view.target.z, animate)
    const angles = { azimuth: Math.PI / 5, polar: Math.PI / 3 }
    c.rotateTo(angles.azimuth, angles.polar, animate)
    const lens = 'fov' in camera ? { fov: camera.fov as number, aspect: camera.aspect } : null
    c.dollyTo(lens ? roomFillDistance(room, lens, angles) : view.start, animate)
  }
  useEffect(() => () => setLens(null), [])
  // The controls arrive after the first render, and the viewer changes the camera for its own just after that.
  // This runs once for each camera and size of room: new controls for the same camera keep the customer's view.
  const opened = useRef('')
  const size = [camera.uuid, x, y, z].join()
  useLayoutEffect(() => {
    // For a moment the old controls are still here beside the new camera.
    if (!live || live.camera !== camera || opened.current === size) return
    opened.current = size
    showRoom(live, false)
    live.update(0)
    useEditor.getState().setOpeningCameraSettled(true)
  }, [live, size])
  useEffect(() => {
    const onView = (event: Event) => {
      const c = control.current
      if (!c) return
      const next = (event as CustomEvent<CustomerView>).detail
      setLens(null)
      if (next === 'room') return showRoom(c, true)
      const fov = 'fov' in camera ? (camera.fov as number) : 50
      const aspect = 'aspect' in camera ? (camera.aspect as number) : 1.5
      c.maxPolarAngle = sideLimit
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
  // The navigation panel's sliders are the only way the view moves, so the camera reports where it
  // is and takes commands; it listens to no mouse, wheel or touch.
  useEffect(() => {
    const c = live
    if (!c) return
    const target = new Vector3()
    const publish = () => {
      c.getTarget(target)
      navViewStore.set({
        azimuth: c.azimuthAngle,
        tilt: c.polarAngle,
        distance: c.distance,
        across: target.x * Math.cos(c.azimuthAngle) - target.z * Math.sin(c.azimuthAngle),
        along: -(target.x * Math.sin(c.azimuthAngle) + target.z * Math.cos(c.azimuthAngle)),
        height: target.y,
        maxTilt: c.maxPolarAngle,
      })
    }
    const onCommand = (event: Event) => {
      const { axis, value } = (event as CustomEvent<NavCommand>).detail
      c.getTarget(target)
      // No easing: the camera stays under the slider thumb while it is dragged.
      if (axis === 'azimuth') c.rotateAzimuthTo(value, false)
      else if (axis === 'tilt') c.rotatePolarTo(value, false)
      else if (axis === 'distance') c.dollyTo(value, false)
      else if (axis === 'height') c.moveTo(target.x, value, target.z, false)
      else if (axis === 'along') {
        const along = -(target.x * Math.sin(c.azimuthAngle) + target.z * Math.cos(c.azimuthAngle))
        const shift = value - along
        c.moveTo(
          target.x - shift * Math.sin(c.azimuthAngle),
          target.y,
          target.z - shift * Math.cos(c.azimuthAngle),
          false,
        )
      } else {
        const shift =
          value - (target.x * Math.cos(c.azimuthAngle) - target.z * Math.sin(c.azimuthAngle))
        c.moveTo(
          target.x + shift * Math.cos(c.azimuthAngle),
          target.y,
          target.z - shift * Math.sin(c.azimuthAngle),
          false,
        )
      }
      // The viewer draws only when woken: a camera moved from outside a pointer event needs a nudge.
      getThree().invalidate()
    }
    publish()
    c.addEventListener('update', publish)
    window.addEventListener(NAV_EVENT, onCommand)
    return () => {
      c.removeEventListener('update', publish)
      window.removeEventListener(NAV_EVENT, onCommand)
      navViewStore.clear()
    }
  }, [live, getThree])
  return (
    <CameraControls
      ref={attach}
      makeDefault
      minDistance={0.05}
      maxDistance={500}
      minPolarAngle={0}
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

'use client'

import {
  type AnyNode,
  type AnyNodeId,
  canHostOnTop,
  canHostSurfaceChild,
  getScaledDimensions,
  type ItemNode,
  nodeRegistry,
  sceneRegistry,
  spatialGridManager,
  surfaceFeatures,
  useLiveTransforms,
  useScene,
  worldPoses,
} from '@pascal-app/core'
import { floorItemFit } from '@pascal-app/core/building'
import {
  createPlacementFamilyGesture,
  getMovingNode,
  useAlignmentGuides,
  useEditor,
  useOpeningGuides,
  usePlacementPreview,
} from '@pascal-app/editor'
import { setSurfaceRaycastLayers, useViewer } from '@pascal-app/viewer'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import {
  Group,
  type Intersection,
  Mesh,
  type Object3D,
  Plane,
  Raycaster,
  Vector2,
  Vector3,
} from 'three'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import {
  dragFurniture,
  floorPoint,
  goesOnTop,
  inTheWay,
  type Spot,
  type Standing,
} from '@/lib/furniture-drag'
import { placesOf } from '@/lib/places'
import type { RoomInfo } from '@/lib/property-rooms'
import { usePublishedCatalogue } from '@/lib/use-published-catalogue'

const CLICK_PIXELS = { mouse: 4, touch: 9 }

type Item = ItemNode & { position: [number, number, number]; rotation: [number, number, number] }
type Landing = { spot: Spot; top: { id: string; height: number } | null }
type Held = {
  item: Item
  size: { width: number; height: number; depth: number }
  /** Turn in the room, whatever it stands on. */
  spin: number
  start: Landing
  /** How high its underside is when it stands on the floor. */
  floor: number
  /** Where on the piece it was taken hold of. */
  grip: Vector3
  from: { x: number; y: number; slack: number }
  pointer: number
  at: Landing
  /** The last place nothing was in the way, where it goes if it is let go over something. */
  clear: Landing
  blocked: boolean
  moving: boolean
  others: Standing[]
  kin: Set<string>
}

type Poses = ReturnType<typeof worldPoses>
type Pose = NonNullable<ReturnType<Poses['pose']>>
const yawOf = (pose: Pose) => Math.atan2(-pose.axes[0][2], pose.axes[0][0])
const nodesNow = () => useScene.getState().nodes as Record<string, AnyNode>

/** Furniture people pick up: not pictures and lights, which hang, nor fitted features. */
const isFurniture = (node: AnyNode | undefined): node is Item =>
  node?.type === 'item' && !node.asset.attachTo && node.visible !== false

const sizeOf = (item: ItemNode) => {
  const [width, height, depth] = getScaledDimensions(item)
  return { width, height, depth }
}

function familyOf(id: string, nodes: Record<string, AnyNode>, into = new Set<string>()) {
  into.add(id)
  const children = (nodes[id] as { children?: string[] } | undefined)?.children ?? []
  for (const child of children) if (!into.has(child)) familyOf(child, nodes, into)
  return into
}

const levelOf = (id: string, nodes: Record<string, AnyNode>) => {
  let at: AnyNode | undefined = nodes[id]
  while (at && at.type !== 'level') at = at.parentId ? nodes[at.parentId] : undefined
  return at?.id ?? null
}

const red = new MeshBasicNodeMaterial({
  color: '#e5484d',
  depthWrite: false,
  opacity: 0.55,
  transparent: true,
})

/**
 * Press on a piece of furniture and it moves with the pointer; let go and it stays. It never leaves the
 * room, goes flat to a wall it comes near, and turns red where something is already standing. This takes
 * the press before the camera or Pascal's own carry-and-click move can, and writes the room once, when
 * the piece is let go, as one undo step.
 */
export function FurnitureMover({ room }: { room: RoomInfo }) {
  const { gl, camera, invalidate } = useThree()
  const live = useRef(room)
  live.current = room
  const { assets } = usePublishedCatalogue()
  const published = useRef(assets)
  published.current = assets
  const tint = useRef(new Group())
  const tinted = useRef<{ from: Object3D; to: Mesh }[]>([])

  // The red copy sits exactly on the piece, wherever the viewer has drawn it this frame.
  useFrame(() => {
    if (!tint.current.visible) return
    for (const { from, to } of tinted.current) {
      from.updateWorldMatrix(true, false)
      to.matrix.copy(from.matrixWorld)
      to.matrixWorldNeedsUpdate = true
    }
  }, 0.5)

  // Pascal's measurements and refusals are for drawing plans; a piece that will not go says so in red.
  useEffect(() => {
    const tidy = () => {
      if (useOpeningGuides.getState().guides.length) useOpeningGuides.getState().clear()
      if (useAlignmentGuides.getState().guides.length) useAlignmentGuides.getState().clear()
      const { reasonAt } = usePlacementPreview.getState()
      if (reasonAt) usePlacementPreview.setState({ reasonAt: null })
    }
    const stops = [
      useOpeningGuides.subscribe(tidy),
      useAlignmentGuides.subscribe(tidy),
      usePlacementPreview.subscribe(tidy),
    ]
    return () => {
      for (const stop of stops) stop()
    }
  }, [])

  useEffect(() => {
    const canvas = gl.domElement
    const caster = new Raycaster()
    setSurfaceRaycastLayers(caster.layers)
    const group = tint.current
    let held: Held | null = null
    let escaped = false
    let pointing = false

    const aim = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect()
      caster.setFromCamera(
        new Vector2(
          ((event.clientX - box.left) / box.width) * 2 - 1,
          1 - ((event.clientY - box.top) / box.height) * 2,
        ),
        camera,
      )
      return caster.ray
    }
    const idle = () =>
      useEditor.getState().mode === 'select' &&
      !getMovingNode() &&
      !useScene.getState().readOnly &&
      !useViewer.getState().isExporting
    const swallow = (event: Event) => {
      event.stopImmediatePropagation()
      event.preventDefault()
    }

    /** The nearest item under the pointer, and where it is touched. */
    const itemUnder = (skip?: ReadonlySet<string>) => {
      let best: { id: string; hit: Intersection } | null = null
      for (const kind of ['item', 'procedural-item'] as const)
        for (const id of sceneRegistry.byType[kind] ?? []) {
          const object = sceneRegistry.nodes.get(id)
          if (!object || skip?.has(id)) continue
          // A lamp on a table is inside the table's own group: the deepest owner counts.
          for (const hit of caster.intersectObject(object, true))
            if (!best || hit.distance < best.hit.distance - 1e-6 || inside(id, best.id, hit, best))
              best = { id, hit }
        }
      return best
    }
    const inside = (id: string, holder: string, hit: Intersection, best: { hit: Intersection }) =>
      hit.object === best.hit.object && nodesNow()[id]?.parentId === holder

    const standing = (
      id: string,
      nodes: Record<string, AnyNode>,
      poses: Poses,
    ): Standing | null => {
      const node = nodes[id]
      const pose = poses.pose(id)
      if (!isFurniture(node) || !pose) return null
      return {
        ...sizeOf(node),
        x: pose.position[0],
        z: pose.position[2],
        base: pose.position[1],
        spin: yawOf(pose),
        table: !!node.asset.surface,
      }
    }

    /** Where the piece would go for this pointer: on a table if it is small and over one, else on the floor. */
    const landing = (one: Held, event: PointerEvent): Landing => {
      const ray = aim(event)
      const nodes = nodesNow()
      const reach = (height: number): Spot | null => {
        const point = ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -height), new Vector3())
        return point && { x: point.x - one.grip.x, z: point.z - one.grip.z }
      }
      const over = itemUnder(one.kin)
      const host = over && nodes[over.id]
      const pose = over && worldPoses(nodes, { explicitParents: true }).pose(over.id)
      if (
        isFurniture(host ?? undefined) &&
        pose &&
        (host as Item).asset.surface &&
        canHostOnTop(host as AnyNode) &&
        canHostSurfaceChild(host as AnyNode, 'item', one.item.id)
      ) {
        const top = sizeOf(host as Item)
        const places = placesOf(published.current.find((asset) => asset.id === one.item.asset.id))
        if (goesOnTop(one.size, top, places?.includes('table'))) {
          const height =
            pose.position[1] + (host as Item).asset.surface!.height * (host as Item).scale[1]
          const want = reach(height + one.grip.y)
          if (want) {
            const spin = yawOf(pose)
            const [c, s] = [Math.cos(spin), Math.sin(spin)]
            const [dx, dz] = [want.x - pose.position[0], want.z - pose.position[2]]
            const radius = Math.hypot(one.size.width, one.size.depth) / 2
            const keep = (value: number, span: number) => {
              const most = Math.max(0, span / 2 - Math.min(radius, span / 2))
              return Math.min(most, Math.max(-most, value))
            }
            const x = keep(dx * c - dz * s, top.width)
            const z = keep(dx * s + dz * c, top.depth)
            return {
              spot: { x: pose.position[0] + x * c + z * s, z: pose.position[2] - x * s + z * c },
              top: { id: (host as Item).id, height },
            }
          }
        }
      }
      // Pointing at a wall, or over the top of it, means the floor at its foot.
      const from = { x: ray.origin.x - one.grip.x, z: ray.origin.z - one.grip.z }
      const asked = floorPoint(live.current, from, ray.direction, reach(one.floor + one.grip.y))
      return { spot: dragFurniture(live.current, one.size, one.spin, asked), top: null }
    }

    const isBlocked = (one: Held, { spot, top }: Landing) => {
      const nodes = nodesNow()
      const piece = { ...one.size, ...spot, spin: one.spin, base: top?.height ?? one.floor }
      if (inTheWay(piece, one.others)) return true
      if (top) return false
      const levelId = levelOf(one.item.id, nodes)
      if (!levelId) return false
      const dimensions: [number, number, number] = [one.size.width, one.size.height, one.size.depth]
      const { conflictIds } = spatialGridManager.canPlaceOnFloor(
        levelId,
        [spot.x, one.floor, spot.z],
        dimensions,
        [0, one.spin, 0],
        [...one.kin],
      )
      // Furniture is measured above, at its real angle; this is for cabinets, columns and the rest.
      if (conflictIds.some((id) => nodes[id]?.type !== 'item')) return true
      const misfit = floorItemFit(nodes as never, {
        levelId,
        ...spot,
        rotationDeg: (one.spin * 180) / Math.PI,
        dimensions,
      })
      return misfit?.code === 'blocks_door'
    }

    /** Draws the piece there without writing the room, in the frame of whatever it stood on. */
    const draw = (one: Held, { spot, top }: Landing) => {
      const poses = worldPoses(nodesNow(), { explicitParents: true })
      const parent = one.item.parentId ? poses.pose(one.item.parentId) : null
      const world = [spot.x, top?.height ?? one.floor, spot.z]
      const offset = parent ? world.map((value, i) => value - parent.position[i]!) : world
      const position = (
        parent
          ? parent.axes.map((axis) => axis.reduce((sum, n, i) => sum + n * offset[i]!, 0))
          : offset
      ) as [number, number, number]
      useLiveTransforms
        .getState()
        .set(one.item.id, { position, rotation: one.item.rotation[1], hostLocal: true })
      group.visible = one.blocked
      invalidate()
    }

    const write = (one: Held, { spot, top }: Landing) => {
      const nodes = nodesNow()
      const { item } = one
      const now = nodes[item.id] as
        | (Item & { surfaceBinding?: { u: number; v: number } })
        | undefined
      if (!now) return
      if (!top && nodes[now.parentId ?? '']?.type === 'level') {
        useScene.getState().updateNode(
          now.id as AnyNodeId,
          {
            position: [spot.x, now.position[1], spot.z],
            ...(now.surfaceBinding && {
              surfaceBinding: { ...now.surfaceBinding, u: spot.x, v: spot.z },
            }),
          } as never,
        )
        return
      }
      // On to or off a table, or along it, changes what it stands on: Pascal's own move writes that.
      const family = nodeRegistry.get('item')?.placement
      const levelId = levelOf(now.id, nodes)
      if (!family || !levelId) return
      const poses = worldPoses(nodes, { explicitParents: true })
      const floor = Object.values(nodes).find(
        (node) =>
          node.type === 'slab' &&
          node.parentId === levelId &&
          surfaceFeatures(node).includes('top'),
      )
      const host = top ? nodes[top.id] : floor
      const frame = host && poses.pose(host.id)
      const world = [spot.x, top?.height ?? one.floor, spot.z]
      const offset = frame ? world.map((value, i) => value - frame.position[i]!) : world
      const gesture = createPlacementFamilyGesture({ node: now, definition: family, moving: true })
      const running = gesture.start()
      running.preview({
        ...(host && {
          host,
          feature: surfaceFeatures(host, (id) => nodes[id]).find((name) => name === 'top') ?? 'top',
        }),
        point: (frame
          ? frame.axes.map((axis) => axis.reduce((sum, n, i) => sum + n * offset[i]!, 0))
          : offset) as [number, number, number],
        parentId: levelId,
        gridStep: 0,
        // What is in the way has been looked at already.
        alt: true,
        view: '3d',
      })
      if (gesture.proposal()?.valid) running.commit()
      else running.cancel()
    }

    const begin = (one: Held) => {
      one.moving = true
      const nodes = nodesNow()
      const poses = worldPoses(nodes, { explicitParents: true })
      one.others = [...(sceneRegistry.byType.item ?? [])]
        .filter((id) => !one.kin.has(id) && isFurniture(nodes[id]))
        .map((id) => standing(id, nodes, poses))
        .filter((other) => other !== null)
      const root = sceneRegistry.nodes.get(one.item.id)
      root?.traverse((part) => {
        const mesh = part as Mesh & { isInstancedMesh?: boolean }
        if (!mesh.isMesh || mesh.isInstancedMesh || !mesh.visible) return
        const to = new Mesh(mesh.geometry, red)
        to.matrixAutoUpdate = false
        to.raycast = () => {}
        to.renderOrder = 1000
        tinted.current.push({ from: mesh, to })
        group.add(to)
      })
      canvas.style.cursor = 'grabbing'
      useViewer.getState().setInputDragging(true)
    }
    const end = (one: Held) => {
      held = null
      group.visible = false
      group.clear()
      tinted.current = []
      if (one.moving) {
        useLiveTransforms.getState().clear(one.item.id)
        useViewer.getState().setInputDragging(false)
      }
      canvas.style.cursor = ''
      invalidate()
    }

    const onDown = (event: PointerEvent) => {
      if (held) return event.target === canvas ? swallow(event) : undefined
      if (event.target !== canvas || event.button !== 0 || event.ctrlKey || event.metaKey) return
      if (!idle()) return
      aim(event)
      const found = itemUnder()
      const nodes = nodesNow()
      const item = found && nodes[found.id]
      if (!found || !isFurniture(item ?? undefined)) return
      const poses = worldPoses(nodes, { explicitParents: true })
      const pose = poses.pose(found.id)
      if (!pose) return
      swallow(event)
      canvas.setPointerCapture?.(event.pointerId)
      const piece = item as Item
      const parent = piece.parentId ? nodes[piece.parentId] : undefined
      const spot = { x: pose.position[0], z: pose.position[2] }
      const slab = Object.values(nodes).find((node) => node.type === 'slab')
      const ground =
        parent?.type === 'level'
          ? pose.position[1]
          : ((slab as { elevation?: number } | undefined)?.elevation ?? 0)
      const start: Landing = {
        spot,
        top: parent && parent.type !== 'level' ? { id: parent.id, height: pose.position[1] } : null,
      }
      useViewer.getState().setSelection({ selectedIds: [piece.id] })
      useViewer.getState().setHoveredId(null)
      held = {
        item: piece,
        size: sizeOf(piece),
        spin: yawOf(pose),
        start,
        floor: ground,
        grip: found.hit.point.clone().sub(new Vector3(...pose.position)),
        from: {
          x: event.clientX,
          y: event.clientY,
          slack: CLICK_PIXELS[event.pointerType === 'touch' ? 'touch' : 'mouse'],
        },
        pointer: event.pointerId,
        at: start,
        clear: start,
        blocked: false,
        moving: false,
        others: [],
        kin: familyOf(piece.id, nodes),
      }
      invalidate()
    }

    const onMove = (event: PointerEvent) => {
      if (escaped) return swallow(event)
      if (!held) {
        if (event.target !== canvas || event.buttons || !idle()) return
        const over = useViewer.getState().hoveredId
        const on = !!over && isFurniture(nodesNow()[over])
        // The artwork mover has its own say in the cursor, so this only takes back what it gave.
        if (on) canvas.style.cursor = 'grab'
        else if (pointing) canvas.style.cursor = ''
        pointing = on
        return
      }
      swallow(event)
      if (event.pointerId !== held.pointer) return
      if (!held.moving) {
        const far = Math.hypot(event.clientX - held.from.x, event.clientY - held.from.y)
        if (far < held.from.slack) return
        begin(held)
      }
      held.at = landing(held, event)
      held.blocked = isBlocked(held, held.at)
      if (!held.blocked) held.clear = held.at
      draw(held, held.at)
    }

    const onUp = (event: PointerEvent) => {
      if (!held && !escaped) return
      swallow(event)
      if (held && event.pointerId !== held.pointer) return
      // The click that follows belongs to this drag too.
      window.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
      escaped = false
      if (!held) return
      const one = held
      const { clear, start } = one
      const still =
        clear.top?.id === start.top?.id &&
        Math.hypot(clear.spot.x - start.spot.x, clear.spot.z - start.spot.z) < 1e-3
      if (one.moving && !still) write(one, clear)
      end(one)
    }
    const onCancel = () => {
      escaped = false
      if (held) end(held)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !held) return
      swallow(event)
      end(held)
      escaped = true
    }

    const early = { capture: true } as const
    window.addEventListener('pointerdown', onDown, early)
    window.addEventListener('pointermove', onMove, early)
    window.addEventListener('pointerup', onUp, early)
    window.addEventListener('pointercancel', onCancel, early)
    window.addEventListener('keydown', onKey, early)
    return () => {
      if (held) end(held)
      window.removeEventListener('pointerdown', onDown, early)
      window.removeEventListener('pointermove', onMove, early)
      window.removeEventListener('pointerup', onUp, early)
      window.removeEventListener('pointercancel', onCancel, early)
      window.removeEventListener('keydown', onKey, early)
    }
  }, [gl, camera, invalidate])

  return <primitive object={tint.current} visible={false} />
}

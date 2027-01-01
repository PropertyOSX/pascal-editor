'use client'

import { sceneRegistry, useLiveNodeOverrides, useScene } from '@pascal-app/core'
import { getMovingNode, useEditor } from '@pascal-app/editor'
import { setSurfaceRaycastLayers, useViewer } from '@pascal-app/viewer'
import { useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  type Intersection,
  Raycaster,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector2,
  Vector3,
} from 'three'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import { dragTo, fitsOn, type Guides, keepOn, overlaps, slideTo } from '@/lib/artwork-area'
import { moveNote, useMoveNote } from '@/lib/artwork-move-state'
import { type Area, allHole, holesIn, type RoomWall } from '@/lib/artwork-on-wall'
import { previewUrl } from '@/lib/maker-layout'
import { maker } from '@/lib/maker-state'
import type { RoomInfo } from '@/lib/property-rooms'
import {
  type ArtworkOnWall,
  currentWalls,
  moveArtwork,
  placedArtworks,
} from '@/lib/put-artwork-on-wall'
import { useGoneWalls } from './clear-walls'

/** How close to the middle of the wall an artwork catches on it. */
const CATCH = 0.05
const CLICK_PIXELS = 4
const LINE = 0.012

type Spot = { x: number; y: number }
type Held = {
  artwork: ArtworkOnWall
  /** Where on the artwork it was taken hold of. */
  grab: Spot
  from: { x: number; y: number }
  at: { wall: RoomWall; area: Area }
  moving: boolean
}

/** Where a ray meets the plane of a wall, from the side people see, in the wall's own measure. */
function onPlane(ray: Raycaster['ray'], wall: RoomWall) {
  const { corner, normal, right } = wall
  const facing = ray.direction.x * normal.x + ray.direction.z * normal.z
  if (facing > -1e-4) return null
  const [dx, dz] = [corner.x - ray.origin.x, corner.z - ray.origin.z]
  const distance = (dx * normal.x + dz * normal.z) / facing
  if (distance <= 0) return null
  const point = ray.at(distance, new Vector3())
  return {
    distance,
    x: (point.x - corner.x) * right.x + (point.z - corner.z) * right.z,
    y: point.y - wall.floor,
  }
}

/** The wall under the pointer, of those in view. */
function wallUnder(ray: Raycaster['ray'], walls: readonly RoomWall[], gone: ReadonlySet<string>) {
  let best: { wall: RoomWall; distance: number; x: number; y: number } | null = null
  for (const wall of walls) {
    if (gone.has(wall.id)) continue
    const hit = onPlane(ray, wall)
    if (!hit || hit.x < 0 || hit.x > wall.width || hit.y < 0 || hit.y > wall.height) continue
    if (!best || hit.distance < best.distance) best = { wall, ...hit }
  }
  return best
}

const inside = (area: Area, { x, y }: Spot) =>
  x >= area.x && x <= area.x + area.w && y >= area.y && y <= area.y + area.h

/**
 * Lets an artwork that is already on a wall be taken hold of and dragged along it, or to another wall. The
 * wall is only written when it is let go, as one undo step.
 */
export function ArtworkMover({ room }: { room: RoomInfo }) {
  const { gl, camera, invalidate } = useThree()
  const gone = useGoneWalls()
  const [chosen, setChosen] = useState<string | null>(null)
  const [shown, setShown] = useState<(Held['at'] & { guides: Guides; crossing: boolean }) | null>(
    null,
  )
  const live = useRef({ gone, room })
  live.current = { gone, room }
  // Read again whenever the room changes, so an undo moves the frame too.
  const nodes = useScene((state) => state.nodes)
  const materials = useScene((state) => state.materials)
  // biome-ignore lint/correctness/useExhaustiveDependencies: placedArtworks reads the nodes and materials itself
  const artwork = useMemo(
    () =>
      chosen
        ? (placedArtworks(currentWalls(room)).find((one) => one.regionId === chosen) ?? null)
        : null,
    [chosen, room, nodes, materials],
  )
  const mode = useEditor((state) => state.mode)

  useEffect(() => {
    if (chosen && (!artwork || mode !== 'select')) setChosen(null)
  }, [chosen, artwork, mode])
  useEffect(() => {
    if (!chosen) moveNote.set(null)
    invalidate()
  }, [chosen, invalidate])
  useEffect(() => () => moveNote.set(null), [])

  useEffect(() => {
    const canvas = gl.domElement
    const caster = new Raycaster()
    setSurfaceRaycastLayers(caster.layers)
    let held: Held | null = null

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
    /** The artwork under the pointer, unless furniture stands in front of it. */
    const artworkUnder = (event: PointerEvent, checkFurniture: boolean) => {
      const walls = currentWalls(live.current.room)
      const hit = wallUnder(aim(event), walls, live.current.gone)
      if (!hit) return null
      const found = placedArtworks([hit.wall])
        .filter((one) => inside(one.area, hit))
        .at(-1)
      if (!found) return null
      if (checkFurniture) {
        const hits: Intersection[] = []
        for (const id of sceneRegistry.byType.item ?? []) {
          const item = sceneRegistry.nodes.get(id)
          if (item) caster.intersectObject(item, true, hits)
        }
        if (hits.some((one) => one.distance < hit.distance - 0.03)) return null
      }
      return { artwork: found, x: hit.x, y: hit.y }
    }
    // Escape puts the artwork back while the button is still down; the rest of that press is ours too.
    let escaped = false
    const swallow = (event: Event) => {
      event.stopImmediatePropagation()
      event.preventDefault()
    }

    const show = (next: Held, guides: Guides) => {
      const crossing =
        holesIn(next.at.wall, next.at.area).length > 0 ||
        holesIn(next.artwork.wall, next.artwork.area).length > 0
      setShown({ ...next.at, guides, crossing })
      invalidate()
      return crossing
    }
    const begin = (next: Held) => {
      next.moving = true
      const wall = useScene.getState().nodes[next.artwork.wallId as never] as
        | { faceRegions?: { id: string }[] }
        | undefined
      // The one on the wall steps aside for the one in the hand.
      useLiveNodeOverrides.getState().set(next.artwork.wallId, {
        faceRegions: wall?.faceRegions?.filter((one) => one.id !== next.artwork.regionId),
      })
      useScene.getState().markDirty(next.artwork.wallId as never)
    }
    const end = (next: Held) => {
      if (next.moving) {
        useLiveNodeOverrides.getState().clearFields(next.artwork.wallId, ['faceRegions'])
        useScene.getState().markDirty(next.artwork.wallId as never)
      }
      held = null
      setShown(null)
      canvas.style.cursor = ''
      invalidate()
    }

    const onDown = (event: PointerEvent) => {
      if (event.target !== canvas || event.button !== 0 || held || !idle()) return
      const found = artworkUnder(event, true)
      if (!found) return setChosen(null)
      swallow(event)
      canvas.setPointerCapture?.(event.pointerId)
      useViewer.getState().setSelection({ selectedIds: [] })
      useViewer.getState().setHoveredId(null)
      const { artwork: taken } = found
      setChosen(taken.regionId)
      moveNote.set({ text: null })
      held = {
        artwork: taken,
        grab: { x: found.x - taken.area.x, y: found.y - taken.area.y },
        from: { x: event.clientX, y: event.clientY },
        at: { wall: taken.wall, area: taken.area },
        moving: false,
      }
      canvas.style.cursor = 'grabbing'
    }

    const onMove = (event: PointerEvent) => {
      if (escaped) return swallow(event)
      if (!held) {
        if (event.target === canvas && !event.buttons && idle())
          canvas.style.cursor = artworkUnder(event, false) ? 'grab' : ''
        return
      }
      swallow(event)
      if (!held.moving) {
        const far = Math.hypot(event.clientX - held.from.x, event.clientY - held.from.y)
        if (far < CLICK_PIXELS) return
        begin(held)
      }
      const ray = aim(event)
      const walls = currentWalls(live.current.room)
      const placed = placedArtworks(walls).filter((one) => one.regionId !== held!.artwork.regionId)
      const others = (wall: RoomWall) =>
        placed.filter((one) => one.wallId === wall.id).map((one) => one.area)
      const { grab, at } = held
      const size = { w: at.area.w, h: at.area.h }
      const over = wallUnder(ray, walls, live.current.gone)
      let text: string | null = null
      if (over && over.wall.id !== at.wall.id) {
        const there = dragTo(over.wall, { ...size, x: over.x - grab.x, y: over.y - grab.y }, CATCH)
        if (!fitsOn(over.wall, size)) text = `It is too big for ${over.wall.name}.`
        else if (others(over.wall).some((one) => overlaps(one, there.area)))
          text = `There is already an artwork there on ${over.wall.name}.`
        else {
          held.at = { wall: over.wall, area: there.area }
          const crossing = show(held, there.guides)
          return moveNote.set({ text: crossing ? CROSSING : null })
        }
      }
      const hit = onPlane(ray, at.wall)
      if (!hit) return
      const wanted = dragTo(at.wall, { ...size, x: hit.x - grab.x, y: hit.y - grab.y }, CATCH)
      const area = keepOn(at.wall, slideTo(at.area, wanted.area, others(at.wall)))
      const stopped = Math.hypot(area.x - wanted.area.x, area.y - wanted.area.y) > 0.005
      held.at = { wall: at.wall, area }
      const crossing = show(held, {
        across: wanted.guides.across && Math.abs(area.x - wanted.area.x) < 1e-6,
        up: wanted.guides.up && Math.abs(area.y - wanted.area.y) < 1e-6,
      })
      moveNote.set({
        text: text ?? (stopped ? 'Another artwork is in the way.' : crossing ? CROSSING : null),
      })
    }

    const onUp = (event: PointerEvent) => {
      if (!held && !escaped) return
      swallow(event)
      // The click that follows belongs to this drag too.
      window.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
      escaped = false
      if (!held) return
      const { artwork: taken, at, moving } = held
      end(held)
      const still =
        at.wall.id === taken.wall.id &&
        Math.hypot(at.area.x - taken.area.x, at.area.y - taken.area.y) < 0.001
      if (!moving || still) return moveNote.set({ text: null })
      const now = holesIn(taken.wall, taken.area).length > 0
      const there = holesIn(at.wall, at.area)
      if (allHole(there, at.area))
        return moveNote.set({
          text: 'There is no wall there, only a door or window. It has not moved.',
        })
      if (now || there.length > 0)
        return moveNote.set({
          text: now
            ? 'It is cut to fit round a door or window where it is, so it has to be made again for the new place. It has not moved.'
            : 'There it goes across a door or window, so it has to be made again to fit. It has not moved.',
          remake: {
            artworkId: taken.artworkId,
            wall: at.wall.index,
            area: at.area,
            style: taken.style,
            replaces: { wallId: taken.wallId, regionId: taken.regionId },
          },
        })
      const moved = moveArtwork(taken, at.wall, at.area)
      moveNote.set({ text: moved ? null : 'It could not be moved. Please try again.' })
    }
    const onCancel = () => {
      escaped = false
      if (held) end(held)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (held) {
        swallow(event)
        end(held)
        escaped = true
        moveNote.set({ text: null })
      } else setChosen(null)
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

  if (!artwork || (!shown && gone.has(artwork.wallId))) return null
  const { wall, area } = shown ?? artwork
  return (
    <group
      position={[
        wall.corner.x + wall.normal.x * 0.006,
        wall.floor,
        wall.corner.z + wall.normal.z * 0.006,
      ]}
      rotation={[0, Math.atan2(wall.normal.x, wall.normal.z), 0]}
    >
      {shown && <Ghost area={area} url={previewUrl(artwork.artworkId, artwork.style)} />}
      <Frame area={area} colour={shown?.crossing ? '#f0a020' : '#1f6feb'} />
      {shown?.guides.across && (
        <Bar colour="#e5484d" h={wall.height} w={LINE} x={wall.width / 2} y={wall.height / 2} />
      )}
      {shown?.guides.up && (
        <Bar colour="#e5484d" h={LINE} w={wall.width} x={wall.width / 2} y={wall.height / 2} />
      )}
    </group>
  )
}

const CROSSING = 'Across a door or window it has to be made again to fit.'

const paints = new Map<string, MeshBasicNodeMaterial>()
function paint(colour: string) {
  let made = paints.get(colour)
  if (!made) {
    made = new MeshBasicNodeMaterial({ color: colour, depthTest: false, transparent: true })
    paints.set(colour, made)
  }
  return made
}

function Bar({
  x,
  y,
  w,
  h,
  colour,
}: {
  x: number
  y: number
  w: number
  h: number
  colour: string
}) {
  return (
    <mesh material={paint(colour)} position={[x, y, 0.002]} raycast={() => null} renderOrder={1002}>
      <planeGeometry args={[w, h]} />
    </mesh>
  )
}

function Frame({ area, colour }: { area: Area; colour: string }) {
  const { x, y, w, h } = area
  return (
    <>
      <Bar colour={colour} h={LINE} w={w + LINE} x={x + w / 2} y={y} />
      <Bar colour={colour} h={LINE} w={w + LINE} x={x + w / 2} y={y + h} />
      <Bar colour={colour} h={h} w={LINE} x={x} y={y + h / 2} />
      <Bar colour={colour} h={h} w={LINE} x={x + w} y={y + h / 2} />
    </>
  )
}

/** The artwork itself while it is in the hand. */
function Ghost({ area, url }: { area: Area; url: string }) {
  const invalidate = useThree((state) => state.invalidate)
  const [picture, setPicture] = useState<Texture | null>(null)
  useEffect(() => {
    let wanted = true
    let loaded: Texture | null = null
    new TextureLoader().load(url, (texture) => {
      if (!wanted) return texture.dispose()
      texture.colorSpace = SRGBColorSpace
      loaded = texture
      setPicture(texture)
      invalidate()
    })
    return () => {
      wanted = false
      loaded?.dispose()
    }
  }, [url, invalidate])
  const material = useMemo(
    () =>
      new MeshBasicNodeMaterial(
        picture
          ? { map: picture, opacity: 0.95, transparent: true }
          : { color: '#d9d2c4', opacity: 0.6, transparent: true },
      ),
    [picture],
  )
  useEffect(() => () => material.dispose(), [material])
  return (
    <mesh
      material={material}
      position={[area.x + area.w / 2, area.y + area.h / 2, 0]}
      raycast={() => null}
      renderOrder={1001}
    >
      <planeGeometry args={[area.w, area.h]} />
    </mesh>
  )
}

/** What can be done with the artwork that is chosen, or why it stopped. */
export function ArtworkMoveCard() {
  const note = useMoveNote()
  if (!note) return null
  const { remake } = note
  return (
    <div
      className="dark pointer-events-auto absolute bottom-16 left-1/2 z-30 w-max max-w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 rounded-xl border border-border bg-background/95 px-4 py-2.5 text-center text-foreground text-sm shadow-xl"
      role="status"
    >
      <p>{note.text ?? 'Drag your artwork along the wall, or on to another one.'}</p>
      {remake && (
        <div className="mt-2 flex justify-center gap-2">
          <button
            className="rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground text-xs"
            onClick={() => {
              moveNote.set(null)
              maker.open(remake)
            }}
            type="button"
          >
            Make it again there
          </button>
          <button
            className="rounded-lg border border-border px-3 py-1.5 font-medium text-xs hover:bg-accent"
            onClick={() => moveNote.set({ text: null })}
            type="button"
          >
            Leave it where it is
          </button>
        </div>
      )}
    </div>
  )
}

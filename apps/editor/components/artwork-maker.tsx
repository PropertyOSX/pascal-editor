'use client'

import { useEditor } from '@pascal-app/editor'
import { ImagePlus, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  type Corner,
  dragTo,
  type Guides,
  keepOn,
  middleOf,
  pullCorner,
  SMALLEST,
} from '@/lib/artwork-area'
import { type Area, allHole, holesIn, type RoomWall } from '@/lib/artwork-on-wall'
import { drawWall, wallDrawing } from '@/lib/maker-draw'
import {
  ARTWORK_STYLES,
  type Artwork,
  type ArtworkSpec,
  type ArtworkStyle,
  cropFor,
  previewUrl,
  QUALITY_TEXT,
  quality,
  styleFacts,
  TILE_SIZES,
  tooMuch,
} from '@/lib/maker-layout'
import { type MakerStart, maker, remadeFor, useMaker } from '@/lib/maker-state'
import type { RoomInfo } from '@/lib/property-rooms'
import { currentWalls, putArtworkOnWall, takeArtworkOffWalls } from '@/lib/put-artwork-on-wall'

const POLL_MS = 4000
const WORKING_SIZE = 1600
const PICTURE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const GROUTS = [
  { value: '#f3f1ec', label: 'White' },
  { value: '#c9c5bc', label: 'Light grey' },
  { value: '#8a8781', label: 'Grey' },
  { value: '#3b3a38', label: 'Charcoal' },
]
const PRIMARY =
  'rounded-lg bg-[#20211f] px-4 py-2 font-medium text-[#f5f1e8] text-sm hover:bg-black disabled:opacity-50'
const PLAIN =
  'rounded-lg border border-[#20211f]/25 bg-white px-3 py-1.5 text-[#20211f] text-sm hover:bg-[#f5f1e8] disabled:opacity-50'
const FIELD =
  'w-full rounded-md border border-[#20211f]/25 bg-white px-2 py-1.5 text-[#20211f] text-sm'

type Picture = {
  image: HTMLCanvasElement
  /** The original's own size, which decides how sharp the result can be. */
  width: number
  height: number
  source: { file: File } | { from: string }
  name: string
}
const DEFAULT_LOOK: Pick<ArtworkSpec, 'tile' | 'mosaic'> = {
  tile: { w: 300, h: 300, grout: 3, colour: GROUTS[0]!.value },
  mosaic: { size: 20, grout: 2, colours: 24, colour: GROUTS[1]!.value },
}

async function ask<T>(path: string, init?: RequestInit): Promise<T> {
  const reply = await fetch(path, { cache: 'no-store', ...init })
  const body = (await reply.json().catch(() => null)) as (T & { error?: string }) | null
  if (!reply.ok)
    throw Object.assign(new Error(body?.error || 'That did not work. Please try again.'), { body })
  return body as T
}
const send = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

function toCanvas(image: ImageBitmap | HTMLImageElement) {
  const scale = Math.min(1, WORKING_SIZE / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}

/** The way in, from the Paint tab. */
export function OpenMaker() {
  return (
    <button
      className="mx-3 mt-2 mb-2 flex shrink-0 items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 font-medium text-xs hover:bg-raised"
      onClick={() => {
        useEditor.getState().setMode('select')
        maker.open()
      }}
      type="button"
    >
      <ImagePlus className="h-4 w-4" /> Make your own
    </button>
  )
}

/**
 * One picture of the customer's own, on one wall at its real size, as a mural, a wall print, a tile mural
 * and a mosaic. What they make is kept in their private catalogue.
 */
export function ArtworkMaker(props: { room: RoomInfo; sceneId: string; staff: boolean }) {
  const open = useMaker()
  return open ? <Maker {...props} start={open.start} /> : null
}

function Maker({
  room,
  sceneId,
  staff,
  start,
}: {
  room: RoomInfo
  sceneId: string
  staff: boolean
  /** An artwork that is being moved to a place it has to be made again for. */
  start?: MakerStart
}) {
  const [tab, setTab] = useState<'new' | 'catalogue'>(staff ? 'catalogue' : 'new')
  const [artworks, setArtworks] = useState<Artwork[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [again, setAgain] = useState<Artwork | null>(null)
  const [walls] = useState(() => currentWalls(room))
  const dialog = useRef<HTMLDivElement>(null)
  const moved = start && artworks?.find((artwork) => artwork.id === start.artworkId)

  const load = useCallback(async () => {
    try {
      setArtworks(
        (await ask<{ artworks: Artwork[] }>(`/api/designs${staff ? '?staff=1' : ''}`)).artworks,
      )
      setError(null)
    } catch (problem) {
      setError((problem as Error).message)
    }
  }, [staff])
  useEffect(() => void load(), [load])
  const making = artworks?.some((artwork) => artwork.state === 'making')
  useEffect(() => {
    if (!making) return
    const timer = setInterval(() => void load(), POLL_MS)
    return () => clearInterval(timer)
  }, [making, load])
  useEffect(() => {
    dialog.current?.focus()
    // The editor listens for keys on the page: typing a size here must not move furniture.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') maker.close()
      event.stopPropagation()
    }
    const node = dialog.current
    node?.addEventListener('keydown', onKey)
    return () => node?.removeEventListener('keydown', onKey)
  }, [])

  return createPortal(
    <div className="pointer-events-auto fixed inset-0 z-[70] flex bg-black/55 sm:p-4">
      <div
        aria-label="Make your own"
        aria-modal="true"
        className="m-auto flex h-full max-h-[860px] w-full max-w-[1280px] flex-col overflow-hidden bg-[#f5f1e8] text-[#20211f] shadow-2xl outline-none sm:rounded-xl"
        ref={dialog}
        role="dialog"
        tabIndex={-1}
      >
        <header className="flex shrink-0 items-center gap-2 border-[#20211f]/15 border-b px-4 py-3">
          <h2 className="mr-auto font-semibold text-base sm:mr-3 sm:text-lg">
            {staff ? "Customer's artworks" : 'Make your own'}
          </h2>
          {!staff && (
            <nav className="flex gap-1">
              {(
                [
                  ['new', 'New artwork'],
                  ['catalogue', 'My catalogue'],
                ] as const
              ).map(([id, label]) => (
                <button
                  aria-pressed={tab === id}
                  className="whitespace-nowrap rounded-lg px-2 py-1.5 text-sm hover:bg-white aria-pressed:bg-white aria-pressed:font-medium sm:px-3"
                  key={id}
                  onClick={() => setTab(id)}
                  type="button"
                >
                  {label}
                  {id === 'catalogue' && artworks?.length ? ` (${artworks.length})` : ''}
                </button>
              ))}
            </nav>
          )}
          <button
            aria-label="Close"
            className="ml-auto rounded-lg p-2 hover:bg-white"
            onClick={maker.close}
            type="button"
          >
            <X className="h-5 w-5" />
          </button>
        </header>
        {tab === 'new' && start && !again && !moved && (
          <p className="m-auto p-6 text-center text-sm" role={artworks ? 'alert' : undefined}>
            {error ??
              (artworks
                ? 'That artwork is no longer in your catalogue, so it cannot be made again.'
                : 'Opening your artwork…')}
          </p>
        )}
        {tab === 'new' && walls.length > 0 && (!start || again || moved) && (
          <NewArtwork
            again={again ?? moved ?? null}
            key={(again ?? moved)?.id ?? 'new'}
            start={again ? undefined : start}
            onMade={async () => {
              await load()
              setAgain(null)
              setTab('catalogue')
            }}
            sceneId={sceneId}
            walls={walls}
          />
        )}
        {tab === 'catalogue' && (
          <Catalogue
            artworks={artworks}
            error={error}
            onAgain={(artwork) => {
              setAgain(artwork)
              setTab('new')
            }}
            onChanged={load}
            sceneId={sceneId}
            staff={staff}
            walls={walls}
          />
        )}
      </div>
    </div>,
    document.body,
  )
}

const centimetres = (metres: number) => Math.round(metres * 1000) / 10

function Size({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (metres: number) => void
}) {
  const [text, setText] = useState<string | null>(null)
  const commit = () => {
    const typed = Number.parseFloat(text ?? '')
    if (Number.isFinite(typed)) onChange(Math.min(max, Math.max(min, typed / 100)))
    setText(null)
  }
  return (
    <label className="block text-xs">
      {label} (cm)
      <input
        className={FIELD}
        inputMode="decimal"
        onBlur={commit}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => event.key === 'Enter' && commit()}
        value={text ?? centimetres(value)}
      />
    </label>
  )
}

function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <label className="block text-xs">
      {label}
      <select
        className={FIELD}
        onChange={(event) => {
          const chosen = options.find((option) => String(option.value) === event.target.value)
          if (chosen) onChange(chosen.value)
        }}
        value={String(value)}
      >
        {options.map((option) => (
          <option key={option.value} value={String(option.value)}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function NewArtwork({
  walls,
  sceneId,
  again,
  start,
  onMade,
}: {
  walls: RoomWall[]
  sceneId: string
  again: Artwork | null
  start?: MakerStart
  onMade: () => Promise<void>
}) {
  const [picture, setPicture] = useState<Picture | null>(null)
  const [name, setName] = useState(again?.name ?? '')
  const [wallIndex, setWallIndex] = useState(start?.wall ?? walls[0]!.index)
  const wall = walls.find((candidate) => candidate.index === wallIndex) ?? walls[0]!
  const [area, setArea] = useState<Area>(
    start?.area ?? { x: 0, y: 0, w: wall.width, h: wall.height },
  )
  const [view, setView] = useState({ zoom: 1, x: 0.5, y: 0.5 })
  const [moving, setMoving] = useState<'area' | 'picture'>('area')
  const [guides, setGuides] = useState<Guides | null>(null)
  const [style, setStyle] = useState<ArtworkStyle>(start?.style ?? 'mural')
  const [styles, setStyles] = useState<ArtworkStyle[]>(
    start ? [start.style] : ARTWORK_STYLES.map((s) => s.id),
  )
  const [look, setLook] = useState(
    again?.spec ? { tile: again.spec.tile, mosaic: again.spec.mosaic } : DEFAULT_LOOK,
  )
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 800, height: 500 })

  // Reuse the picture of an earlier artwork.
  useEffect(() => {
    if (!again) return
    let current = true
    const image = new Image()
    image.onload = () => {
      if (!current) return
      const small = toCanvas(image)
      if (start && again.spec) setView(viewOf(small, again.spec))
      setPicture({
        image: small,
        width: small.width,
        height: small.height,
        source: { from: again.id },
        name: again.name,
      })
    }
    image.onerror = () => current && setError('That picture could not be opened.')
    image.src = `/api/designs/${again.id}/picture.jpg`
    return () => {
      current = false
    }
  }, [again, start])

  useEffect(() => {
    const node = frame.current
    if (!node) return
    const measure = () => {
      const { width, height } = node.getBoundingClientRect()
      if (width > 0 && height > 0) setSize({ width, height })
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(node)
    return () => watch.disconnect()
  }, [])

  const holes = useMemo(() => holesIn(wall, area), [wall, area])
  const crop = useMemo(
    () => cropFor(picture ?? { width: area.w, height: area.h }, area, view),
    [picture, area, view],
  )
  const ratio = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1)
  useEffect(() => {
    const node = canvas.current
    if (!node) return
    const request = requestAnimationFrame(() => {
      node.width = Math.round(size.width * ratio)
      node.height = Math.round(size.height * ratio)
      if (tooMuch({ styles: [style], area, ...look })) return
      drawWall(node, wall, area, picture?.image ?? null, crop, style, { ...look, holes })
    })
    return () => cancelAnimationFrame(request)
  }, [size, ratio, wall, area, picture, crop, style, look, holes])

  const choose = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    if (!PICTURE_TYPES.includes(file.type)) return setError('Use a JPG, PNG or WebP picture.')
    if (file.size > 40 * 1024 * 1024) return setError('Use a picture under 40 MB.')
    try {
      const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
      setPicture({
        image: toCanvas(image),
        width: image.width,
        height: image.height,
        source: { file },
        name: file.name,
      })
      setName((old) => old || file.name.replace(/\.[^.]+$/, '').slice(0, 80))
      setView({ zoom: 1, x: 0.5, y: 0.5 })
      image.close()
    } catch {
      setError('That picture could not be opened. Try a JPG or PNG.')
    }
  }
  const chooseWall = (index: number) => {
    const next = walls.find((candidate) => candidate.index === index)!
    setWallIndex(index)
    setArea({ x: 0, y: 0, w: next.width, h: next.height })
  }
  const place = (change: Partial<Area>) =>
    setArea((old) => {
      const next = { ...old, ...change }
      return keepOn(wall, {
        ...next,
        w: Math.min(next.w, wall.width),
        h: Math.min(next.h, wall.height),
      })
    })

  const drag = useRef<{ x: number; y: number; view: typeof view } | null>(null)
  const move = (event: React.PointerEvent) => {
    if (!drag.current || !picture) return
    const { scale } = wallDrawing(size, wall)
    setView({
      zoom: view.zoom,
      x: Math.min(
        1 - crop.w / 2,
        Math.max(
          crop.w / 2,
          drag.current.view.x - ((event.clientX - drag.current.x) / (area.w * scale)) * crop.w,
        ),
      ),
      y: Math.min(
        1 - crop.h / 2,
        Math.max(
          crop.h / 2,
          drag.current.view.y - ((event.clientY - drag.current.y) / (area.h * scale)) * crop.h,
        ),
      ),
    })
  }

  // A reused picture is only held here as a small copy; the service checks the original's real size.
  const sharpness =
    picture && 'file' in picture.source ? quality(crop.w * picture.width, area.w) : null
  const problem = allHole(holes, area)
    ? 'There is no wall here, only a door or window. Move it so some of it is on the wall.'
    : tooMuch({ styles, area, ...look })
  const reusing = picture !== null && 'from' in picture.source
  const ready = picture && name.trim() && styles.length > 0 && !problem && (confirmed || reusing)

  const make = async () => {
    if (!picture) return
    setError(null)
    setBusy('Sending your picture…')
    try {
      const { source } = picture
      const started = await ask<{ id: string; uploadUrl?: string }>(
        '/api/designs',
        send(
          'from' in source
            ? { name: name.trim(), from: source.from }
            : {
                name: name.trim(),
                type: source.file.type,
                bytes: source.file.size,
                confirmed: true,
              },
        ),
      )
      if ('file' in source && started.uploadUrl) {
        const uploaded = await fetch(started.uploadUrl, {
          method: 'PUT',
          headers: { 'content-type': source.file.type },
          body: source.file,
        })
        if (!uploaded.ok) throw new Error('Your picture could not be sent. Please try again.')
      }
      const spec: ArtworkSpec = {
        sceneId,
        wall: wall.index,
        place: { x: area.x, y: area.y },
        area: { w: area.w, h: area.h },
        holes,
        crop,
        styles,
        ...look,
      }
      await ask(`/api/designs/${started.id}`, send(spec))
      if (start) remadeFor.set(started.id, start.replaces)
      await onMade()
    } catch (failure) {
      setError((failure as Error).message)
      setBusy(null)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      <section className="flex shrink-0 flex-col lg:min-h-0 lg:flex-1 lg:shrink">
        <div className="grid shrink-0 grid-cols-2 gap-2 px-4 pt-3 sm:flex sm:flex-wrap">
          {ARTWORK_STYLES.map((option) => (
            <button
              aria-pressed={style === option.id}
              className="rounded-lg border border-transparent px-3 py-1.5 text-left hover:bg-white aria-pressed:border-[#20211f]/30 aria-pressed:bg-white"
              key={option.id}
              onClick={() => setStyle(option.id)}
              type="button"
            >
              <span className="block font-medium text-sm">{option.label}</span>
              <span className="block text-[#20211f]/65 text-xs">{option.note}</span>
            </button>
          ))}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pt-3">
          <fieldset className="flex rounded-lg border border-[#20211f]/25 bg-white p-0.5">
            <legend className="sr-only">What dragging moves</legend>
            {(
              [
                ['area', 'Move on wall'],
                ['picture', 'Move picture inside'],
              ] as const
            ).map(([id, label]) => (
              <button
                aria-pressed={moving === id}
                className="rounded-md px-3 py-1 text-sm aria-pressed:bg-[#20211f] aria-pressed:text-[#f5f1e8] disabled:opacity-40"
                disabled={id === 'picture' && !picture}
                key={id}
                onClick={() => setMoving(id)}
                type="button"
              >
                {label}
              </button>
            ))}
          </fieldset>
          <button className={PLAIN} onClick={() => setArea(middleOf(wall, area))} type="button">
            Centre on wall
          </button>
          <span className="text-[#20211f]/65 text-xs">
            {moving === 'picture'
              ? 'Drag the picture to choose the part you see.'
              : area.w > wall.width - 0.005 && area.h > wall.height - 0.005
                ? 'It fills the wall. Pull a corner to make it smaller.'
                : 'Drag it around the wall, or pull a corner to change its size.'}
          </span>
        </div>
        <div
          className="relative h-[70vw] max-h-[60vh] shrink-0 lg:h-auto lg:max-h-none lg:min-h-0 lg:flex-1"
          ref={frame}
        >
          <canvas
            aria-label={`${wall.name} with your picture as a ${style}`}
            className="absolute inset-0 h-full w-full touch-none"
            onPointerDown={(event) => {
              if (!picture || moving !== 'picture') return
              event.currentTarget.setPointerCapture(event.pointerId)
              drag.current = {
                x: event.clientX,
                y: event.clientY,
                view: { ...view, x: crop.x + crop.w / 2, y: crop.y + crop.h / 2 },
              }
            }}
            onPointerMove={move}
            onPointerUp={() => {
              drag.current = null
            }}
            ref={canvas}
            onPointerCancel={() => {
              drag.current = null
            }}
            style={{ cursor: moving === 'picture' ? 'grab' : 'default' }}
          />
          <AreaHandles
            active={moving === 'area'}
            area={area}
            guides={guides}
            onChange={(next, caught) => {
              setArea(next)
              setGuides(caught)
            }}
            size={size}
            wall={wall}
          />
          {!picture && !again && (
            <label className="absolute inset-0 m-auto flex h-fit w-fit cursor-pointer items-center gap-2 rounded-lg bg-[#20211f] px-5 py-3 font-medium text-[#f5f1e8] text-sm shadow-lg hover:bg-black">
              <ImagePlus className="h-5 w-5" /> Choose a picture
              <input
                accept={PICTURE_TYPES.join(',')}
                className="sr-only"
                onChange={(event) => void choose(event.target.files?.[0])}
                type="file"
              />
            </label>
          )}
        </div>
        {picture && (
          <div className="flex shrink-0 items-center gap-3 px-4 pb-3 text-xs">
            <label className="flex flex-1 items-center gap-2">
              Zoom
              <input
                className="flex-1"
                max={4}
                min={1}
                onChange={(event) =>
                  setView({
                    x: crop.x + crop.w / 2,
                    y: crop.y + crop.h / 2,
                    zoom: Number(event.target.value),
                  })
                }
                step={0.02}
                type="range"
                value={view.zoom}
              />
            </label>
            {!again && (
              <label className="cursor-pointer underline">
                Change picture
                <input
                  accept={PICTURE_TYPES.join(',')}
                  className="sr-only"
                  onChange={(event) => void choose(event.target.files?.[0])}
                  type="file"
                />
              </label>
            )}
          </div>
        )}
      </section>
      <aside className="flex w-full shrink-0 flex-col gap-4 border-[#20211f]/15 border-t p-4 lg:w-[320px] lg:overflow-y-auto lg:border-t-0 lg:border-l">
        <div>
          <h3 className="mb-1.5 font-medium text-sm">Wall</h3>
          {walls.some((candidate) => candidate.index > 3) ? (
            <select
              aria-label="Wall"
              className={`${FIELD} mb-2`}
              onChange={(event) => chooseWall(Number(event.target.value))}
              value={wall.index}
            >
              {walls.map((candidate) => (
                <option key={candidate.id} value={candidate.index}>
                  {candidate.name}
                </option>
              ))}
            </select>
          ) : (
            <div className="mb-2 grid grid-cols-4 gap-1">
              {walls.map((candidate) => (
                <button
                  aria-pressed={candidate.index === wall.index}
                  className="rounded-md border border-[#20211f]/20 py-1.5 text-sm hover:bg-white aria-pressed:bg-[#20211f] aria-pressed:text-[#f5f1e8]"
                  key={candidate.id}
                  onClick={() => chooseWall(candidate.index)}
                  type="button"
                >
                  {candidate.index + 1}
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Size
              label="Width"
              max={wall.width}
              min={SMALLEST}
              onChange={(w) => place({ w })}
              value={area.w}
            />
            <Size
              label="Height"
              max={wall.height}
              min={SMALLEST}
              onChange={(h) => place({ h })}
              value={area.h}
            />
            <Size
              label="From the left"
              max={wall.width - area.w}
              min={0}
              onChange={(x) => place({ x })}
              value={area.x}
            />
            <Size
              label="Up from the floor"
              max={wall.height - area.h}
              min={0}
              onChange={(y) => place({ y })}
              value={area.y}
            />
          </div>
          {(area.w < wall.width || area.h < wall.height) && (
            <button
              className="mt-1.5 text-xs underline"
              onClick={() => setArea({ x: 0, y: 0, w: wall.width, h: wall.height })}
              type="button"
            >
              Use the whole wall
            </button>
          )}
        </div>
        {style === 'tiles' && (
          <div className="grid grid-cols-2 gap-2">
            <Choice
              label="Tile size"
              onChange={(value) => {
                const [w, h] = value.split('x').map(Number)
                setLook({ ...look, tile: { ...look.tile, w: w!, h: h! } })
              }}
              options={TILE_SIZES.map(([w, h]) => ({
                value: `${w}x${h}`,
                label: `${w / 10} × ${h / 10} cm`,
              }))}
              value={`${look.tile.w}x${look.tile.h}`}
            />
            <Choice
              label="Grout"
              onChange={(tileColour) =>
                setLook({ ...look, tile: { ...look.tile, colour: tileColour } })
              }
              options={GROUTS}
              value={look.tile.colour}
            />
          </div>
        )}
        {style === 'mosaic' && (
          <div className="grid grid-cols-2 gap-2">
            <Choice
              label="Piece size"
              onChange={(piece) => setLook({ ...look, mosaic: { ...look.mosaic, size: piece } })}
              options={[10, 15, 20, 25, 48].map((mm) => ({ value: mm, label: `${mm} mm` }))}
              value={look.mosaic.size}
            />
            <Choice
              label="Grout"
              onChange={(grout) => setLook({ ...look, mosaic: { ...look.mosaic, colour: grout } })}
              options={GROUTS}
              value={look.mosaic.colour}
            />
            <Choice
              label="Colours"
              onChange={(colours) => setLook({ ...look, mosaic: { ...look.mosaic, colours } })}
              options={[8, 12, 16, 24, 32, 40].map((n) => ({ value: n, label: String(n) }))}
              value={look.mosaic.colours}
            />
          </div>
        )}
        <fieldset>
          <legend className="mb-1.5 font-medium text-sm">Make these</legend>
          {ARTWORK_STYLES.map((option) => (
            <label className="flex items-center gap-2 py-1 text-sm" key={option.id}>
              <input
                checked={styles.includes(option.id)}
                onChange={(event) =>
                  setStyles(
                    ARTWORK_STYLES.map((s) => s.id).filter((id) =>
                      id === option.id ? event.target.checked : styles.includes(id),
                    ),
                  )
                }
                type="checkbox"
              />
              {option.label}
            </label>
          ))}
        </fieldset>
        <label className="block text-xs">
          Name
          <input
            className={FIELD}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            placeholder="For example, Bathroom sea view"
            value={name}
          />
        </label>
        {sharpness && (
          <p
            className={`rounded-md p-2 text-xs ${sharpness === 'too_small' || sharpness === 'soft' ? 'bg-amber-100' : 'bg-white'}`}
          >
            {QUALITY_TEXT[sharpness]}
          </p>
        )}
        {!reusing && (
          <label className="flex gap-2 text-xs">
            <input
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              type="checkbox"
            />
            This picture is mine, or I have permission to use it.
          </label>
        )}
        {(error || problem) && (
          <p className="text-red-700 text-xs" role="alert">
            {error ?? problem}
          </p>
        )}
        <button
          className={PRIMARY}
          disabled={!ready || busy !== null}
          onClick={() => void make()}
          type="button"
        >
          {busy ?? 'Make my artworks'}
        </button>
        <p className="text-[#20211f]/65 text-xs">
          Saved in your private catalogue. Only you and our team can see it.
        </p>
      </aside>
    </div>
  )
}

/** The zoom and middle that show the part of the picture an earlier artwork showed. */
function viewOf(picture: { width: number; height: number }, spec: ArtworkSpec) {
  const full = cropFor(picture, spec.area, { zoom: 1, x: 0.5, y: 0.5 })
  return {
    zoom: Math.min(4, Math.max(1, full.w / spec.crop.w)),
    x: spec.crop.x + spec.crop.w / 2,
    y: spec.crop.y + spec.crop.h / 2,
  }
}

const CATCH_PIXELS = 8
const CORNERS: { id: Corner; x: 0 | 1; y: 0 | 1; cursor: string }[] = [
  { id: 'nw', x: 0, y: 1, cursor: 'nwse-resize' },
  { id: 'ne', x: 1, y: 1, cursor: 'nesw-resize' },
  { id: 'se', x: 1, y: 0, cursor: 'nwse-resize' },
  { id: 'sw', x: 0, y: 0, cursor: 'nesw-resize' },
]

/** The outline and corners of the artwork, over the drawing of the wall, and the lines it catches on. */
function AreaHandles({
  wall,
  area,
  size,
  active,
  guides,
  onChange,
}: {
  wall: RoomWall
  area: Area
  size: { width: number; height: number }
  active: boolean
  guides: Guides | null
  onChange: (area: Area, guides: Guides | null) => void
}) {
  const { scale, left, top } = wallDrawing(size, wall)
  const floor = top + wall.height * scale
  const held = useRef<{ x: number; y: number; area: Area; corner: Corner | null } | null>(null)
  const take = (corner: Corner | null) => (event: React.PointerEvent<SVGElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    held.current = { x: event.clientX, y: event.clientY, area, corner }
  }
  const drag = (event: React.PointerEvent) => {
    const from = held.current
    if (!from) return
    const [dx, dy] = [(event.clientX - from.x) / scale, (from.y - event.clientY) / scale]
    if (!from.corner) {
      const moved = dragTo(
        wall,
        { ...from.area, x: from.area.x + dx, y: from.area.y + dy },
        CATCH_PIXELS / scale,
      )
      return onChange(moved.area, moved.guides)
    }
    const { x, y } = CORNERS.find((one) => one.id === from.corner)!
    onChange(
      pullCorner(wall, from.area, from.corner, {
        x: from.area.x + x * from.area.w + dx,
        y: from.area.y + y * from.area.h + dy,
      }),
      null,
    )
  }
  const drop = () => {
    held.current = null
    onChange(area, null)
  }
  const handlers = { onPointerMove: drag, onPointerUp: drop, onPointerCancel: drop }
  const [x, y, w, h] = [
    left + area.x * scale,
    floor - (area.y + area.h) * scale,
    area.w * scale,
    area.h * scale,
  ]
  const [midX, midY] = [left + (wall.width * scale) / 2, top + (wall.height * scale) / 2]
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full touch-none"
      height={size.height}
      width={size.width}
    >
      <rect
        fill="transparent"
        height={h}
        stroke="#1f6feb"
        strokeDasharray={active ? undefined : '5 4'}
        strokeWidth={1.5}
        width={w}
        x={x}
        y={y}
        {...(active ? { ...handlers, onPointerDown: take(null) } : {})}
        style={{ cursor: 'move', pointerEvents: active ? 'all' : 'none' }}
      />
      {guides?.across && (
        <line stroke="#e5484d" strokeWidth={1.5} x1={midX} x2={midX} y1={top} y2={floor} />
      )}
      {guides?.up && (
        <line
          stroke="#e5484d"
          strokeWidth={1.5}
          x1={left}
          x2={left + wall.width * scale}
          y1={midY}
          y2={midY}
        />
      )}
      {active &&
        CORNERS.map((corner) => {
          const [cx, cy] = [x + corner.x * w, y + (1 - corner.y) * h]
          return (
            <g
              key={corner.id}
              style={{ cursor: corner.cursor, pointerEvents: 'all' }}
              {...handlers}
              onPointerDown={take(corner.id)}
            >
              <circle cx={cx} cy={cy} fill="transparent" r={18} />
              <circle cx={cx} cy={cy} fill="#fff" r={7} stroke="#1f6feb" strokeWidth={2} />
            </g>
          )
        })}
    </svg>
  )
}

function Catalogue({
  artworks,
  error,
  walls,
  sceneId,
  staff,
  onAgain,
  onChanged,
}: {
  artworks: Artwork[] | null
  error: string | null
  walls: RoomWall[]
  sceneId: string
  staff: boolean
  onAgain: (artwork: Artwork) => void
  onChanged: () => Promise<void>
}) {
  if (error && !artworks)
    return (
      <p className="m-auto text-sm" role="alert">
        {error}
      </p>
    )
  if (!artworks) return <p className="m-auto text-sm">Opening the catalogue…</p>
  if (artworks.length === 0)
    return (
      <p className="m-auto max-w-sm p-6 text-center text-sm">
        {staff
          ? 'This customer has not made any artworks.'
          : 'Nothing here yet. Choose New artwork, add a picture, and what you make is kept here.'}
      </p>
    )
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      {artworks.map((artwork) => (
        <ArtworkCard
          artwork={artwork}
          key={artwork.id}
          onAgain={onAgain}
          onChanged={onChanged}
          sceneId={sceneId}
          staff={staff}
          walls={walls}
        />
      ))}
    </div>
  )
}

/** The wall of this room an artwork was made to fit, or null when it was made for somewhere else. */
function wallFor(artwork: Artwork, walls: RoomWall[], sceneId: string): RoomWall | null {
  const { spec } = artwork
  if (!spec || spec.sceneId !== sceneId) return null
  const wall = walls.find((candidate) => candidate.index === spec.wall)
  const fits =
    wall &&
    spec.place.x + spec.area.w <= wall.width + 0.01 &&
    spec.place.y + spec.area.h <= wall.height + 0.01
  return fits ? wall : null
}

function ArtworkCard({
  artwork,
  walls,
  sceneId,
  staff,
  onAgain,
  onChanged,
}: {
  artwork: Artwork
  walls: RoomWall[]
  sceneId: string
  staff: boolean
  onAgain: (artwork: Artwork) => void
  onChanged: () => Promise<void>
}) {
  const [asking, setAsking] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const { spec, result } = artwork
  const wall = wallFor(artwork, walls, sceneId)

  const show = (style: ArtworkStyle) => {
    if (!wall || !spec) return
    putArtworkOnWall(
      wall,
      { ...spec.place, ...spec.area },
      artwork,
      style,
      remadeFor.get(artwork.id),
    )
    maker.close()
  }
  const remove = async (force: boolean) => {
    setBusy(true)
    setError(null)
    try {
      await ask(`/api/designs/${artwork.id}${force ? '?force=1' : ''}`, { method: 'DELETE' })
      takeArtworkOffWalls(artwork.id)
      await onChanged()
    } catch (failure) {
      const rooms = (failure as { body?: { rooms?: string[] } }).body?.rooms
      if (rooms) setAsking(rooms)
      else setError((failure as Error).message)
      setBusy(false)
      return
    }
  }

  return (
    <article className="rounded-xl bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{artwork.name}</h3>
        {spec && (
          <span className="text-[#20211f]/65 text-xs">
            {centimetres(spec.area.w)} × {centimetres(spec.area.h)} cm
          </span>
        )}
        {!staff && (
          <span className="ml-auto flex gap-2">
            {artwork.state === 'ready' && (
              <button className={PLAIN} onClick={() => onAgain(artwork)} type="button">
                Use this picture again
              </button>
            )}
            <button
              className={PLAIN}
              disabled={busy}
              onClick={() => (asking ? void remove(true) : setAsking([]))}
              type="button"
            >
              {asking ? 'Yes, delete it' : 'Delete'}
            </button>
            {asking && (
              <button
                className={PLAIN}
                disabled={busy}
                onClick={() => setAsking(null)}
                type="button"
              >
                Keep it
              </button>
            )}
          </span>
        )}
      </div>
      {asking && (
        <p className="mb-3 rounded-md bg-amber-100 p-2 text-sm" role="alert">
          {asking.length > 0
            ? `This is on a wall in ${asking.join(', ')}. Deleting it takes it off that wall for good.`
            : 'Deleting this cannot be undone.'}
        </p>
      )}
      {error && (
        <p className="mb-3 text-red-700 text-sm" role="alert">
          {error}
        </p>
      )}
      {artwork.state === 'making' && (
        <div role="status">
          <p className="mb-2 text-sm">
            Making your artworks. This takes a few minutes; you can close this and carry on.
          </p>
          <div className="h-1.5 overflow-hidden rounded-full bg-[#e9e5dc]">
            <div
              className="h-full bg-[#20211f] transition-all"
              style={{ width: `${Math.max(4, (artwork.progress ?? 0) * 100)}%` }}
            />
          </div>
        </div>
      )}
      {artwork.state === 'failed' && (
        <p className="text-red-700 text-sm">{artwork.error ?? 'This could not be made.'}</p>
      )}
      {artwork.state === 'ready' && result && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {ARTWORK_STYLES.flatMap(({ id, label }) => {
              const made = result.styles[id]
              if (!made) return []
              return [
                <figure className="flex flex-col gap-2" key={id}>
                  <img
                    alt={`${artwork.name} as a ${label.toLowerCase()}`}
                    className="aspect-[3/2] w-full rounded-lg bg-[#e9e5dc] object-contain"
                    loading="lazy"
                    src={previewUrl(artwork.id, id)}
                  />
                  <figcaption className="text-xs">
                    <span className="block font-medium text-sm">{label}</span>
                    {styleFacts(id, made)}
                  </figcaption>
                  {wall && (
                    <button className={PLAIN} onClick={() => show(id)} type="button">
                      Put on {wall.name}
                    </button>
                  )}
                  {staff && (
                    <a
                      className="text-xs underline"
                      href={`/api/designs/${artwork.id}/${made.file}?staff=1`}
                    >
                      Download for production
                    </a>
                  )}
                </figure>,
              ]
            })}
          </div>
          {!wall && (
            <p className="mt-3 text-[#20211f]/65 text-xs">
              Made for another wall. Choose Use this picture again to fit it to a wall in this room.
            </p>
          )}
          {(result.quality === 'soft' || result.quality === 'too_small') && (
            <p className="mt-3 rounded-md bg-amber-100 p-2 text-xs">
              {QUALITY_TEXT[result.quality]}
            </p>
          )}
          {result.styles.mosaic && (
            <p className="mt-2 text-[#20211f]/65 text-xs">Mosaic colours are a guide.</p>
          )}
        </>
      )}
    </article>
  )
}

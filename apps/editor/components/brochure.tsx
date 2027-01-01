'use client'

import { type AssetInput, toLibraryMaterialRef } from '@pascal-app/core'
import { activateCatalogItem, armMaterialPaint, useEditor } from '@pascal-app/editor'
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Heart,
  Maximize2,
  Minimize2,
  Minus,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FeatureDetails } from '@/components/feature-details'
import { FeaturePicture } from '@/components/feature-picture'
import {
  type ApplyAction,
  actionsFor,
  type BrochureEntry,
  type BrochureFilters,
  featureEntries,
  filterEntries,
  filterOptions,
  itemEntries,
  NO_FILTERS,
  pageCount,
  pageOf,
  paintEntries,
  priceText,
} from '@/lib/brochure-model'
import {
  brochure,
  toggleFavourite,
  useBrochureOpen,
  useBrochureTab,
  useFavourites,
} from '@/lib/brochure-state'
import type { RoomInfo } from '@/lib/property-rooms'
import { parseHex, recolour } from '@/lib/showroom-recolour'
import { STUDIO_ITEMS } from '@/lib/studio-items'
import { STUDIO_PAINTS } from '@/lib/studio-paints'
import { usePrices, usePublishedCatalogue } from '@/lib/use-published-catalogue'

// Branding is read here so another business can run the studio under its own name.
const BRAND = process.env.NEXT_PUBLIC_BRAND_NAME || 'Decoratus'
const SHOWROOM =
  process.env.NEXT_PUBLIC_SHOWROOM_BASE ||
  'https://raw.githubusercontent.com/PropertyOSX/pascal-editor/propertyos/customer-mode/showrooms/living-room'

const SERIF = { fontFamily: 'Georgia, "Times New Roman", serif' }
const PAINT_TARGET = { wall: 'wall', walls: 'wall', ceiling: 'ceiling', floor: 'slab' } as const

function apply(entry: BrochureEntry, action: ApplyAction['id']) {
  if (entry.kind === 'item') {
    activateCatalogItem(entry.asset as never)
  } else if (entry.kind === 'paint' && action !== 'place') {
    const target = PAINT_TARGET[action]
    const editor = useEditor.getState()
    editor.setActivePaintTarget(target)
    editor.setPaintScope(action === 'walls' ? 'room' : 'single')
    armMaterialPaint({ materialPreset: toLibraryMaterialRef(entry.id), sourceTarget: target })
  }
  brochure.close()
}

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Showroom picture unavailable'))
    image.src = url
  })
}

/** The showroom: one rendered room whose walls take the chosen paint colour without a new render. */
function Showroom({ colour }: { colour: string | null }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const layers = useRef<{ base: ImageData; mask: ImageData; out: ImageData } | null>(null)
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([loadImage(`${SHOWROOM}/base.jpg`), loadImage(`${SHOWROOM}/walls.png`)])
      .then(([base, mask]) => {
        if (cancelled || !canvas.current) return
        const { width, height } = base
        canvas.current.width = width
        canvas.current.height = height
        const read = (image: HTMLImageElement) => {
          const scratch = document.createElement('canvas')
          scratch.width = width
          scratch.height = height
          const context = scratch.getContext('2d', { willReadFrequently: true })!
          context.drawImage(image, 0, 0, width, height)
          return context.getImageData(0, 0, width, height)
        }
        const baseData = read(base)
        layers.current = {
          base: baseData,
          mask: read(mask),
          out: new ImageData(width, height),
        }
        setReady((count) => count + 1)
      })
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const data = layers.current
    const context = canvas.current?.getContext('2d')
    if (!data || !context) return
    const rgb = colour ? parseHex(colour) : null
    if (rgb) {
      recolour(data.base.data, data.mask.data, rgb, data.out.data)
      context.putImageData(data.out, 0, 0)
    } else {
      context.putImageData(data.base, 0, 0)
    }
  }, [colour, ready])

  if (failed)
    return (
      <div className="flex h-full items-center justify-center text-sm text-stone-500">
        The showroom picture is not available right now.
      </div>
    )
  return (
    <canvas className="h-full w-full object-cover" ref={canvas} style={{ objectFit: 'cover' }} />
  )
}

function Heart_({ id, className = '' }: { id: string; className?: string }) {
  const favourites = useFavourites()
  const on = favourites.has(id)
  return (
    <button
      aria-label={on ? 'Remove from favourites' : 'Save to favourites'}
      aria-pressed={on}
      className={`rounded-full p-1.5 ${on ? 'text-rose-600' : 'text-stone-400 hover:text-rose-500'} ${className}`}
      onClick={(event) => {
        event.stopPropagation()
        toggleFavourite(id)
      }}
      type="button"
    >
      <Heart className="h-4 w-4" fill={on ? 'currentColor' : 'none'} />
    </button>
  )
}

function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: string[]
  onChange: (value: string) => void
}) {
  if (!options.length) return null
  return (
    <select
      aria-label={label}
      className="rounded border border-stone-300 bg-transparent px-2 py-1 text-stone-700 text-xs"
      onChange={(event) => onChange(event.target.value)}
      value={value}
    >
      <option value="">{label}</option>
      {options.map((option) => (
        <option key={option} value={option}>
          {option}
        </option>
      ))}
    </select>
  )
}

const TAB_NAMES = {
  paint: 'Paint and finishes',
  items: 'Furniture and items',
  features: 'Features',
} as const

export function Brochure({ room }: { room: RoomInfo }) {
  const isOpen = useBrochureOpen()
  const tab = useBrochureTab()
  const favourites = useFavourites()
  const { assets, materials, features } = usePublishedCatalogue()
  const prices = usePrices()
  const [size, setSize] = useState<'normal' | 'full' | 'min'>('normal')
  const [filters, setFilters] = useState<BrochureFilters>(NO_FILTERS)
  const [page, setPage] = useState(0)
  const [chosen, setChosen] = useState<string | null>(null)
  const turn = useRef(0)

  const all = useMemo(() => {
    const items = [...STUDIO_ITEMS, ...assets] as AssetInput[]
    const seen = new Set<string>()
    const unique = items.filter((item) => !seen.has(item.id) && seen.add(item.id))
    const paints = [...STUDIO_PAINTS, ...materials].filter((material) =>
      (material.surfaces ?? []).some((surface) => ['wall', 'ceiling', 'floor'].includes(surface)),
    )
    return {
      paint: paintEntries(paints),
      items: itemEntries(unique),
      features: featureEntries(features),
    }
  }, [assets, materials, features])

  const pool = all[tab]
  const options = useMemo(() => filterOptions(pool), [pool])
  const shown = useMemo(() => filterEntries(pool, filters, favourites), [pool, filters, favourites])
  const pages = pageCount(shown.length)
  const current = Math.min(page, pages - 1)
  const visible = pageOf(shown, current)
  const entry = pool.find((candidate) => candidate.id === chosen) ?? null
  const showroomColour = tab === 'paint' && entry?.kind === 'paint' ? entry.colour : null

  useEffect(() => {
    if (!isOpen) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && brochure.close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen])

  if (!isOpen) return null
  const change = (next: Partial<BrochureFilters>) => {
    turn.current += 1
    setFilters((previous) => ({ ...previous, ...next }))
    setPage(0)
  }
  const goTo = (next: number) => {
    turn.current += 1
    setPage(next)
  }

  // Over the whole page: inside the room view it would open underneath the side panel.
  if (size === 'min')
    return createPortal(
      <button
        className="pointer-events-auto fixed bottom-14 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-stone-900/90 px-4 py-2 text-stone-100 text-xs shadow-xl backdrop-blur"
        onClick={() => setSize('normal')}
        type="button"
      >
        <BookOpen className="h-4 w-4" /> {BRAND} catalogue
      </button>,
      document.body,
    )

  const inset = size === 'full' ? 'inset-0' : 'inset-3 md:inset-8'
  return createPortal(
    <div
      className="pointer-events-auto fixed inset-0 z-[60] bg-black/55 backdrop-blur-[2px]"
      onClick={() => brochure.close()}
      role="presentation"
    >
      <style>{`@keyframes pageTurn{from{opacity:0;transform:translateX(14px) rotateY(-4deg)}to{opacity:1;transform:none}}`}</style>
      <div
        aria-label={`${BRAND} catalogue`}
        aria-modal="true"
        className={`absolute ${inset} flex flex-col overflow-hidden rounded-xl bg-[#f6f1e8] text-stone-800 shadow-2xl`}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <header className="flex items-center justify-between border-stone-300 border-b px-5 py-3">
          <div>
            <span className="text-lg tracking-[0.2em]" style={SERIF}>
              {BRAND.toUpperCase()}
            </span>
            <span className="ml-3 text-stone-500 text-xs">Catalogue</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              aria-label="Minimise"
              className="rounded p-1.5 hover:bg-stone-200"
              onClick={() => setSize('min')}
              type="button"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              aria-label={size === 'full' ? 'Shrink' : 'Expand'}
              className="rounded p-1.5 hover:bg-stone-200"
              onClick={() => setSize(size === 'full' ? 'normal' : 'full')}
              type="button"
            >
              {size === 'full' ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </button>
            <button
              aria-label="Close catalogue"
              className="rounded p-1.5 hover:bg-stone-200"
              onClick={() => brochure.close()}
              type="button"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-2">
          <section className="flex min-h-0 flex-col border-stone-300 p-5 md:border-r">
            <nav className="mb-3 flex gap-5 text-sm" style={SERIF}>
              {/* Features are shown once Cocoon has published one. */}
              {(
                ['paint', 'items', ...(features.length ? (['features'] as const) : [])] as const
              ).map((id) => (
                <button
                  className={`pb-1 ${tab === id ? 'border-stone-800 border-b-2' : 'text-stone-500'}`}
                  key={id}
                  onClick={() => {
                    brochure.setTab(id)
                    setFilters(NO_FILTERS)
                    setPage(0)
                    setChosen(null)
                  }}
                  type="button"
                >
                  {TAB_NAMES[id]}
                </button>
              ))}
            </nav>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <input
                aria-label="Search"
                className="min-w-0 flex-1 rounded border border-stone-300 bg-transparent px-2 py-1 text-xs"
                onChange={(event) => change({ search: event.target.value })}
                placeholder="Search"
                value={filters.search}
              />
              <Select
                label="Category"
                onChange={(category) => change({ category })}
                options={options.categories}
                value={filters.category}
              />
              <Select
                label="Colour"
                onChange={(family) => change({ family })}
                options={options.families}
                value={filters.family}
              />
              <Select
                label="Finish"
                onChange={(finish) => change({ finish })}
                options={options.finishes}
                value={filters.finish}
              />
              <select
                aria-label="Sort"
                className="rounded border border-stone-300 bg-transparent px-2 py-1 text-xs"
                onChange={(event) =>
                  change({ sort: event.target.value as BrochureFilters['sort'] })
                }
                value={filters.sort}
              >
                <option value="name">A to Z</option>
                <option value="name-desc">Z to A</option>
              </select>
              <button
                aria-pressed={filters.favouritesOnly}
                className={`flex items-center gap-1 rounded border px-2 py-1 text-xs ${filters.favouritesOnly ? 'border-rose-400 text-rose-600' : 'border-stone-300 text-stone-600'}`}
                onClick={() => change({ favouritesOnly: !filters.favouritesOnly })}
                type="button"
              >
                <Heart
                  className="h-3 w-3"
                  fill={filters.favouritesOnly ? 'currentColor' : 'none'}
                />{' '}
                Favourites
              </button>
            </div>
            <div
              className="grid min-h-0 flex-1 auto-rows-min grid-cols-3 gap-3 overflow-y-auto pr-1"
              key={`${tab}-${turn.current}`}
              style={{ animation: 'pageTurn .35s ease-out' }}
            >
              {visible.map((candidate) => (
                <div
                  className={`relative cursor-pointer rounded-lg p-2 text-left ${chosen === candidate.id ? 'bg-white shadow ring-1 ring-stone-800' : 'hover:bg-white/70'}`}
                  key={candidate.id}
                  onClick={() => setChosen(candidate.id)}
                  onKeyDown={(event) => event.key === 'Enter' && setChosen(candidate.id)}
                  role="button"
                  tabIndex={0}
                >
                  <Heart_ className="absolute top-3 right-3 z-10 bg-white/80" id={candidate.id} />
                  {candidate.kind === 'paint' ? (
                    <div
                      className="aspect-[4/3] rounded border border-stone-200"
                      style={{ backgroundColor: candidate.colour ?? '#ddd' }}
                    />
                  ) : candidate.kind === 'feature' ? (
                    <FeaturePicture
                      className="aspect-[4/3] w-full rounded bg-white"
                      feature={candidate.feature}
                    />
                  ) : (
                    <img
                      alt={candidate.name}
                      className="aspect-[4/3] w-full rounded bg-white object-contain"
                      loading="lazy"
                      src={candidate.thumbnail}
                    />
                  )}
                  <div className="mt-1 truncate text-xs" style={SERIF}>
                    {candidate.name}
                  </div>
                  <div className="truncate text-[10px] text-stone-500">
                    {candidate.kind === 'paint'
                      ? [candidate.finish, candidate.family].filter(Boolean).join(' · ')
                      : candidate.category}
                  </div>
                </div>
              ))}
              {!visible.length && (
                <p className="col-span-3 py-6 text-center text-stone-500 text-xs">
                  Nothing matches. Clear a filter to see more.
                </p>
              )}
            </div>
            <div className="mt-3 flex items-center justify-between text-stone-500 text-xs">
              <span>{shown.length} shown</span>
              <span className="flex items-center gap-2">
                <button
                  aria-label="Previous page"
                  className="rounded p-1 hover:bg-stone-200 disabled:opacity-30"
                  disabled={current === 0}
                  onClick={() => goTo(current - 1)}
                  type="button"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                {current + 1} / {pages}
                <button
                  aria-label="Next page"
                  className="rounded p-1 hover:bg-stone-200 disabled:opacity-30"
                  disabled={current >= pages - 1}
                  onClick={() => goTo(current + 1)}
                  type="button"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </span>
            </div>
          </section>

          <section className="flex min-h-0 flex-col bg-[#efe8da] p-5">
            <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg bg-stone-200">
              {tab === 'paint' ? (
                <Showroom colour={showroomColour} />
              ) : entry?.kind === 'feature' ? (
                <FeaturePicture className="h-full w-full bg-white" feature={entry.feature} />
              ) : entry?.kind === 'item' ? (
                <img
                  alt={entry.name}
                  className="h-full w-full bg-white object-contain"
                  src={entry.thumbnail}
                />
              ) : (
                <div className="flex h-full items-center justify-center p-6 text-center text-sm text-stone-500">
                  Choose a {tab === 'features' ? 'feature' : 'piece'} to see it here.
                </div>
              )}
              {tab === 'paint' && (
                <span className="absolute bottom-2 left-3 text-[10px] text-white/80 drop-shadow">
                  Showroom preview. Your own room is not changed until you apply a colour.
                </span>
              )}
            </div>
            <div className="mt-3 min-h-[8.5rem]">
              {entry ? (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-xl" style={SERIF}>
                        {entry.name}
                      </h2>
                      <p className="text-stone-500 text-xs">
                        {entry.kind === 'paint'
                          ? [entry.finish, entry.colour].filter(Boolean).join(' · ')
                          : entry.kind === 'feature'
                            ? [entry.category, ...entry.tags].join(' · ')
                            : `${entry.category} · ${entry.dimensions.map((side) => `${Math.round(side * 100)}`).join(' × ')} cm`}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-sm">{priceText(entry, prices)}</span>
                      <Heart_ id={entry.id} />
                    </div>
                  </div>
                  {entry.kind === 'paint' && entry.description && (
                    <p className="mt-1 text-stone-600 text-xs">{entry.description}</p>
                  )}
                  {entry.kind === 'feature' && (
                    <FeatureDetails
                      feature={entry.feature}
                      key={entry.id}
                      materials={materials}
                      onPlaced={brochure.close}
                      room={room}
                    />
                  )}
                  <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
                    {actionsFor(entry).map((action) => (
                      <button
                        className="rounded-full bg-stone-900 px-4 py-1.5 text-stone-50 text-xs hover:bg-stone-700"
                        key={action.id}
                        onClick={() => apply(entry, action.id)}
                        type="button"
                      >
                        {action.label}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-stone-500 text-xs">
                  {tab === 'paint'
                    ? 'Pick a colour to see it on the showroom walls.'
                    : tab === 'features'
                      ? 'Pick a feature to see which of your walls it fits.'
                      : 'Pick a piece for its details.'}
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  )
}

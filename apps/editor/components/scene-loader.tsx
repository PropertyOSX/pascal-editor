'use client'

// Node registry bootstrap is loaded once at the root via
// `<ClientBootstrap>` in `app/layout.tsx` — no per-page side-effect
// import here.
import {
  type MessageDescriptor,
  registerLibraryMaterials,
  setNodeWriteLock,
  usePascalI18n,
} from '@pascal-app/core'
import {
  applySceneGraphToEditor,
  Editor,
  ItemsPanel,
  type SceneGraph,
  type SidebarTab,
  type SnapshotCameraData,
} from '@pascal-app/editor'
import { PascalWebXRButton } from '@webxr/plugin/pascal-editor'
import { Hammer, Layers, Package, Palette, Settings } from 'lucide-react'
import Image from 'next/image'
import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { countGraphNodes, isEmptyGraphOverwrite } from '@/lib/empty-graph-guard'
import { useLocalArtifactStore } from '@/lib/local-artifact-store'
import type { RoomInfo } from '@/lib/property-rooms'
import { CUSTOMER_ROOM_LOCK } from '@/lib/room-lock'
import {
  isPendingSceneGraphEcho,
  type PersistedSceneGraph,
  sceneGraphSignature,
} from '@/lib/scene-signature'
import { downloadSnapshot } from '@/lib/snapshot-download'
import { STUDIO_ITEMS } from '@/lib/studio-items'
import { STUDIO_PAINTS } from '@/lib/studio-paints'
import { usePublishedCatalogue, useRoomCatalogue } from '@/lib/use-published-catalogue'
import { useThumbnailAutosave } from '@/lib/use-thumbnail-autosave'
import { ArtworkMaker, OpenMaker } from './artwork-maker'
import { ArtworkMoveCard, ArtworkMover } from './artwork-mover'
import { Basket, ItemPriceLabels } from './basket'
import { Brochure } from './brochure'
import { BuildTab } from './build-tab'
import { ClearWalls } from './clear-walls'
import { CurtainFreeze } from './curtain'
import { CustomerCamera, CustomerMode, WallTabs } from './customer-camera'
import { EditorNavbar } from './editor-navbar'
import { FloorKeeper } from './floor-keeper'
import { FurnitureMover } from './furniture-mover'
import { KitchenCommands } from './kitchen-browser'
import { NavPanel } from './nav-panel'
import { OpenCatalogue } from './open-catalogue'
import { PaintPanel } from './paint-panel'
import { PhotoBridge } from './photo-bridge'
import { RenderGalleryButton } from './render-gallery'
import { BAR_BUTTON } from './render-viewer'
import { RoomDesigner } from './room-designer'
import { RoomDimensionsButton, useLiveRoom } from './room-dimensions'
import { VersionHistoryButton } from './version-history'
import { EditorViewerToolbarLeft, EditorViewerToolbarRight } from './viewer-toolbar'
import { Walkthrough } from './walkthrough'
import { useWebXRFeature, useWebXRInstalled, WebXRFeatureRuntime } from './webxr-feature-gate'

export interface SceneMeta {
  id: string
  name: string
  projectId: string | null
  thumbnailUrl: string | null
  version: number
  createdAt: string
  updatedAt: string
  ownerId: string | null
  sizeBytes: number
  nodeCount: number
}

// Only the studio's own licensed pieces, not Pascal's built-in catalogue (no uploaded
// items), so the item source chips and tag filters add nothing — drop them and
// keep the panel to plain categories.
const PANEL_ITEMS = STUDIO_ITEMS

registerLibraryMaterials(STUDIO_PAINTS)

function EditorItemsPanel() {
  const { assets: published } = usePublishedCatalogue()
  const items = useMemo(() => [...PANEL_ITEMS, ...published], [published])
  return (
    <div className="flex h-full flex-col">
      <OpenCatalogue tab="items" />
      <div className="min-h-0 flex-1">
        <ItemsPanel items={items} showSourceFilter={false} showTagFilters={false} />
      </div>
    </div>
  )
}

const SIDEBAR_TABS: (Omit<SidebarTab, 'label'> & {
  label: MessageDescriptor
  component: React.ComponentType
})[] = [
  {
    id: 'site',
    label: /* i18n */ { id: 'app.sceneLoader.scene', message: 'Scene' },
    component: () => null, // Built-in SitePanel handles this
    mobileDefaultSnap: 0.5,
    mobileIcon: <Layers className="h-5 w-5" />,
    icon: (
      <Image
        alt=""
        className="h-8 w-8 object-contain"
        height={32}
        src="/icons/scene.webp"
        width={32}
      />
    ),
  },
  {
    id: 'build',
    label: /* i18n */ { id: 'app.sceneLoader.build', message: 'Build' },
    component: BuildTab,
    mobileDefaultSnap: 0.5,
    mobileIcon: <Hammer className="h-5 w-5" />,
    icon: (
      <Image
        alt=""
        className="h-8 w-8 object-contain"
        height={32}
        src="/icons/build.webp"
        width={32}
      />
    ),
  },
  {
    id: 'paint',
    label: /* i18n */ { id: 'app.sceneLoader.paint', message: 'Paint' },
    component: PaintPanel,
    mobileDefaultSnap: 0.5,
    mobileIcon: <Palette className="h-5 w-5" />,
    icon: (
      <Image
        alt=""
        className="h-8 w-8 object-contain"
        height={32}
        src="/icons/paint.webp"
        width={32}
      />
    ),
  },
  {
    id: 'items',
    label: /* i18n */ { id: 'app.sceneLoader.items', message: 'Items' },
    component: EditorItemsPanel,
    mobileDefaultSnap: 0.5,
    mobileIcon: <Package className="h-5 w-5" />,
    icon: (
      <Image
        alt=""
        className="h-8 w-8 object-contain"
        height={32}
        src="/icons/couch.webp"
        width={32}
      />
    ),
  },
  {
    id: 'settings',
    label: /* i18n */ { id: 'app.sceneLoader.settings', message: 'Settings' },
    component: () => null,
    mobileDefaultSnap: 0.5,
    mobileIcon: <Settings className="h-5 w-5" />,
    icon: (
      <Image
        alt=""
        className="h-8 w-8 object-contain"
        height={32}
        src="/icons/settings.webp"
        width={32}
      />
    ),
  },
]

interface SceneLoaderProps {
  staffToken?: string
  reloadStaffRoom?: () => void
  room?: RoomInfo
  /** Whether the customer may open the room's saved versions (`PROPERTYOS_VERSION_HISTORY`). */
  history?: boolean
  initialScene: SceneGraph
  meta: SceneMeta
}

interface LiveSceneEvent {
  eventId: number
  sceneId: string
  version: number
  kind: string
  createdAt: string
  graph: PersistedSceneGraph
}

/**
 * `?disable=postFx` is read at post-processing module load, so it only takes
 * effect on a full page load. Reading it here as well lets the flag survive a
 * client-side navigation, since `disablePostFx` is a live prop.
 */
function isLightPreviewQuery(searchParams: URLSearchParams): boolean {
  const disable = searchParams.get('disable') ?? ''
  return disable.split(',').some((p) => p.trim() === 'postFx')
}

export function SceneLoader(props: SceneLoaderProps) {
  const webXRInstalled = useWebXRInstalled()
  // The editor follows its host's `.dark` class, and this app keeps the editor
  // dark: the page root carries it from the first paint, and <body> for the
  // menus and dialogs the editor portals there.
  useEffect(() => {
    document.body.classList.add('dark')
    return () => document.body.classList.remove('dark')
  }, [])
  return (
    <WebXRFeatureRuntime enabled={!props.room && webXRInstalled}>
      <SceneEditor {...props} />
    </WebXRFeatureRuntime>
  )
}

function CustomerPaintTab() {
  return (
    <div className="flex h-full flex-col">
      <OpenMaker />
      <div className="min-h-0 flex-1">
        <PaintPanel foldsAway />
      </div>
    </div>
  )
}

function CustomerBuildTab() {
  return <BuildTab hideRoomDrawing />
}

function SceneEditor({
  initialScene,
  room: servedRoom,
  staffToken,
  reloadStaffRoom,
  meta: initialMeta,
  history,
}: SceneLoaderProps) {
  const i18n = usePascalI18n()
  const room = useLiveRoom(servedRoom)
  const isCustomerRoom = Boolean(servedRoom)
  useRoomCatalogue(isCustomerRoom, staffToken)
  // The walls stay as the customer's form set them; only "Room shape and size" lifts this.
  useEffect(() => {
    if (!isCustomerRoom) return
    setNodeWriteLock(CUSTOMER_ROOM_LOCK)
    return () => setNodeWriteLock(null)
  }, [isCustomerRoom])
  const catalogVersion = i18n.getVersion()
  // biome-ignore lint/correctness/useExhaustiveDependencies: labels re-translate on a locale switch or a late registerMessages
  const sidebarTabs = useMemo(
    () =>
      SIDEBAR_TABS.filter(
        (tab) => !isCustomerRoom || ['build', 'paint', 'items'].includes(tab.id),
      ).map((tab) => ({
        ...tab,
        component:
          (isCustomerRoom && { build: CustomerBuildTab, paint: CustomerPaintTab }[tab.id]) ||
          tab.component,
        label: i18n._(tab.label),
      })),
    [i18n, catalogVersion, isCustomerRoom],
  )
  // A rename must reach the autosave body, which sends `meta.name`.
  const [renamedTo, setRenamedTo] = useState<string | null>(null)
  const meta = useMemo(
    () => (renamedTo === null ? initialMeta : { ...initialMeta, name: renamedTo }),
    [initialMeta, renamedTo],
  )
  const vr = useWebXRFeature()
  useLocalArtifactStore()
  useThumbnailAutosave({ sceneId: meta.id, enabled: !staffToken })
  const router = useRouter()
  const searchParams = useSearchParams()
  const versionRef = useRef(meta.version)
  // Node count of the graph the server is known to hold. Guards against the
  // autosave wipe class: a save fired from a not-yet-hydrated (empty) editor
  // store must never overwrite a populated server copy.
  const serverNodeCountRef = useRef(meta.nodeCount)
  const lastRemoteGraphJsonRef = useRef<string | null>(null)
  const pendingGraphSignaturesRef = useRef(new Set<string>())
  const suppressRemoteSaveUntilRef = useRef(0)
  const [conflict, setConflict] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const lightPreview = isLightPreviewQuery(searchParams)

  const handleLoad = useCallback(async () => initialScene, [initialScene])

  const handleRename = useCallback(
    async (name: string) => {
      try {
        const response = await fetch(`/api/scenes/${meta.id}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'If-Match': String(versionRef.current),
          },
          body: JSON.stringify({ name }),
        })
        if (response.status === 409) {
          setConflict(true)
          return
        }
        if (!response.ok) {
          setSaveError(`Rename failed (${response.status})`)
          return
        }
        const next = (await response.json()) as SceneMeta
        versionRef.current = next.version
        setRenamedTo(next.name)
        setSaveError(null)
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : 'Rename failed')
      }
    },
    [meta.id],
  )

  const handleSave = useCallback(
    async (
      scene: import('@pascal-app/core/document').SerializedScene,
      options?: { keepalive?: boolean },
    ) => {
      const graphJson = scene.json
      const isRecentRemoteApply = Date.now() < suppressRemoteSaveUntilRef.current
      if (lastRemoteGraphJsonRef.current === graphJson) {
        lastRemoteGraphJsonRef.current = null
        suppressRemoteSaveUntilRef.current = 0
        return
      }
      if (isRecentRemoteApply) return

      // Wipe guard: never PUT an empty graph over a populated server copy.
      // An empty serialization here means the editor store was not hydrated
      // (load in flight or failed), not that the user deleted everything.
      const outgoingNodeCount = scene.nodeCount
      if (isEmptyGraphOverwrite(outgoingNodeCount, serverNodeCountRef.current)) {
        console.error(
          `[scene-loader] Blocked autosave: refusing to overwrite scene ${meta.id} ` +
            `(${serverNodeCountRef.current} nodes on the server) with an empty graph.`,
        )
        setSaveError('Autosave blocked: the editor tried to save an empty scene')
        return
      }

      pendingGraphSignaturesRef.current.add(graphJson)
      try {
        const response = await fetch(staffToken ? '/api/staff-room' : `/api/scenes/${meta.id}`, {
          method: 'PUT',
          ...(staffToken ? { credentials: 'omit' as const, redirect: 'error' as const } : {}),
          headers: {
            'Content-Type': 'application/json',
            'If-Match': String(versionRef.current),
            ...(staffToken ? { Authorization: `Room ${staffToken}` } : {}),
          },
          body: new Blob(['{"name":', JSON.stringify(meta.name), ',"graph":', graphJson, '}'], {
            type: 'application/json',
          }),
          // `keepalive` lets the request outlive a page unload (the autosave
          // flush on refresh/close). Browsers cap keepalive bodies at 64KB, so
          // only the unload flush opts in — normal debounced saves omit it and
          // can carry arbitrarily large scenes.
          keepalive: options?.keepalive,
        })

        if (response.status === 409) {
          const body = (await response.json().catch(() => null)) as { error?: string } | null
          if (body?.error === 'empty_graph_rejected') {
            // Server-side wipe guard (defense in depth behind the client-side
            // check above) — not a concurrent-session conflict.
            console.error(
              `[scene-loader] Server rejected an empty-graph save for scene ${meta.id}.`,
            )
            setSaveError('Autosave blocked: the editor tried to save an empty scene')
            return
          }
          setConflict(true)
          return
        }

        if (!response.ok) {
          setSaveError(
            staffToken && (response.status === 401 || response.status === 403)
              ? 'Room access ended. Changes were not saved. Reopen from Cocoon.'
              : response.status === 401
                ? 'Your sign-in has expired, so this was not saved. Sign in again in a new tab, then make another change here to try saving again.'
                : `Save failed (${response.status})`,
          )
          return
        }

        const next = (await response.json()) as SceneMeta
        if (next.version >= versionRef.current) {
          versionRef.current = next.version
          serverNodeCountRef.current = next.nodeCount
        }
        setSaveError(null)
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : 'Save failed')
      } finally {
        pendingGraphSignaturesRef.current.delete(graphJson)
      }
    },
    [meta.id, meta.name, staffToken],
  )

  useEffect(() => {
    if (staffToken) return
    const source = new EventSource(`/api/scenes/${meta.id}/events`)

    source.addEventListener('scene', (event) => {
      let payload: LiveSceneEvent
      try {
        payload = JSON.parse((event as MessageEvent<string>).data) as LiveSceneEvent
      } catch {
        return
      }
      if (payload.sceneId !== meta.id) return
      if (payload.version <= versionRef.current) return

      versionRef.current = payload.version
      serverNodeCountRef.current = countGraphNodes(payload.graph)
      const signature = sceneGraphSignature(payload.graph)
      // SSE can deliver our save before its HTTP response. Reapplying that
      // graph would reset tools and selection while the user keeps editing.
      if (isPendingSceneGraphEcho(payload.graph, pendingGraphSignaturesRef.current)) return
      lastRemoteGraphJsonRef.current = signature
      suppressRemoteSaveUntilRef.current = Date.now() + 2500
      applySceneGraphToEditor(payload.graph)
      setConflict(false)
      setSaveError(null)
    })

    source.addEventListener('error', () => {
      if (source.readyState === EventSource.CLOSED) {
        setSaveError('Live scene connection closed')
      }
    })

    return () => source.close()
  }, [meta.id, staffToken])

  const handleThumb = useCallback(
    async (blob: Blob, cameraData: SnapshotCameraData) => {
      if (cameraData.captureMode) {
        await downloadSnapshot(meta.projectId ?? 'default', meta.name, blob, cameraData)
        return
      }
      if (cameraData.requestId) return
      await fetch(`/api/scenes/${meta.id}/thumbnail`, {
        method: 'POST',
        headers: { 'Content-Type': 'image/webp' },
        body: blob,
      }).catch(() => {})
    },
    [meta.id, meta.name, meta.projectId],
  )

  return (
    <div className="dark relative h-screen w-screen">
      {conflict && (
        <div className="dark pointer-events-auto absolute top-14 left-1/2 z-50 w-full max-w-md -translate-x-1/2 rounded-lg border border-border bg-background p-4 text-foreground shadow-xl">
          <h2 className="font-semibold text-sm">
            {i18n._({
              id: 'app.sceneLoader.anotherSessionSavedFirstRefresh',
              message: 'Another session saved first — refresh?',
            })}
          </h2>
          <p className="mt-1 text-muted-foreground text-xs">
            {i18n._({
              id: 'app.sceneLoader.yourChangesHavenTBeenSaved',
              message: "Your changes haven't been saved. Reload to pick up the latest version.",
            })}
          </p>
          <div className="mt-3 flex items-center gap-2">
            <button
              className="rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground text-xs hover:bg-primary/90"
              onClick={() => (reloadStaffRoom ? reloadStaffRoom() : router.refresh())}
              type="button"
            >
              {i18n._({ id: 'app.sceneLoader.reload', message: 'Reload' })}
            </button>
            <button
              className="rounded-lg border border-border px-3 py-1.5 font-medium text-xs hover:bg-accent"
              onClick={() => setConflict(false)}
              type="button"
            >
              {i18n._({ id: 'app.sceneLoader.dismiss', message: 'Dismiss' })}
            </button>
          </div>
        </div>
      )}
      {saveError && !conflict && (
        <div className="dark pointer-events-auto absolute top-14 left-1/2 z-50 w-full max-w-md -translate-x-1/2 rounded-lg border border-destructive/50 bg-background px-4 py-2 text-center shadow-xl">
          <p className="font-medium text-destructive text-xs">{saveError}</p>
        </div>
      )}
      <KitchenCommands />
      {room && <CustomerMode />}
      {room && <FloorKeeper room={room} />}
      <Editor
        cameraControlsSlot={
          room ? (
            <>
              <CustomerCamera room={room} />
              <ItemPriceLabels room={room} />
              <PhotoBridge />
              <ClearWalls room={room} />
              <ArtworkMover room={room} />
              <FurnitureMover room={room} />
            </>
          ) : undefined
        }
        disablePostFx={lightPreview}
        floatingPanels={Boolean(room)}
        levelSelector={!room}
        plainCanvas={Boolean(room)}
        toolDock={!room}
        immersive={vr?.session ? vr.immersive : undefined}
        layoutVersion="v2"
        navbarSlot={
          room ? (
            <div className="flex items-center gap-3 p-2">
              {staffToken ? (
                <span>Cocoon staff · Customer room</span>
              ) : (
                <a href={`/customer?property=${meta.projectId}`}>← All rooms</a>
              )}
              <strong className="min-w-0 truncate">{meta.name}</strong>
              <RoomDesigner room={room} />
              <Basket room={room} />
            </div>
          ) : (
            <EditorNavbar name={meta.name} onRename={handleRename} sceneId={meta.id} />
          )
        }
        onLoad={handleLoad}
        onSaveSerialized={handleSave}
        onThumbnailCapture={staffToken ? undefined : handleThumb}
        projectId={meta.projectId ?? 'default'}
        projectName={meta.name}
        sidebarTabs={sidebarTabs}
        viewerBanner={
          room ? (
            <>
              <CurtainFreeze>
                <NavPanel room={room} />
              </CurtainFreeze>
              <Brochure room={room} />
              <ArtworkMoveCard />
              <ArtworkMaker room={room} sceneId={meta.id} staff={Boolean(staffToken)} />
            </>
          ) : undefined
        }
        viewerToolbarLeft={
          room ? (
            <CurtainFreeze>
              <div className="flex flex-wrap items-center gap-3" data-customer-toolbar>
                <WallTabs room={room} />
                <RoomDimensionsButton room={room} />
                {history && <VersionHistoryButton sceneId={meta.id} />}
              </div>
            </CurtainFreeze>
          ) : (
            <EditorViewerToolbarLeft />
          )
        }
        viewerToolbarRight={
          staffToken ? (
            <RenderGalleryButton className={BAR_BUTTON} sceneId={meta.id} staff />
          ) : room ? (
            // The Curtain and Photo Curtain buttons (./curtain) are off: the walkthrough replaces them.
            <Walkthrough name={meta.name} sceneId={meta.id} />
          ) : (
            <EditorViewerToolbarRight
              vrButton={
                vr ? (
                  <PascalWebXRButton
                    className="flex h-8 w-8 items-center justify-center text-muted-foreground hover:bg-accent disabled:opacity-50"
                    feature={vr}
                  />
                ) : null
              }
              vrLabel="Enter VR"
            />
          )
        }
      />
    </div>
  )
}

'use client'

import { usePascalI18n } from '@pascal-app/core'
import { isTypingTarget, useViewer } from '@pascal-app/viewer'
import { useIsMobile } from '@pascal-app/viewer/ui'
import { X } from 'lucide-react'
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react'
import { cancelActiveTool } from '../../hooks/use-keyboard'
import { createDockAutoCollapse, type DockAutoCollapse } from '../../lib/dock-auto-collapse'
import { usePaintIsolation } from '../../lib/paint-isolation'
import { fieldKind, sidePanelEscape } from '../../lib/side-panel-escape'
import {
  openSidebarPanel,
  SIDEBAR_MIN_WIDTH,
  SidebarPanelSlot,
  setColumnPanelId,
  setSidebarTabIds,
  showSidebarPanel,
  useShownSidebarPanel,
  useSidebarPanelOwnsHeader,
} from '../../lib/sidebar-panel'
import { cn } from '../../lib/utils'
import useEditor from '../../store/use-editor'

import { useSidebarStore } from '../ui/primitives/sidebar'
import { type SidebarTab, SideMenu } from '../ui/sidebar/tab-bar'
import { EditorLayoutMobile } from './editor-layout-mobile'
import { useSceneSpan } from './views/scene-region'
import { ViewBarRow } from './views/view-bar'

const CHAT_MIN_WIDTH = 320
const CHAT_MAX_WIDTH = 600
// The tool column is narrower at most than the chat can be: the stage stays the widest surface.
const TOOL_MAX_WIDTH = 520
// Beside the side menu, neither column may take the stage from a narrow desktop window.
const COLUMN_MAX_VIEWPORT_SHARE = 0.4
// A floating dock folds away this long after the pointer leaves it.
const DOCK_COLLAPSE_DELAY_MS = 3000

function columnMaxWidth(max: number): number {
  return Math.min(max, window.innerWidth * COLUMN_MAX_VIEWPORT_SHARE)
}

/** Follow the pointer from a resize handle until it is let go. */
function startResize(onMove: (clientX: number) => void, onEnd?: () => void) {
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
  const move = (event: PointerEvent) => onMove(event.clientX)
  const up = () => {
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    onEnd?.()
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

// ── Side menu: every tool by name ────────────────────────────────────────────

function MenuColumn({
  tabs,
  footer,
  toolClosed,
  columnTabId,
}: {
  tabs: SidebarTab[]
  footer?: ReactNode
  toolClosed: boolean
  /** The column's own tab (the chat): lit whenever no tool panel takes its place. */
  columnTabId?: string
}) {
  const setIsCollapsed = useSidebarStore((s) => s.setIsCollapsed)
  const activePanel = useShownSidebarPanel(tabs)
  const setActivePanel = useEditor((s) => s.setActiveSidebarPanel)
  const setIsMenuHidden = useSidebarStore((s) => s.setIsMenuHidden)
  const isMenuHidden = useSidebarStore((s) => s.isMenuHidden)

  // Menu click: open a closed panel (at a usable width), close it when
  // re-clicking the open entry, otherwise switch panels.
  const handleTabClick = useCallback(
    (id: string) => {
      const tab = tabs.find((t) => t.id === id)
      if (id !== activePanel) tabs.find((t) => t.id === activePanel)?.onDeselect?.()
      tab?.onSelect?.()
      // noPanel entries drive the stage, not the panel — leave its state alone.
      if (tab?.noPanel) {
        setActivePanel(id)
        return
      }
      if (id === columnTabId) {
        // The column shows its tab once no tool panel is open in its place.
        setActivePanel(id)
        return
      }
      if (toolClosed) {
        showSidebarPanel(id)
        return
      }
      if (id === activePanel) {
        setIsCollapsed(true)
        return
      }
      setActivePanel(id)
    },
    [tabs, toolClosed, activePanel, columnTabId, setIsCollapsed, setActivePanel],
  )

  const activeTab = tabs.find((t) => t.id === activePanel)
  const columnShown = toolClosed && columnTabId !== undefined && activeTab?.noPanel !== true
  return (
    <SideMenu
      activeTab={columnShown ? columnTabId : activePanel}
      collapsed={toolClosed && !columnShown}
      footer={footer}
      menuHidden={isMenuHidden}
      onToggle={() => setIsMenuHidden(!isMenuHidden)}
      onTabClick={handleTabClick}
      tabs={tabs}
    />
  )
}

// ── Menu behavior: runs while the menu is hidden too ─────────────────────────

/**
 * What the side menu's tabs do beyond its buttons, kept mounted while the menu
 * is hidden: shortcuts that open a panel, the Paint panel following paint
 * mode, a stage entry handing back to the last panel, and a build tool put
 * down once no tool panel is open (closed, or the chat back in its place).
 */
function useSideMenuBehavior({
  tabs,
  enabled,
  toolOpen,
  foldsAway,
}: {
  tabs: SidebarTab[]
  enabled: boolean
  toolOpen: boolean
  /** The menu folds itself away, so a closed panel does not mean the person is done with its tool. */
  foldsAway: boolean
}) {
  const activePanel = useShownSidebarPanel(tabs)
  const setActivePanel = useEditor((s) => s.setActiveSidebarPanel)

  // Publish the menu's tabs so keyboard shortcuts (B, P) can open a panel.
  useEffect(() => {
    if (!enabled) return
    setSidebarTabIds(tabs.map((tab) => tab.id))
    return () => setSidebarTabIds([])
  }, [enabled, tabs])

  // A stage entry whose surface has left the stage (its view closed from the
  // view bar) hands the menu back to the panel that was open before it.
  const lastPanelTab = useRef<string | null>(null)
  const activeTab = tabs.find((t) => t.id === activePanel)
  if (activeTab && !activeTab.noPanel) lastPanelTab.current = activeTab.id
  useEffect(() => {
    if (!enabled || activeTab?.stageActive !== false) return
    const fallback = tabs.find((t) => t.id === lastPanelTab.current) ?? tabs.find((t) => !t.noPanel)
    if (fallback) setActivePanel(fallback.id)
  }, [enabled, activeTab, tabs, setActivePanel])

  // Leaving the items tab with the item tool in hand drops back to select mode
  useEffect(() => {
    if (!enabled || activePanel === 'items') return
    const { mode, tool, setMode } = useEditor.getState()
    if (mode === 'build' && tool === 'item') {
      setMode('select')
    }
  }, [enabled, activePanel])

  // Paint mode entered without the panel (command palette, a material's "paint
  // with") brings the host's Paint panel along, so the menu reflects the mode.
  useEffect(() => {
    if (!enabled) return
    return useEditor.subscribe((state, prev) => {
      if (state.mode !== prev.mode && state.mode === 'material-paint') {
        openSidebarPanel(['paint'])
      }
    })
  }, [enabled])

  // No tool panel open any more puts whatever tool it armed down (a build
  // tool, Paint's brush, the site editor), so a click on the 3D view selects.
  useEffect(() => {
    if (!enabled || toolOpen || foldsAway) return
    const { mode, setMode } = useEditor.getState()
    if (mode !== 'select') setMode('select')
  }, [enabled, toolOpen, foldsAway])
}

// ── Chat column: the host's column tab, beside the menu while no tool is open ─

function ChatColumn({
  tabId,
  children,
  overlay,
  hidden,
}: {
  tabId: string
  children: ReactNode
  overlay?: ReactNode
  /** A tool panel has its place: the chat stays mounted, so a running turn keeps streaming. */
  hidden: boolean
}) {
  const width = useSidebarStore((s) => s.chatWidth)
  const setWidth = useSidebarStore((s) => s.setChatWidth)
  const columnRef = useRef<HTMLDivElement>(null)

  // While the column is on screen, showing its tab leaves the tool panel be.
  useEffect(() => {
    setColumnPanelId(tabId)
    return () => setColumnPanelId(null)
  }, [tabId])

  // Hidden, the composer must not keep the keyboard: typing would go nowhere
  // visible and Escape would never reach the tool panel.
  useLayoutEffect(() => {
    if (!hidden) return
    const focused = document.activeElement
    if (focused instanceof HTMLElement && columnRef.current?.contains(focused)) focused.blur()
  }, [hidden])

  const handleResizerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault()
      const left = columnRef.current?.getBoundingClientRect().left ?? 0
      startResize((x) =>
        setWidth(Math.max(CHAT_MIN_WIDTH, Math.min(x - left, columnMaxWidth(CHAT_MAX_WIDTH)))),
      )
    },
    [setWidth],
  )

  return (
    <div
      className={cn(
        'relative h-full shrink-0 flex-col border-border/50 border-r',
        hidden ? 'hidden' : 'flex',
      )}
      data-surface="chat-column"
      inert={hidden}
      ref={columnRef}
      style={{ width, maxWidth: `${COLUMN_MAX_VIEWPORT_SHARE * 100}vw` }}
    >
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {children}
        {overlay && <div className="absolute inset-0 z-50">{overlay}</div>}
      </div>
      <div
        className="absolute inset-y-0 -right-1.5 z-[100] w-3 cursor-col-resize"
        onPointerDown={handleResizerDown}
      />
    </div>
  )
}

// ── Tool column: the picked tool's panel, in the chat's place ───────────────

/** The menu entry whose panel is open in the column, if any. */
function useOpenTool(
  tabs: SidebarTab[],
  toolClosed: boolean,
  columnTabId: string | undefined,
): SidebarTab | undefined {
  // The same tab list as the menu's: two lists would each pull the shown panel their way.
  const activePanel = useShownSidebarPanel(tabs)
  const tab = tabs.find((t) => t.id === activePanel)
  return toolClosed || !tab || tab.noPanel || tab.id === columnTabId ? undefined : tab
}

function ToolColumn({
  tab,
  renderTabContent,
  overlay,
}: {
  tab: SidebarTab
  renderTabContent: (tabId: string) => ReactNode
  overlay?: ReactNode
}) {
  const i18n = usePascalI18n()
  const width = useSidebarStore((s) => s.width)
  const setWidth = useSidebarStore((s) => s.setWidth)
  const setIsCollapsed = useSidebarStore((s) => s.setIsCollapsed)
  const isDragging = useSidebarStore((s) => s.isDragging)
  const setIsDragging = useSidebarStore((s) => s.setIsDragging)
  const toolRef = useRef<HTMLDivElement>(null)

  // Esc closes the panel once there is nothing else for it to do (`sidePanelEscape`); dialogs and
  // menus keep theirs.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.metaKey || event.ctrlKey || event.altKey) return
      // Isolated painting's Escape lets its object go first; the panel stays.
      // Already handled (that release included), the key is spent.
      if (event.defaultPrevented || usePaintIsolation.getState().targetId !== null) return
      const target = event.target instanceof HTMLElement ? event.target : null
      if (target?.closest('[role="dialog"],[role="menu"],[data-radix-popper-content-wrapper]')) {
        return
      }
      // Paint's brush is the panel's own mode: it closes with it.
      const mode = useEditor.getState().mode
      const outcome = sidePanelEscape({
        busy:
          (mode !== 'select' && mode !== 'material-paint') ||
          useViewer.getState().selection.selectedIds.length > 0,
        field: target && isTypingTarget(target) ? fieldKind(target) : null,
        inPanel: target !== null && toolRef.current?.contains(target) === true,
      })
      if (outcome === 'close') setIsCollapsed(true)
      // After the field has had its own Escape: blurring first would keep what was typed.
      else if (outcome === 'release') setTimeout(() => target?.blur())
      else if (outcome === 'cancel') {
        target?.blur()
        cancelActiveTool()
      }
    }
    // Capture: decide on the state before the editor's Escape changes it.
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [setIsCollapsed])

  const handleResizerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault()
      const left = toolRef.current?.getBoundingClientRect().left ?? 0
      setIsDragging(true)
      startResize(
        (x) =>
          setWidth(Math.max(SIDEBAR_MIN_WIDTH, Math.min(x - left, columnMaxWidth(TOOL_MAX_WIDTH)))),
        () => setIsDragging(false),
      )
    },
    [setWidth, setIsDragging],
  )

  const panelOwnsHeader = useSidebarPanelOwnsHeader(tab.id)
  const closeLabel = i18n._({ id: 'editor.sidebar.toolDock.close', message: 'Close panel' })
  return (
    <div
      className="relative flex h-full shrink-0 flex-col border-border/50 border-r bg-sidebar text-sidebar-foreground"
      data-surface="tool-panel-column"
      ref={toolRef}
      style={{
        width: Math.max(SIDEBAR_MIN_WIDTH, Math.min(width, TOOL_MAX_WIDTH)),
        maxWidth: `${COLUMN_MAX_VIEWPORT_SHARE * 100}vw`,
        transition: isDragging ? 'none' : 'width 150ms ease',
      }}
    >
      {panelOwnsHeader ? null : (
        <div className="flex h-11 shrink-0 items-center gap-2 border-border border-b pr-1.5 pl-4">
          <p className="min-w-0 flex-1 truncate font-semibold text-[13.5px]">{tab.label}</p>
          <button
            aria-label={closeLabel}
            className="flex size-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
            onClick={() => setIsCollapsed(true)}
            title={closeLabel}
            type="button"
          >
            <X className="size-4" />
          </button>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <SidebarPanelSlot.Provider value={tab.id}>
          {renderTabContent(tab.id)}
        </SidebarPanelSlot.Provider>
        {overlay && <div className="absolute inset-0 z-50">{overlay}</div>}
      </div>
      <div
        className="absolute inset-y-0 -right-1.5 z-[100] w-3 cursor-col-resize"
        onPointerDown={handleResizerDown}
      />
    </div>
  )
}

// ── Work area: view tabs over the stage ──────────────────────────────────────

/**
 * Host toolbars floating over the stage. The right one carries scene controls
 * (wall mode, display), so it sits at the right edge of the scene panes; the
 * left one floats only when there is no view bar row to carry it.
 */
function StageToolbar({
  toolbarLeft,
  toolbarRight,
}: {
  toolbarLeft?: ReactNode
  toolbarRight?: ReactNode
}) {
  const scene = useSceneSpan()
  return (
    <div className="pointer-events-none absolute top-3 right-0 left-0 z-20 h-8">
      {toolbarLeft && (
        <div className="pointer-events-auto absolute top-0 left-3 flex items-center gap-2">
          {toolbarLeft}
        </div>
      )}
      {toolbarRight && scene && (
        <div
          className="pointer-events-auto absolute top-0 flex items-center gap-2"
          style={{ right: `calc(${(1 - scene.right) * 100}% + 12px)` }}
        >
          {toolbarRight}
        </div>
      )}
    </div>
  )
}

function RightColumn({
  toolbarLeft,
  toolbarRight,
  viewBar,
  children,
  overlays,
  stageOverlay,
  floating,
}: {
  toolbarLeft?: ReactNode
  toolbarRight?: ReactNode
  viewBar: boolean
  children: ReactNode
  overlays?: ReactNode
  stageOverlay?: ReactNode
  /** The stage fills the window inside a frame, its controls on the dark theme over the scene. */
  floating?: boolean
}) {
  return (
    <div
      className={cn(
        'relative flex min-w-0 flex-1 flex-col overflow-hidden',
        floating && 'px-2 pb-2',
      )}
    >
      {/* The view bar row sits above the stage, one bar per pane; the host's
          left toolbar rides after the first pane's views. */}
      {viewBar && <ViewBarRow leading={toolbarLeft} />}
      <div
        className={cn('relative flex min-h-0 flex-1 flex-col overflow-hidden', floating && 'dark')}
        data-pascal-editor-stage
        style={{
          borderTopLeftRadius: 16,
          clipPath: floating ? 'inset(0 round 16px)' : 'inset(0 0 0 0 round 16px 0 0 0)',
          boxShadow: '-4px -2px 16px rgba(0, 0, 0, 0.08), -1px 0 4px rgba(0, 0, 0, 0.04)',
        }}
      >
        {((!viewBar && toolbarLeft) || toolbarRight) && (
          <StageToolbar
            toolbarLeft={viewBar ? undefined : toolbarLeft}
            toolbarRight={toolbarRight}
          />
        )}
        {/* Canvas area. `isolate` matters: drei's `<Html>` computes a z-index
            from camera distance and defaults to a range topping out at
            16,777,271, and without a stacking context here those values compete
            directly with the viewer toolbar (z-20), the stage overlay (z-10) and
            the overlay band (z-30) — so an in-scene tool badge painted over all
            three. Isolating pins every in-scene HTML layer inside the canvas,
            where it belongs, and leaves their order relative to each other
            untouched. */}
        <div className="relative isolate flex-1 overflow-hidden">{children}</div>
        {/* Stage overlay — replaces the whole stage visually (e.g. the item
            builder) while keeping the canvas mounted. The view bar row steps
            aside for it (see `EditorLayoutV2`); the host's toolbars stay above. */}
        {stageOverlay && <div className="absolute inset-0 z-10">{stageOverlay}</div>}
        {/* Overlays scoped to the stage. `data-viewer-bounds` marks the
            draggable region the floating inspector clamps itself to. */}
        {overlays && (
          <div
            className="pointer-events-none absolute inset-0 z-30"
            data-viewer-bounds
            style={{ transform: 'translateZ(0)' }}
          >
            {overlays}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Floating dock: the menu and tool panel over the stage ───────────────────

/**
 * The side menu and the open tool panel as one dark, translucent block floating over the stage.
 * It starts folded to the menu button, opens on a click, and folds again a few seconds after the
 * pointer leaves it.
 */
function FloatingDock({
  open,
  collapse,
  menu,
  tool,
}: {
  open: boolean
  collapse: () => void
  menu: ReactNode
  tool: ReactNode
}) {
  const dockRef = useRef<HTMLDivElement>(null)
  const autoRef = useRef<DockAutoCollapse | null>(null)
  const collapseRef = useRef(collapse)
  collapseRef.current = collapse

  useEffect(() => {
    const auto = createDockAutoCollapse({
      delayMs: DOCK_COLLAPSE_DELAY_MS,
      // Menus and dialogs portal out of the dock; a field of the dock being typed in counts too.
      isBusy: () => {
        const active = document.activeElement
        const typing =
          active instanceof HTMLElement &&
          dockRef.current?.contains(active) === true &&
          isTypingTarget(active)
        return (
          typing ||
          document.querySelector(
            '[role="dialog"],[role="menu"],[data-radix-popper-content-wrapper]',
          ) !== null
        )
      },
      collapse: () => collapseRef.current(),
    })
    autoRef.current = auto
    return () => {
      auto.dispose()
      autoRef.current = null
    }
  }, [])

  useEffect(() => {
    autoRef.current?.setOpen(open)
  }, [open])

  return (
    <div
      className="dark pointer-events-none absolute top-[3.75rem] bottom-3 left-3 z-40 flex items-start"
      data-surface="floating-dock"
    >
      <div
        className={cn(
          'pointer-events-auto flex max-h-full overflow-hidden rounded-xl bg-sidebar text-sidebar-foreground shadow-xl backdrop-blur-md',
          open && 'h-full',
        )}
        onPointerEnter={() => autoRef.current?.setHovered(true)}
        onPointerLeave={() => autoRef.current?.setHovered(false)}
        ref={dockRef}
        style={{ '--sidebar': 'rgb(9 9 11 / 0.6)' } as CSSProperties}
      >
        {menu}
        {tool}
      </div>
    </div>
  )
}

// ── Main v2 layout ───────────────────────────────────────────────────────────

export interface EditorLayoutV2Props {
  navbarSlot?: ReactNode
  sidebarTabs?: SidebarTab[]
  /**
   * The tab shown in the column beside the side menu while no tool panel is open (desktop).
   * A tool panel takes its place; closing it, or picking this tab, brings it back.
   */
  columnTabId?: string
  /** Pinned at the bottom of the side menu (desktop). */
  sideMenuFooter?: ReactNode
  renderTabContent: (tabId: string) => ReactNode
  sidebarOverlay?: ReactNode
  viewerToolbarLeft?: ReactNode
  viewerToolbarRight?: ReactNode
  viewerContent: ReactNode
  overlays?: ReactNode
  stageOverlay?: ReactNode
  /** Show each pane's view bar. Off for hosts that present one fixed view. */
  viewBar?: boolean
  /**
   * The menu and tool panel float over the stage and fold away when not in use, instead of
   * docking beside it. The page around the stage is a frame (`[data-floating-frame]`) the host
   * themes; the stage and the dock keep the dark theme. Does not carry a column tab (chat).
   */
  floatingPanels?: boolean
}

export function EditorLayoutV2({
  navbarSlot,
  sidebarTabs = [],
  columnTabId,
  sideMenuFooter,
  renderTabContent,
  sidebarOverlay,
  viewerToolbarLeft,
  viewerToolbarRight,
  viewerContent,
  overlays,
  stageOverlay,
  viewBar = true,
  floatingPanels = false,
}: EditorLayoutV2Props) {
  const isCaptureMode = useEditor((s) => s.isCaptureMode)
  const isMobile = useIsMobile()
  const columnTab = sidebarTabs.find((t) => t.id === columnTabId)
  // The column's tab is listed in the menu too, so it is one click back from any tool.
  const toolTabs = columnTab ? sidebarTabs.filter((t) => t !== columnTab) : sidebarTabs
  // A host with only the column's tab still gets the column (and the menu that lists it).
  const showSideColumns =
    !(isMobile || isCaptureMode) && (toolTabs.length > 0 || columnTab !== undefined)
  // On a phone the column tab is one more sheet, so it stays a pickable tab.
  const isCollapsed = useSidebarStore((s) => s.isCollapsed)
  // The column tab picked before its column was there to take it (a host
  // asking for the chat as the page opens): the chat shows, no tool panel.
  const columnPicked = useEditor(
    (s) =>
      columnTab !== undefined &&
      (s.sidebarPanels[s.workspaceMode] ?? s.activeSidebarPanel) === columnTab.id,
  )
  const toolClosed = isCollapsed || (!isMobile && columnPicked)
  const openTool = useOpenTool(sidebarTabs, toolClosed, isMobile ? undefined : columnTab?.id)
  useSideMenuBehavior({
    tabs: sidebarTabs,
    enabled: showSideColumns,
    toolOpen: openTool !== undefined,
    foldsAway: floatingPanels,
  })
  const isMenuHidden = useSidebarStore((s) => s.isMenuHidden)
  const setIsMenuHidden = useSidebarStore((s) => s.setIsMenuHidden)
  const setIsCollapsed = useSidebarStore((s) => s.setIsCollapsed)
  // A floating dock starts folded; the sidebar state is remembered per browser.
  useEffect(() => {
    if (!floatingPanels) return
    setIsMenuHidden(true)
    setIsCollapsed(true)
  }, [floatingPanels, setIsMenuHidden, setIsCollapsed])
  const foldDock = useCallback(() => {
    setIsMenuHidden(true)
    setIsCollapsed(true)
  }, [setIsMenuHidden, setIsCollapsed])

  if (isMobile) {
    return (
      <EditorLayoutMobile
        navbarSlot={navbarSlot}
        overlays={overlays}
        renderTabContent={renderTabContent}
        sidebarOverlay={sidebarOverlay}
        sidebarTabs={sidebarTabs.filter((t) => !t.noPanel || t.onSelect)}
        viewerContent={viewerContent}
        viewBar={viewBar}
        viewerToolbarLeft={viewerToolbarLeft}
        viewerToolbarRight={viewerToolbarRight}
      />
    )
  }

  if (floatingPanels) {
    return (
      <div
        className="flex h-full w-full flex-col bg-background text-foreground"
        data-floating-frame
      >
        {navbarSlot}
        <div className="relative flex min-h-0 flex-1">
          <RightColumn
            floating
            overlays={overlays}
            stageOverlay={stageOverlay}
            toolbarLeft={isCaptureMode ? undefined : viewerToolbarLeft}
            toolbarRight={isCaptureMode ? undefined : viewerToolbarRight}
            viewBar={viewBar && !isCaptureMode && !stageOverlay}
          >
            {viewerContent}
          </RightColumn>
          {showSideColumns && (
            <FloatingDock
              collapse={foldDock}
              menu={
                <MenuColumn footer={sideMenuFooter} tabs={sidebarTabs} toolClosed={toolClosed} />
              }
              open={!isMenuHidden || openTool !== undefined}
              tool={
                openTool ? (
                  <ToolColumn
                    overlay={sidebarOverlay}
                    renderTabContent={renderTabContent}
                    tab={openTool}
                  />
                ) : null
              }
            />
          )}
        </div>
      </div>
    )
  }

  const tool = showSideColumns ? openTool : undefined
  return (
    <div className="flex h-full w-full flex-col bg-sidebar text-foreground">
      {/* Top navbar */}
      {navbarSlot}

      {/* Main content: side menu, the chat or the open tool, work area */}
      <div className="flex min-h-0 flex-1">
        {showSideColumns && (
          <MenuColumn
            columnTabId={columnTab?.id}
            toolClosed={toolClosed}
            footer={sideMenuFooter}
            tabs={sidebarTabs}
          />
        )}
        {showSideColumns && columnTab && (
          // The overlay shows in whichever column is on screen, never in both.
          <ChatColumn
            hidden={tool !== undefined}
            overlay={tool === undefined ? sidebarOverlay : undefined}
            tabId={columnTab.id}
          >
            {renderTabContent(columnTab.id)}
          </ChatColumn>
        )}
        {tool && (
          <ToolColumn overlay={sidebarOverlay} renderTabContent={renderTabContent} tab={tool} />
        )}
        <RightColumn
          overlays={overlays}
          stageOverlay={stageOverlay}
          toolbarLeft={isCaptureMode ? undefined : viewerToolbarLeft}
          toolbarRight={isCaptureMode ? undefined : viewerToolbarRight}
          viewBar={viewBar && !isCaptureMode && !stageOverlay}
        >
          {viewerContent}
        </RightColumn>
      </div>
    </div>
  )
}

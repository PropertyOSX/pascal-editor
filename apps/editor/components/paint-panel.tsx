'use client'

import { toLibraryMaterialRef } from '@pascal-app/core'
import { MaterialPaintPanel, useEditor } from '@pascal-app/editor'
import { useEffect } from 'react'
import { activatePaintMode } from '@/lib/build-palette'
import { usePublishedCatalogue } from '@/lib/use-published-catalogue'
import { OpenCatalogue } from './open-catalogue'

/**
 * Paint rail panel — the home for material painting, as in the community
 * editor. Painting lasts as long as the panel is open: mounting arms it,
 * leaving the panel drops back to select. In a customer's room the menu folds itself away, so there
 * `foldsAway` keeps the brush on until they press Done (`nav-panel`) or open another tab.
 */
export function PaintPanel({ foldsAway = false }: { foldsAway?: boolean }) {
  const { materials } = usePublishedCatalogue()
  const active = useEditor((state) => state.activePaintMaterial?.materialPreset)
  useEffect(() => {
    activatePaintMode()
    return () => {
      const editor = useEditor.getState()
      if (foldsAway && editor.activeSidebarPanel === 'paint') return
      if (editor.mode === 'material-paint') editor.setMode('select')
    }
  }, [foldsAway])

  return (
    <div className="flex h-full flex-col overflow-y-auto p-3">
      <OpenCatalogue tab="paint" />
      {materials.length > 0 && (
        <section className="mb-3 shrink-0">
          <h3 className="mb-1 font-medium text-xs">Cocoon</h3>
          <div className="flex max-h-32 flex-col gap-1 overflow-y-auto">
            {materials.map((item) => {
              const ref = toLibraryMaterialRef(item.id)
              return (
                <button
                  aria-pressed={active === ref}
                  className="flex items-center gap-2 rounded p-1 text-left text-xs hover:bg-raised aria-pressed:bg-raised"
                  key={item.id}
                  onClick={() => {
                    const editor = useEditor.getState()
                    editor.armMaterialPaint({
                      materialPreset: ref,
                      sourceTarget: editor.activePaintTarget,
                    })
                  }}
                  type="button"
                >
                  <span
                    className="size-6 shrink-0 rounded-full border border-border"
                    style={{ backgroundColor: item.previewColor }}
                  />
                  {item.label}
                </button>
              )
            })}
          </div>
        </section>
      )}
      <MaterialPaintPanel />
    </div>
  )
}

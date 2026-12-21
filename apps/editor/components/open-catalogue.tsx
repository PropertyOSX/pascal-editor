'use client'

import { BookOpen } from 'lucide-react'
import { type BrochureTab, brochure } from '@/lib/brochure-state'

/** The way into the catalogue from the Paint and Items tabs. */
export function OpenCatalogue({ tab }: { tab: BrochureTab }) {
  return (
    <button
      className="mx-3 mt-3 flex shrink-0 items-center justify-center gap-2 rounded-lg bg-stone-900 px-3 py-2 font-medium text-stone-50 text-xs hover:bg-stone-700"
      onClick={() => brochure.open(tab)}
      type="button"
    >
      <BookOpen className="h-4 w-4" /> Open the catalogue
    </button>
  )
}

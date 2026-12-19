'use client'

import { type AssetInput, registerLibraryMaterials } from '@pascal-app/core'
import { useEffect, useState } from 'react'
import type { StudioCatalogue } from './studio-catalogue'

let loaded: Promise<StudioCatalogue> | null = null

function load() {
  loaded ??= fetch('/api/studio-catalogue')
    .then((response) => (response.ok ? (response.json() as Promise<StudioCatalogue>) : null))
    .then((catalogue) => {
      if (!catalogue) throw new Error('unavailable')
      registerLibraryMaterials(catalogue.materials)
      return catalogue
    })
    .catch(() => {
      loaded = null
      return { assets: [], materials: [] }
    })
  return loaded
}

const NONE: AssetInput[] = []

/** The pieces published in Cocoon, fetched once; the studio's own pieces never wait for them. */
export function usePublishedCatalogue(): AssetInput[] {
  const [assets, setAssets] = useState(NONE)
  useEffect(() => {
    let live = true
    void load().then((catalogue) => {
      if (live && catalogue.assets.length) setAssets(catalogue.assets)
    })
    return () => {
      live = false
    }
  }, [])
  return assets
}

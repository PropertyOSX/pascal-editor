'use client'

import {
  getCatalogMaterialById,
  getDynamicLibraryMaterials,
  getLibraryMaterialIdFromRef,
  getLibraryMaterialsVersion,
  MATERIAL_CATEGORIES,
  subscribeLibraryMaterials,
  toLibraryMaterialRef,
} from '@pascal-app/core'
import { useEffect, useState, useSyncExternalStore } from 'react'

export function useMaterialCatalogModel(
  selectedMaterialPreset?: string,
  onSelectMaterialPreset?: (ref: string) => void,
  disabled = false,
  /** Paint mode arms the tab's first material; a finish row only writes on a tile click. */
  selectOnCategoryChange = true,
) {
  const [chosenCategory, setCategory] = useState<(typeof MATERIAL_CATEGORIES)[number]>(
    MATERIAL_CATEGORIES[0],
  )
  useSyncExternalStore(
    subscribeLibraryMaterials,
    getLibraryMaterialsVersion,
    getLibraryMaterialsVersion,
  )
  // Only what the studio registered (its paints, and Cocoon). Pascal's built-in catalogue is not
  // offered, but its entries still resolve, so rooms already using one keep it.
  const offered = getDynamicLibraryMaterials()
  const availableCategories = MATERIAL_CATEGORIES.filter((category) =>
    offered.some((item) => item.category === category),
  )
  const selectedCategory = availableCategories.includes(chosenCategory)
    ? chosenCategory
    : (availableCategories[0] ?? chosenCategory)
  const itemsFor = (category: typeof selectedCategory) =>
    offered.filter((item) => item.category === category)
  useEffect(() => {
    const entry = getCatalogMaterialById(
      getLibraryMaterialIdFromRef(selectedMaterialPreset) ?? undefined,
    )
    if (entry?.category) setCategory(entry.category)
  }, [selectedMaterialPreset])
  const select = (id: string) => {
    if (!disabled) onSelectMaterialPreset?.(toLibraryMaterialRef(id))
  }
  const setSelectedCategory = (category: typeof selectedCategory) => {
    setCategory(category)
    const first = itemsFor(category)[0]
    if (first && selectOnCategoryChange) select(first.id)
  }
  return {
    selectedCategory,
    setSelectedCategory,
    availableCategories,
    catalogItems: itemsFor(selectedCategory),
    select,
  }
}

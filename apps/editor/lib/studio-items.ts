import type { AssetInput } from '@pascal-app/core'

// Licensed, textured pieces the studio adds to Pascal's built-in furniture. Each
// lives in `public/items/<slug>/` with a README recording its source and licence.
export const STUDIO_ITEMS: AssetInput[] = [
  {
    id: 'mid-century-lounge-chair',
    category: 'furniture',
    name: 'Mid Century Lounge Chair',
    tags: ['chair', 'armchair', 'lounge', 'seating', 'leather', 'wood', 'mid-century', 'living'],
    thumbnail: '/items/mid-century-lounge-chair/thumbnail.webp',
    src: '/items/mid-century-lounge-chair/model.glb',
    dimensions: [1.01, 1.17, 1.19],
    offset: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  },
  {
    id: 'chinese-tea-table',
    category: 'furniture',
    name: 'Chinese Tea Table',
    tags: ['table', 'side', 'tea', 'wood', 'carved', 'living', 'surface'],
    thumbnail: '/items/chinese-tea-table/thumbnail.webp',
    src: '/items/chinese-tea-table/model.glb',
    dimensions: [0.84, 0.5, 0.84],
    offset: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    surface: { height: 0.5 },
  },
]

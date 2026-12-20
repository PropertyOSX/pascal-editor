import type { MaterialCatalogItem } from '@pascal-app/core'

// Paint that reads as paint on plaster: a flat colour under a faint plaster relief, in a matt and a
// silk sheen. Pascal's own flat colours have no surface, so a painted wall looks like a coloured
// card. These reuse the bundled `plaster_painted` maps, tinted by the colour.
const COLOURS: [slug: string, label: string, hex: string][] = [
  ['chalk', 'Chalk', '#ebe8e1'],
  ['warm-stone', 'Warm Stone', '#c9bfae'],
  ['soft-grey', 'Soft Grey', '#b9bcbd'],
  ['sage', 'Sage', '#a3ad98'],
  ['deep-navy', 'Deep Navy', '#2b3a52'],
  ['charcoal', 'Charcoal', '#3b3d40'],
]

const SHEENS = [
  {
    slug: 'matt',
    label: 'Matt',
    roughness: 0.93,
    normalScale: 1.1,
    detail: 'Matt emulsion on plaster',
  },
  {
    slug: 'silk',
    label: 'Silk',
    roughness: 0.42,
    normalScale: 0.8,
    detail: 'Silk emulsion on plaster',
  },
] as const

const PLASTER = '/material/concrete/plaster_painted/plaster_painted'

export const STUDIO_PAINTS: MaterialCatalogItem[] = SHEENS.flatMap((sheen) =>
  COLOURS.map(([slug, label, hex]) => ({
    id: `studio-paint-${sheen.slug}-${slug}`,
    label: `${sheen.label} ${label}`,
    category: 'colors' as const,
    surfaces: ['wall', 'ceiling'] as ('wall' | 'ceiling')[],
    description: sheen.detail,
    previewColor: hex,
    preset: {
      maps: {
        normalMap: `${PLASTER}_normal_512.ktx2`,
        aoMap: `${PLASTER}_ao_512.ktx2`,
      },
      mapProperties: {
        color: hex,
        roughness: sheen.roughness,
        metalness: 0,
        repeatX: 0.67,
        repeatY: 0.67,
        rotation: 0,
        wrapS: 'Repeat' as const,
        wrapT: 'Repeat' as const,
        normalScaleX: sheen.normalScale,
        normalScaleY: sheen.normalScale,
        emissiveIntensity: 1,
        displacementScale: 0,
        transparent: false,
        flipY: false,
        bumpScale: 1,
        emissiveColor: '#000000',
        aoMapIntensity: 0.6,
        side: 0 as const,
        opacity: 1,
        lightMapIntensity: 1,
      },
    },
  })),
)

'use client'

import { evaluateRecipe, parseRecipe } from '@pascal-app/core/procedural-items'
import { useMemo } from 'react'
import type { FittedFeature } from '@/lib/feature'

/** The feature's own picture, or its front drawn from its parts at its usual size when it has none. */
export function FeaturePicture({
  feature,
  className,
}: {
  feature: FittedFeature
  className?: string
}) {
  const picture = feature.pictures[0]
  const front = useMemo(() => {
    if (picture) return null
    try {
      const recipe = parseRecipe(feature.recipe)
      const colours = new Map(recipe.slots.map((slot) => [slot.id, slot.color]))
      const { shapes, min, max } = evaluateRecipe(recipe)
      return {
        box: [min[0], -max[1], max[0] - min[0], max[1] - min[1]].join(' '),
        line: (max[1] - min[1]) / 600,
        shapes: [...shapes]
          .sort((a, b) => a.position[2] + a.size[2] / 2 - b.position[2] - b.size[2] / 2)
          .map((shape) => ({
            id: shape.id,
            x: shape.position[0] - shape.size[0] / 2,
            y: -shape.position[1] - shape.size[1] / 2,
            width: shape.size[0],
            height: shape.size[1],
            fill: colours.get(shape.slot) ?? '#cccccc',
          })),
      }
    } catch {
      return null
    }
  }, [feature, picture])
  if (picture)
    return (
      <img
        alt={picture.alt || feature.name}
        className={`${className} object-cover`}
        loading="lazy"
        src={picture.url}
      />
    )
  return (
    <div className={`${className} relative`}>
      {front && (
        <svg
          aria-label={feature.name}
          className="absolute inset-[6%] h-[88%] w-[88%]"
          role="img"
          viewBox={front.box}
        >
          {front.shapes.map(({ id, ...shape }) => (
            <rect key={id} stroke="#00000055" strokeWidth={front.line} {...shape} />
          ))}
        </svg>
      )}
    </div>
  )
}

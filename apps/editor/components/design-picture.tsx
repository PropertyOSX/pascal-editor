'use client'

import { evaluateRecipe, parseRecipe } from '@pascal-app/core/procedural-items'
import { useMemo } from 'react'
import type { ReadyDesign } from '@/lib/ready-design'

/** The design's own picture, or its front drawn from its parts at its usual size when it has none. */
export function DesignPicture({ design, className }: { design: ReadyDesign; className?: string }) {
  const picture = design.pictures[0]
  const front = useMemo(() => {
    if (picture) return null
    try {
      const recipe = parseRecipe(design.recipe)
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
  }, [design, picture])
  if (picture)
    return (
      <img
        alt={picture.alt || design.name}
        className={`${className} object-cover`}
        loading="lazy"
        src={picture.url}
      />
    )
  return (
    <div className={`${className} flex items-center justify-center p-[6%]`}>
      {front && (
        <svg aria-label={design.name} className="h-full w-full" role="img" viewBox={front.box}>
          {front.shapes.map(({ id, ...shape }) => (
            <rect key={id} stroke="#00000055" strokeWidth={front.line} {...shape} />
          ))}
        </svg>
      )}
    </div>
  )
}

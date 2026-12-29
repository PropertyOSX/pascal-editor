import type { Fitting } from '@/lib/room-fittings'
import { ceilingAlong, fromSide, type LoftRoom, openingHole } from '@/lib/room-loft'
import { insideRoom, type Point, roomOutline, type SlopeWall } from '@/lib/room-shape'

export const FACING = { n: 's', s: 'n', e: 'w', w: 'e' } as const

export const depthOf = (room: { width: number; length: number }, wall: SlopeWall) =>
  wall === 'n' || wall === 's' ? room.length : room.width

/** The part of the floor under a slope, as far as the room goes. */
function under(dims: LoftRoom, wall: SlopeWall, run: number): Point[] {
  const across = wall === 'n' || wall === 's' ? dims.width : dims.length
  const spots: Point[] = [
    [0, 0],
    [across, 0],
    [across, run],
    [0, run],
  ]
  return spots.map((p) => fromSide(dims, wall, p))
}

/** The room cut through from one low wall to the wall facing it. */
function SideView({ dims }: { dims: LoftRoom }) {
  const slope = dims.shape?.slopes?.[0]
  if (!slope) return null
  const depth = depthOf(dims, slope.wall)
  const across = slope.wall === 'n' || slope.wall === 's' ? dims.width : dims.length
  // Through a place that is in the room at both ends, so a missing corner does not hide it.
  const outline = roomOutline(dims)
  const u = [0.5, 0.25, 0.75]
    .map((part) => part * across)
    .find((at) =>
      [0.05, depth - 0.05].every((d) =>
        insideRoom(outline, ...fromSide(dims, slope.wall, [at, d])),
      ),
    )
  const line = [0, depth].map((d) => fromSide(dims, slope.wall, [u ?? across / 2, d])) as [
    Point,
    Point,
  ]
  const top = ceilingAlong(dims, ...line)
  const unit = Math.max(depth, dims.height) / 100
  const edge = unit * 11
  const name = (wall: SlopeWall) => outline.sides.find((one) => one.id === wall)?.name ?? ''
  return (
    <>
      <svg
        aria-label="The room from the side"
        className="mt-3 h-36 w-full"
        role="img"
        viewBox={`${-edge} ${-edge} ${depth + edge * 2} ${dims.height + edge * 2}`}
      >
        <polygon
          className="fill-background stroke-foreground"
          points={[
            [0, dims.height],
            ...top.map(({ t, y }) => [t * depth, dims.height - y]),
            [depth, dims.height],
          ]
            .map((p) => p.join(','))
            .join(' ')}
          strokeLinejoin="round"
          strokeWidth={unit * 1.6}
        />
        {([slope.wall, FACING[slope.wall]] as const).map((wall, i) => (
          <text
            className="fill-muted-foreground"
            dominantBaseline="middle"
            fontSize={unit * 6}
            key={wall}
            textAnchor="middle"
            x={i ? depth + unit * 6 : -unit * 6}
            y={dims.height - unit * 4}
          >
            {name(wall).replace('Wall ', '')}
          </text>
        ))}
      </svg>
      <figcaption className="text-center text-muted-foreground text-xs">From the side.</figcaption>
    </>
  )
}

/** The room from above, with its walls numbered, redrawn as the sizes are typed. */
export function Plan({ dims, fittings = [] }: { dims: LoftRoom; fittings?: readonly Fitting[] }) {
  const { polygon, sides, faces, bounds, area } = roomOutline(dims)
  const wide = bounds.maxX - bounds.minX
  const deep = bounds.maxZ - bounds.minZ
  const unit = Math.max(wide, deep) / 100
  const edge = unit * 11
  return (
    <figure>
      <svg
        aria-label="The room from above"
        className="h-56 w-full"
        role="img"
        viewBox={`${bounds.minX - edge} ${bounds.minZ - edge} ${wide + edge * 2} ${deep + edge * 2}`}
      >
        <polygon
          className="fill-background stroke-foreground"
          points={polygon.map((p) => p.join(',')).join(' ')}
          strokeLinejoin="miter"
          strokeWidth={unit * 1.6}
        />
        {(dims.shape?.slopes ?? []).map((slope) => {
          const corners = under(dims, slope.wall, slope.run)
          return (
            <g key={slope.wall}>
              <polygon
                className="fill-foreground/10"
                points={corners.map((p) => p.join(',')).join(' ')}
              />
              {(dims.shape?.openings ?? [])
                .filter((one) => one.wall === slope.wall)
                .map((one) => {
                  const { u0, u1, d0, d1 } = openingHole(dims, slope, one)
                  const spots: Point[] = [
                    [u0, d0],
                    [u1, d0],
                    [u1, d1],
                    [u0, d1],
                  ]
                  return (
                    <polygon
                      className="fill-sky-300/60 stroke-foreground"
                      key={one.id}
                      points={spots.map((p) => fromSide(dims, slope.wall, p).join(',')).join(' ')}
                      strokeWidth={unit * 0.6}
                    />
                  )
                })}
            </g>
          )
        })}
        {fittings.map((one) => {
          const face = faces.find((other) => other.key === one.face)
          if (!face) return null
          const [a, b] = [one.from, one.from + one.width].map((u) =>
            face.from.map((v, k) => v + ((face.to[k]! - v) * u) / face.length),
          ) as [Point, Point]
          return (
            <line
              className={one.kind === 'window' ? 'stroke-sky-500' : 'stroke-amber-600'}
              key={`${one.face}-${one.from}-${one.sill}`}
              strokeWidth={unit * 3}
              x1={a[0]}
              x2={b[0]}
              y1={a[1]}
              y2={b[1]}
            />
          )
        })}
        {sides.map(({ id, name, from, to, inward }) => {
          const behind = (dims.shape?.features ?? [])
            .filter((one) => one.wall === id && one.kind === 'alcove')
            .map((one) => one.depth)
          const out = unit * 6 + Math.max(0, ...behind)
          return (
            <text
              className="fill-muted-foreground"
              dominantBaseline="middle"
              fontSize={unit * 6}
              key={id}
              textAnchor="middle"
              x={(from[0] + to[0]) / 2 - inward[0] * out}
              y={(from[1] + to[1]) / 2 - inward[1] * out}
            >
              {name.replace('Wall ', '')}
            </text>
          )
        })}
      </svg>
      <figcaption className="text-center text-muted-foreground text-xs">
        From above. Floor {area.toFixed(1)} m².
      </figcaption>
      <SideView dims={dims} />
    </figure>
  )
}

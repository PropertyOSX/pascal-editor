import type { SurfacePoseAdapter } from '../intent/surface-pose-adapters'
import { mountsFlush } from '../lib/geometry-surfaces'
import { composeFrames, frame, matrixEuler } from '../procedural-items/spatial'
import type { AnyNode } from '../schema/types'

export const itemSurfacePose: SurfacePoseAdapter<Extract<AnyNode, { type: 'item' }>> = (
  node,
  { pose, normal },
) => {
  if (
    normal[1] < -0.9 &&
    node.asset.attachTo === 'ceiling' &&
    (node.asset.hangs ?? !mountsFlush(node.asset))
  ) {
    // It hangs plumb below the fixing point; turning it to the face's own normal would stand it on its head.
    const { axes } = frame(pose.position, pose.rotation)
    const drop = node.asset.dimensions[1] * node.scale[1]
    return {
      position: pose.position.map((value, i) => value + axes[1][i]! * drop) as typeof pose.position,
      rotation: [0, Math.atan2(-axes[0][2], axes[0][0]) || 0, 0],
    }
  }
  if (Math.abs(normal[1]) >= 0.1) return
  // Catalog wall geometry is authored in XY with +Z facing out.
  const mounted = composeFrames(
    frame(pose.position, pose.rotation),
    frame([0, 0, 0], [-Math.PI / 2, 0, 0]),
  )
  return {
    position: pose.position,
    rotation: matrixEuler([0, 1, 2].flatMap((i) => mounted.axes.map((axis) => axis[i]!))),
  }
}

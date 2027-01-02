import type { AnyNode } from '@pascal-app/core'

/** Why a material may not go on this surface, or null. */
export type PaintSurfaceGuard = (
  node: AnyNode,
  role: string | null,
  materialPreset: string | undefined,
) => string | null

let guard: PaintSurfaceGuard | null = null

/** Lets the host app keep materials to the surfaces they are made for. Erasing is never refused. */
export function setPaintSurfaceGuard(next: PaintSurfaceGuard | null): void {
  guard = next
}

export function paintSurfaceRefusal(
  node: AnyNode | undefined,
  role: string | null,
  materialPreset: string | undefined,
): string | null {
  return node && materialPreset ? (guard?.(node, role, materialPreset) ?? null) : null
}

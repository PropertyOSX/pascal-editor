type LevelLike = { id: string; type: string; level?: number; children?: string[] }
type NodeLike = { id: string; type: string; level?: number; children?: string[] }

/**
 * The storey a customer's room lives on: the lowest-numbered at-or-above-ground level that holds
 * the room's walls, whatever other levels an older or hand-edited scene carries.
 */
export function roomLevelId(nodes: Readonly<Record<string, NodeLike>>): string | undefined {
  const levels = Object.values(nodes).filter((node): node is LevelLike => node.type === 'level')
  const holdsWalls = (level: LevelLike) =>
    (level.children ?? []).some((childId) => nodes[childId]?.type === 'wall')
  const byHeight = (a: LevelLike, b: LevelLike) => Math.abs(a.level ?? 0) - Math.abs(b.level ?? 0)
  const withWalls = levels.filter(holdsWalls).sort(byHeight)
  return (withWalls[0] ?? [...levels].sort(byHeight)[0])?.id
}

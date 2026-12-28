import type { AnyNode, AnyNodeId } from '../schema'
import { DERIVED_WRITER_TOKEN, type DerivedWriteOptions } from './derived-node-guard'

/**
 * A host's rule for what the scene store refuses to change: fields of a node that stay as they are,
 * nodes that cannot be created or deleted. It sits at the store's write boundary, so a drag, a
 * typed value, a tool and an undo-less script are all held by it alike. None is installed by
 * default, and the reconciler's own derived writes are never held.
 */
export type NodeWriteLock = {
  /** Fields of this node that may not change. */
  lockedFields?: (node: AnyNode) => readonly string[]
  canCreate?: (node: AnyNode) => boolean
  canDelete?: (node: AnyNode) => boolean
}

type LockableChanges = {
  create?: { node: AnyNode }[]
  update?: { id: AnyNodeId; data: Partial<AnyNode> }[]
  delete?: AnyNodeId[]
}

let installed: NodeWriteLock | null = null

export function setNodeWriteLock(lock: NodeWriteLock | null) {
  installed = lock
}

/** Runs `write` with the lock lifted: the one sanctioned way for a host to change what it locked. */
export function runWithoutNodeWriteLock<T>(write: () => T): T {
  const held = installed
  installed = null
  try {
    return write()
  } finally {
    installed = held
  }
}

/** Whether the host lets this field of a node change, for a tool that should not offer what it cannot do. */
export const isNodeFieldLocked = (node: AnyNode, field: string) =>
  installed?.lockedFields?.(node).includes(field) ?? false

export function filterLockedNodeWrites<T extends LockableChanges>(
  nodes: Readonly<Record<string, AnyNode>>,
  changes: T,
  options?: DerivedWriteOptions,
): T {
  const lock = installed
  if (!lock || options?.derivedWriter === DERIVED_WRITER_TOKEN) return changes
  const { lockedFields, canCreate, canDelete } = lock
  return {
    ...changes,
    ...(changes.create && {
      create: canCreate ? changes.create.filter((op) => canCreate(op.node)) : changes.create,
    }),
    ...(changes.update && {
      update: changes.update.flatMap((op) => {
        const current = nodes[op.id]
        const locked = current ? (lockedFields?.(current) ?? []) : []
        const held = locked.filter(
          (field) =>
            Object.hasOwn(op.data, field) &&
            JSON.stringify((op.data as Record<string, unknown>)[field]) !==
              JSON.stringify((current as unknown as Record<string, unknown>)[field]),
        )
        if (!held.length) return [op]
        const data = { ...op.data } as Record<string, unknown>
        for (const field of held) delete data[field]
        return Object.keys(data).length ? [{ ...op, data: data as Partial<AnyNode> }] : []
      }),
    }),
    ...(changes.delete && {
      delete: canDelete
        ? changes.delete.filter((id) => {
            const node = nodes[id]
            return !node || canDelete(node)
          })
        : changes.delete,
    }),
  } as T
}

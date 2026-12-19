import { afterEach, beforeEach, expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  BuildingNode,
  ItemNode,
  LevelNode,
  WallNode,
} from '../schema'
import { DERIVED_WRITER_TOKEN } from './derived-node-guard'
import { runWithoutNodeWriteLock, setNodeWriteLock } from './node-write-lock'
import useScene, { clearSceneHistory } from './use-scene'

const levelId = 'level_write_lock'
const buildingId = 'building_write_lock'
const wallId = 'wall_write_lock' as AnyNodeId
const itemId = 'item_write_lock' as AnyNodeId
let previousState: ReturnType<typeof useScene.getState>

function wall(id: string) {
  return WallNode.parse({ id, parentId: levelId, start: [0, 0], end: [4, 0], thickness: 0.1 })
}

beforeEach(() => {
  previousState = useScene.getState()
  const item = ItemNode.parse({
    id: itemId,
    parentId: levelId,
    asset: {
      id: 'chair',
      category: 'furniture',
      name: 'Chair',
      thumbnail: '/t.webp',
      src: '/m.glb',
      dimensions: [1, 1, 1],
      offset: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    },
  })
  const nodes = [
    BuildingNode.parse({ id: buildingId, children: [levelId] }),
    LevelNode.parse({
      id: levelId,
      parentId: buildingId,
      level: 0,
      height: 2.5,
      children: [wallId, itemId],
    }),
    wall(wallId),
    item,
  ]
  useScene.setState({
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])) as Record<AnyNodeId, AnyNode>,
    rootNodeIds: [buildingId] as AnyNodeId[],
    dirtyNodes: new Set<AnyNodeId>(),
    collections: {},
    materials: {},
    installedPlugins: [],
    readOnly: false,
  })
  clearSceneHistory()
  setNodeWriteLock({
    lockedFields: (node) => (node.type === 'wall' ? ['start', 'end'] : []),
    canCreate: (node) => node.type !== 'wall',
    canDelete: (node) => node.type !== 'wall',
  })
})

afterEach(() => {
  setNodeWriteLock(null)
  useScene.setState(previousState, true)
  clearSceneHistory()
})

const wallNow = () => useScene.getState().nodes[wallId] as WallNode

test('a locked wall keeps its ends, however they are written', () => {
  useScene.getState().updateNode(wallId, { end: [9, 0] } as Partial<AnyNode>)
  expect(wallNow().end).toEqual([4, 0])
  useScene.getState().updateNodes([{ id: wallId, data: { start: [1, 1] } as Partial<AnyNode> }])
  expect(wallNow().start).toEqual([0, 0])
})

test('other fields of a locked wall, and other nodes, still change', () => {
  useScene.getState().updateNode(wallId, { end: [9, 0], thickness: 0.2 } as Partial<AnyNode>)
  expect(wallNow().end).toEqual([4, 0])
  expect(wallNow().thickness).toBe(0.2)
  useScene.getState().updateNode(itemId, { position: [1, 0, 1] } as Partial<AnyNode>)
  expect((useScene.getState().nodes[itemId] as ItemNode).position).toEqual([1, 0, 1])
})

test('walls cannot be added or deleted, other nodes can', () => {
  useScene.getState().createNode(wall('wall_write_lock_extra'), levelId as AnyNodeId)
  expect(useScene.getState().nodes['wall_write_lock_extra' as AnyNodeId]).toBeUndefined()
  useScene.getState().deleteNode(wallId)
  expect(useScene.getState().nodes[wallId]).toBeDefined()
  useScene.getState().deleteNode(itemId)
  expect(useScene.getState().nodes[itemId]).toBeUndefined()
})

test('the host lifts the lock for its own write, and it is back afterwards, even after a throw', () => {
  runWithoutNodeWriteLock(() =>
    useScene.getState().updateNode(wallId, { end: [6, 0] } as Partial<AnyNode>),
  )
  expect(wallNow().end).toEqual([6, 0])
  expect(() =>
    runWithoutNodeWriteLock(() => {
      throw new Error('boom')
    }),
  ).toThrow('boom')
  useScene.getState().updateNode(wallId, { end: [7, 0] } as Partial<AnyNode>)
  expect(wallNow().end).toEqual([6, 0])
})

test('writes with the reconciler capability are never held', () => {
  useScene.getState().updateNode(wallId, { end: [5, 0] } as Partial<AnyNode>, {
    derivedWriter: DERIVED_WRITER_TOKEN,
  })
  expect(wallNow().end).toEqual([5, 0])
})

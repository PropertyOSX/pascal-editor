import { afterEach, beforeEach, expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  BuildingNode,
  ItemNode,
  LevelNode,
  SlabNode,
} from '../schema'
import useScene, { clearSceneHistory } from './use-scene'

const itemId = 'item_bound_floor' as AnyNodeId
let previousState: ReturnType<typeof useScene.getState>

const bound = (u: number, v: number) => ({
  target: 'slab_bound_floor',
  feature: 'top',
  u,
  v,
  offset: 0,
  pose: 'normal' as const,
})
const item = () => useScene.getState().nodes[itemId] as ItemNode

beforeEach(() => {
  previousState = useScene.getState()
  const nodes = [
    BuildingNode.parse({ id: 'building_bound_floor', children: ['level_bound_floor'] }),
    LevelNode.parse({
      id: 'level_bound_floor',
      parentId: 'building_bound_floor',
      level: 0,
      height: 2.5,
      children: ['slab_bound_floor', itemId],
    }),
    SlabNode.parse({
      id: 'slab_bound_floor',
      parentId: 'level_bound_floor',
      polygon: [
        [-2, -2],
        [2, -2],
        [2, 2],
        [-2, 2],
      ],
    }),
    ItemNode.parse({
      id: itemId,
      parentId: 'level_bound_floor',
      position: [0.5, 0.05, 0.5],
      surfaceBinding: bound(0.5, 0.5),
      asset: {
        id: 'plant',
        category: 'furniture',
        name: 'Plant',
        thumbnail: '/t.webp',
        src: '/m.glb',
        dimensions: [1, 1, 1],
        offset: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
    }),
  ]
  useScene.setState({
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])) as Record<AnyNodeId, AnyNode>,
    rootNodeIds: ['building_bound_floor'] as AnyNodeId[],
    dirtyNodes: new Set<AnyNodeId>(),
    collections: {},
    materials: {},
    installedPlugins: [],
    readOnly: false,
  })
  clearSceneHistory()
})

afterEach(() => {
  useScene.setState(previousState, true)
  clearSceneHistory()
})

test('an item bound to the floor slab goes back to its binding when only its position is written', () => {
  useScene.getState().updateNode(itemId, { position: [1.2, 0.05, 0.9] } as Partial<AnyNode>)
  expect(item().position).toEqual([0.5, 0.05, 0.5])
})

test('writing the binding with the position moves it and keeps it there', () => {
  useScene.getState().updateNode(itemId, {
    position: [1.2, 0.05, 0.9],
    surfaceBinding: bound(1.2, 0.9),
  } as Partial<AnyNode>)
  expect(item().position).toEqual([1.2, 0.05, 0.9])
})

test('a spin sticks when the binding carries it as the surface rotation', () => {
  useScene
    .getState()
    .updateNode(itemId, { rotation: [0, 0.5, 0], surfaceRotation: 0.5 } as Partial<AnyNode>)
  expect(item().rotation[1]).toBeCloseTo(0.5)
})

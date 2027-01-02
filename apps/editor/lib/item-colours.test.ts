import { expect, test } from 'bun:test'
import type { MaterialCatalogItem } from '@pascal-app/core'
import { partColours } from './item-colours'

const one = (id: string, category: string, surfaces = ['furniture'], metalness = 0) =>
  ({ id, label: id, category, surfaces, preset: { maps: {}, mapProperties: { metalness } } }) as unknown as MaterialCatalogItem
const LIST = [
  one('sage', 'colors', ['wall', 'furniture']),
  one('brass', 'colors', ['furniture'], 1),
  one('oak', 'wood'),
  one('marble', 'stone'),
  one('velvet', 'fabric'),
  one('wallpaper', 'wallpaper', ['wall']),
]
const ids = (list: MaterialCatalogItem[]) => list.map((item) => item.id)

test('each part is offered what suits it first, and nothing that is not for furniture', () => {
  const [fabric, doors, top] = partColours(['fabric', 'doors', 'worktop', 'fabric'], LIST)
  expect(ids(fabric!.suits)).toEqual(['velvet'])
  expect(ids(fabric!.others)).toEqual(['sage', 'brass', 'oak', 'marble'])
  expect(ids(doors!.suits)).toEqual(['sage', 'oak'])
  expect(ids(top!.suits)).toEqual(['marble', 'oak'])
})
test('a part the list does not know is offered everything, under its own name', () => {
  const [part] = partColours(['bed_frame'], LIST)
  expect(part!.label).toBe('Bed frame')
  expect(part!.suits).toHaveLength(5)
  expect(part!.others).toHaveLength(0)
})

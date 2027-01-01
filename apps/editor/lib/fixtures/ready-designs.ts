// Two worked examples of a ready-made design that remakes itself at any size. They are used by the tests and
// as the pattern to follow in the back office; the products, prices and sizes in them are stand-ins.

type Expression = string | number | { op: string; args: Expression[] }
const op = (name: string, ...args: Expression[]): Expression => ({ op: name, args })
const half = (value: Expression) => op('div', value, 2)

type Size = [min: number, usual: number, max: number]
const setting = (id: string, label: string, [min, usual, max]: Size) => ({
  id,
  label,
  min,
  default: usual,
  max,
  step: 0.01,
  unit: 'm',
})
const SIZE = (width: Size, height: Size) => [
  setting('width', 'Width', width),
  setting('height', 'Height', height),
]
const AGAINST_WALL = {
  mounting: { attachTo: 'wall-side', reference: 'wall' },
  surfaces: [
    {
      id: 'wall',
      label: 'Against the wall',
      position: [0, 0, 0],
      rotation: [-Math.PI / 2, 0, 0],
      size: [0.2, 0.2],
    },
  ],
}

// Slats stay 40 mm wide at close to 60 mm centres: a wider wall has more of them.
const slats = op('add', 1, op('round', op('div', op('sub', 'width', 0.04), 0.06)))
// Pascal repeats a part 64 times at most, so each repeat is a pair of slats.
const slatAt = (n: Expression) => [
  op(
    'add',
    op('sub', 0.02, half('width')),
    op('mul', n, op('div', op('sub', 'width', 0.04), op('sub', slats, 1))),
  ),
  half('height'),
  0.022,
]
const first = op('mul', 'index', 2)
const second = op('add', first, 1)
const tvWall = {
  version: 2,
  name: 'Slatted TV wall',
  description: 'Full height oak slats on a dark backing, with a floating unit in the middle.',
  ...AGAINST_WALL,
  parameters: SIZE([2, 3, 6], [2.1, 2.4, 3]),
  slots: [
    { id: 'backing', label: 'Backing', color: '#2b2926' },
    { id: 'slat', label: 'Slats', color: '#b58a5a' },
    { id: 'unit', label: 'Floating unit', color: '#3a3733' },
  ],
  parts: [
    {
      id: 'backing',
      label: 'Backing board',
      count: 1,
      shapes: [
        {
          id: 'board',
          primitive: 'box',
          slot: 'backing',
          size: ['width', 'height', 0.012],
          position: [0, half('height'), 0.006],
        },
      ],
    },
    {
      id: 'slats',
      label: 'Slat',
      count: op('ceil', half(slats)),
      shapes: [
        {
          id: 'slat',
          primitive: 'box',
          slot: 'slat',
          size: [0.04, 'height', 0.02],
          position: slatAt(first),
        },
        {
          id: 'slat_two',
          primitive: 'box',
          slot: 'slat',
          size: [0.04, 'height', 0.02],
          position: slatAt(second),
          // An odd slat at the end has no partner.
          when: op('max', 0, op('sub', slats, second)),
        },
      ],
    },
    {
      id: 'unit',
      label: 'Floating unit',
      count: 1,
      shapes: [
        {
          id: 'body',
          primitive: 'box',
          slot: 'unit',
          size: [1.8, 0.3, 0.35],
          position: [0, 0.45, 0.207],
        },
      ],
    },
  ],
  constraints: [],
}

// Doors are as many as keep each one at 500 mm or under.
const doors = op('ceil', op('div', 'width', 0.5))
const doorWidth = op('div', 'width', doors)
const eachDoor = op('add', op('sub', half(doorWidth), half('width')), op('mul', 'index', doorWidth))
const wardrobe = {
  version: 2,
  name: 'Fitted wardrobe',
  description: 'Wall to wall hinged wardrobe, 600 mm deep.',
  ...AGAINST_WALL,
  parameters: SIZE([1, 2.4, 5], [2, 2.4, 2.8]),
  slots: [
    { id: 'carcass', label: 'Carcass', color: '#e9e4da' },
    { id: 'door', label: 'Doors', color: '#d8d2c6' },
    { id: 'handle', label: 'Handles', color: '#8c7347' },
  ],
  parts: [
    {
      id: 'carcass',
      label: 'Carcass',
      count: 1,
      shapes: [
        {
          id: 'body',
          primitive: 'box',
          slot: 'carcass',
          size: ['width', 'height', 0.56],
          position: [0, half('height'), 0.28],
        },
      ],
    },
    {
      id: 'doors',
      label: 'Door',
      count: doors,
      shapes: [
        {
          id: 'leaf',
          primitive: 'box',
          slot: 'door',
          size: [op('sub', doorWidth, 0.004), op('sub', 'height', 0.1), 0.02],
          position: [eachDoor, op('add', half('height'), 0.03), 0.571],
        },
      ],
    },
    {
      id: 'handles',
      label: 'Handle',
      count: doors,
      shapes: [
        {
          id: 'bar',
          primitive: 'box',
          slot: 'handle',
          size: [0.012, 0.3, 0.02],
          position: [op('add', eachDoor, op('sub', half(doorWidth), 0.05)), 1.05, 0.59],
        },
      ],
    },
  ],
  constraints: [],
}

const offer = (salePence: number, unit: string, packQuantity = 1, vatIncluded = true) => ({
  salePence,
  currency: 'GBP',
  unit,
  packQuantity,
  vatIncluded,
})
const line = (variantId: string, rule: string, more: Record<string, unknown>) => ({
  name: variantId,
  variantId,
  packCode: null,
  rule,
  partId: null,
  shapeId: null,
  axes: null,
  quantity: 1,
  wastagePercent: 0,
  roundToWholePacks: true,
  ...more,
})

export const TV_WALL = {
  id: 'design-tv-wall',
  version: 1,
  code: 'slatted_tv_wall',
  name: 'Slatted TV wall',
  description: tvWall.description,
  category: 'feature_wall',
  roomTypes: ['living_room'],
  styles: ['warm_contemporary'],
  pictures: [] as { url: string; alt: string }[],
  limitsMm: {
    width: { min: 2000, max: 6000 },
    height: { min: 2100, max: 3000 },
    depth: { min: 20, max: 400 },
  },
  recipe: tvWall,
  allowedFinishes: [
    { partId: 'slats', slotId: 'slat', finishAssetIds: ['propertyos-oak', 'propertyos-walnut'] },
  ],
  materials: [
    line('board', 'part_area', {
      partId: 'backing',
      shapeId: 'board',
      axes: 'xy',
      quantityUnit: 'm2',
      wastagePercent: 10,
      offer: offer(3000, 'm2', 2.88),
    }),
    ...['slat', 'slat_two'].map((shapeId) =>
      line('slat', 'part_length', {
        partId: 'slats',
        shapeId,
        axes: 'y',
        quantityUnit: 'm',
        wastagePercent: 5,
        offer: offer(500, 'm', 2.4, false),
      }),
    ),
    line('unit', 'part_count', {
      partId: 'unit',
      quantityUnit: 'each',
      offer: offer(45000, 'each'),
    }),
  ],
  fitting: {
    minutes: 480,
    rate: { saleMinor: 4500, currency: 'GBP', unit: 'hour' },
    electricianNeeded: true,
    siteMeasureNeeded: true,
  },
}

export const WARDROBE = {
  ...TV_WALL,
  id: 'design-wardrobe',
  code: 'fitted_wardrobe',
  name: 'Fitted wardrobe',
  description: wardrobe.description,
  category: 'wardrobe',
  roomTypes: ['bedroom'],
  limitsMm: {
    width: { min: 1000, max: 5000 },
    height: { min: 2000, max: 2800 },
    depth: { min: 500, max: 650 },
  },
  recipe: wardrobe,
  allowedFinishes: [],
  materials: [
    line('door', 'part_count', {
      partId: 'doors',
      quantityUnit: 'each',
      offer: offer(12000, 'each'),
    }),
    line('carcass', 'part_length', {
      partId: 'carcass',
      shapeId: 'body',
      axes: 'x',
      quantityUnit: 'm',
      offer: null,
    }),
  ],
  fitting: { minutes: null, rate: null, electricianNeeded: null, siteMeasureNeeded: true },
}

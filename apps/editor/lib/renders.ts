/** A finished 3D room or photo, kept for the customer until they delete it. */
export type Render = {
  id: string
  /** Seconds since 1970. */
  made: number
  kind: 'walkthrough' | 'photo'
  sceneId: string
  thumb: boolean
  room: string
}

export const RENDER_ID =
  /^\d{9,11}\.(walkthrough|photo)\.[A-Za-z0-9_-]{1,128}\.[A-Za-z0-9_-]{8,64}$/
export const RENDER_FILES = ['page', 'picture', 'thumb'] as const

export const renderFile = (
  render: Pick<Render, 'id'>,
  file: (typeof RENDER_FILES)[number],
  options: { staff?: boolean; saveAs?: string } = {},
) => {
  const query = new URLSearchParams()
  if (options.staff) query.set('staff', '1')
  if (options.saveAs) query.set('save_as', options.saveAs)
  const text = query.toString()
  return `/api/renders/${render.id}/${file}${text ? `?${text}` : ''}`
}

export const renderDate = (render: Pick<Render, 'made'>) =>
  new Date(render.made * 1000).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

/** Letters, digits and spaces only, so the file opens everywhere. */
export const fileName = (...parts: string[]) =>
  parts
    .map((part) => part.replace(/[^\p{L}\p{N} _-]/gu, ' ').trim())
    .filter(Boolean)
    .join(' - ')
    .replace(/\s+/g, ' ')

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC[(crc ^ byte) & 255]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** Several pictures as one zip. They are already compressed, so they are only packed together. */
export function zip(files: { name: string; bytes: Uint8Array }[]): Blob {
  const parts: Uint8Array[] = []
  const directory: Uint8Array[] = []
  let offset = 0
  const record = (signature: number, fields: [number, 2 | 4][], name: Uint8Array) => {
    const out = new Uint8Array(4 + fields.reduce((sum, [, size]) => sum + size, 0) + name.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, signature, true)
    let at = 4
    for (const [value, size] of fields) {
      if (size === 2) view.setUint16(at, value, true)
      else view.setUint32(at, value, true)
      at += size
    }
    out.set(name, at)
    return out
  }
  // Names are UTF-8 (flag 0x800); every file carries the same plain date, 1 January 1980.
  for (const { name, bytes } of files) {
    const label = new TextEncoder().encode(name)
    const size = bytes.length
    const common: [number, 2 | 4][] = [
      [20, 2],
      [0x800, 2],
      [0, 2],
      [0, 2],
      [33, 2],
      [crc32(bytes), 4],
      [size, 4],
      [size, 4],
      [label.length, 2],
      [0, 2],
    ]
    const head = record(0x04034b50, common, label)
    directory.push(
      record(0x02014b50, [[20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]], label),
    )
    parts.push(head, bytes)
    offset += head.length + size
  }
  const directorySize = directory.reduce((sum, entry) => sum + entry.length, 0)
  const end = record(
    0x06054b50,
    [
      [0, 2],
      [0, 2],
      [files.length, 2],
      [files.length, 2],
      [directorySize, 4],
      [offset, 4],
      [0, 2],
    ],
    new Uint8Array(),
  )
  return new Blob([...parts, ...directory, end] as BlobPart[], { type: 'application/zip' })
}

import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileName, RENDER_ID, renderFile, zip } from './renders'

test('the zip opens with an ordinary unzip tool', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'renders-'))
  const files = [
    { name: 'Moh\u00e9 - Corner 1.jpg', bytes: new TextEncoder().encode('one') },
    { name: 'Room - Inside.jpg', bytes: new Uint8Array(70_000).fill(7) },
  ]
  writeFileSync(join(folder, 'all.zip'), Buffer.from(await zip(files).arrayBuffer()))
  const opened = Bun.spawnSync([
    'python3',
    '-I',
    '-c',
    'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2])',
    join(folder, 'all.zip'),
    folder,
  ])
  expect(opened.stderr.toString()).toBe('')
  for (const file of files)
    expect(new Uint8Array(readFileSync(join(folder, file.name)))).toEqual(file.bytes)
})

test('names and links', () => {
  expect(fileName('Kids / play "room"', 'Corner 1')).toBe('Kids play room - Corner 1')
  const id = '1800000000.walkthrough.room-1.jjjjjjjjjjjjjjjjjjjjjj'
  expect(RENDER_ID.test(id)).toBe(true)
  expect(RENDER_ID.test('../x')).toBe(false)
  expect(renderFile({ id }, 'page', { staff: true, saveAs: 'My room' })).toBe(
    `/api/renders/${id}/page?staff=1&save_as=My+room`,
  )
})

import { customerDataDir, customerPrincipal } from './decoratus-customer-auth'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { resolveDefaultDatabasePath } from '@pascal-app/mcp/storage'

export function thumbnailFile(id: string, request?: Request): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('Invalid scene id')
  const principal = request && customerPrincipal(request)
  return join(principal ? customerDataDir(principal) : dirname(resolveDefaultDatabasePath()), 'thumbnails', `${id}.webp`)
}

export async function writeSceneThumbnail(id: string, bytes: Uint8Array, request?: Request): Promise<void> {
  const file = thumbnailFile(id, request)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, bytes)
}

export async function readSceneThumbnail(id: string, request?: Request): Promise<Uint8Array | null> {
  try {
    return await readFile(thumbnailFile(id, request))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export async function sceneThumbnailUrl(id: string, request?: Request): Promise<string | null> {
  try {
    const { mtimeMs } = await stat(thumbnailFile(id, request))
    return `/api/scenes/${id}/thumbnail?t=${mtimeMs}`
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export async function deleteSceneThumbnail(id: string, request?: Request): Promise<void> {
  await rm(thumbnailFile(id, request), { force: true })
}

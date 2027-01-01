import { artworkReaders } from '@/lib/artwork-access'
import { artworkService, storageLink } from '@/lib/artwork-service'
import { artworkStoreFor } from '@/lib/artwork-store'
import { ARTWORK_ID, json, problem } from '../../reply'

export const dynamic = 'force-dynamic'
const PICTURE = /^(picture|preview-(mural|wallprint|tiles|mosaic))\.jpg$/
const FOR_PRODUCTION = new Set(['wall-print.jpg', 'mural-panels.zip', 'tiles.zip', 'mosaic.zip'])

/** Pictures for the artwork's owner and the back office; the files to print from for the back office only. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; file: string }> },
) {
  const { id, file } = await params
  const production = FOR_PRODUCTION.has(file)
  if (!ARTWORK_ID.test(id) || !(production || PICTURE.test(file)))
    return json({ error: 'Not found.' }, 404)
  try {
    for (const { workspace, staff } of artworkReaders(request)) {
      if (production && !staff) continue
      const store = await artworkStoreFor(workspace)
      if (!(await store.get(id))) continue
      const link = storageLink(await artworkService.fileUrl(workspace, id, file))
      if (!link) continue
      if (production) {
        await store.logAccess(`download ${file}`, id)
        // Too big to pass through this server: the browser fetches it from storage itself.
        return new Response(null, {
          status: 302,
          headers: { location: link.href, 'cache-control': 'no-store' },
        })
      }
      const picture = await fetch(link, {
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      })
      if (!(picture.ok && picture.body)) return json({ error: 'Not found.' }, 404)
      return new Response(picture.body, {
        // A finished artwork never changes, but it is private: only this browser may keep a copy.
        headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600' },
      })
    }
    return json({ error: 'Not found.' }, 404)
  } catch (error) {
    return problem(error)
  }
}

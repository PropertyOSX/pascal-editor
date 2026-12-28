import { designReaders } from '@/lib/design-access'
import { designService } from '@/lib/design-service'
import { designStoreFor } from '@/lib/design-store'
import { DESIGN_ID, json, problem } from '../../reply'

export const dynamic = 'force-dynamic'
const PICTURE = /^(picture|preview-(mural|wallprint|tiles|mosaic))\.jpg$/
const FOR_PRODUCTION = new Set(['wall-print.jpg', 'mural-panels.zip', 'tiles.zip', 'mosaic.zip'])

function storageLink(value: string | null) {
  const link = value ? new URL(value) : null
  const local = process.env.NODE_ENV === 'development' && link?.hostname === '127.0.0.1'
  return link && (local || (link.protocol === 'https:' && link.hostname.endsWith('.amazonaws.com')))
    ? link
    : null
}

/** Pictures for the design's owner and the back office; the files to print from for the back office only. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; file: string }> },
) {
  const { id, file } = await params
  const production = FOR_PRODUCTION.has(file)
  if (!DESIGN_ID.test(id) || !(production || PICTURE.test(file)))
    return json({ error: 'Not found.' }, 404)
  try {
    for (const { workspace, staff } of designReaders(request)) {
      if (production && !staff) continue
      const store = await designStoreFor(workspace)
      if (!(await store.get(id))) continue
      const link = storageLink(await designService.fileUrl(workspace, id, file))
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
        // A finished design never changes, but it is private: only this browser may keep a copy.
        headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600' },
      })
    }
    return json({ error: 'Not found.' }, 404)
  } catch (error) {
    return problem(error)
  }
}

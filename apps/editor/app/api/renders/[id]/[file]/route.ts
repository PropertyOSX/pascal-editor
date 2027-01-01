import { artworkReaders } from '@/lib/artwork-access'
import { storageLink } from '@/lib/artwork-service'
import { artworkStoreFor } from '@/lib/artwork-store'
import { customerPrincipal } from '@/lib/decoratus-customer-auth'
import { renderService } from '@/lib/render-service'
import { RENDER_FILES, RENDER_ID } from '@/lib/renders'
import { json, problem } from '../../../designs/reply'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string; file: string }> }
const MAX_THUMB = 150_000

/** One finished render, for the customer who made it and the back office. */
export async function GET(request: Request, { params }: Params) {
  const { id, file } = await params
  // Files are looked up in the reader's own folder only, so one customer can never name another's.
  const reader = artworkReaders(request)[0]
  if (!reader || !RENDER_ID.test(id) || !(RENDER_FILES as readonly string[]).includes(file))
    return json({ error: 'Not found.' }, 404)
  try {
    const saveAs = new URL(request.url).searchParams.get('save_as')
    const link = storageLink(await renderService.fileUrl(reader.workspace, id, file, saveAs))
    if (!link) return json({ error: 'Not found.' }, 404)
    if (reader.staff && file !== 'thumb')
      await (await artworkStoreFor(reader.workspace)).logAccess(`open ${file}`, id)
    // Rooms are too big to pass through this server: the browser loads them from storage itself.
    return new Response(null, {
      status: 302,
      headers: {
        location: link.href,
        'cache-control': file === 'thumb' ? 'private, max-age=200' : 'no-store',
      },
    })
  } catch (error) {
    return problem(error)
  }
}

/** The small picture for the list, taken by the customer's browser the first time a room is opened. */
export async function POST(request: Request, { params }: Params) {
  const { id, file } = await params
  const customer = customerPrincipal(request)
  if (!customer) return json({ error: 'Please sign in again.' }, 401)
  if (!RENDER_ID.test(id) || file !== 'thumb') return json({ error: 'Not found.' }, 404)
  try {
    const picture = Buffer.from(await request.arrayBuffer())
    if (picture.length === 0 || picture.length > MAX_THUMB)
      return json({ error: 'Bad request.' }, 400)
    await renderService.saveThumb(customer, id, picture.toString('base64'))
    return json({ saved: true })
  } catch (error) {
    return problem(error)
  }
}

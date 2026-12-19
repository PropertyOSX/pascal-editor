import { NextResponse } from 'next/server'
import { catalogueOrigin, fetchStudioCatalogue, type StudioCatalogue } from '@/lib/studio-catalogue'

export const dynamic = 'force-dynamic'

const FRESH_MS = 5 * 60_000
const WAIT_MS = 8_000
let cached: { at: number; value: StudioCatalogue } | null = null

// What the Cocoon back office has published for customers. Empty until STUDIO_CATALOGUE_ORIGIN is set,
// and empty (not an error) when Cocoon is unreachable, so the studio always opens.
export async function GET() {
  const origin = catalogueOrigin(process.env.STUDIO_CATALOGUE_ORIGIN)
  const empty: StudioCatalogue = { assets: [], materials: [] }
  if (!origin) return NextResponse.json(empty)
  if (cached && Date.now() - cached.at < FRESH_MS) return NextResponse.json(cached.value)
  try {
    const value = await fetchStudioCatalogue(origin, (url) =>
      fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(WAIT_MS) }),
    )
    cached = { at: Date.now(), value }
    return NextResponse.json(value)
  } catch {
    return NextResponse.json(cached?.value ?? empty)
  }
}

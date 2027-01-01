import {
  catalogueOrigin,
  EMPTY_CATALOGUE,
  fetchStudioCatalogue,
  type StudioCatalogue,
} from './studio-catalogue'

const FRESH_MS = 5 * 60_000
const WAIT_MS = 8_000
let cached: { at: number; value: StudioCatalogue } | null = null

/**
 * What Cocoon has published for customers, kept for five minutes. Empty until STUDIO_CATALOGUE_ORIGIN is set,
 * and the last good list (not an error) when Cocoon is unreachable, so the studio always opens.
 */
export async function publishedCatalogue(waitMs = WAIT_MS): Promise<StudioCatalogue> {
  const origin = catalogueOrigin(process.env.STUDIO_CATALOGUE_ORIGIN)
  if (!origin) return EMPTY_CATALOGUE
  if (cached && Date.now() - cached.at < FRESH_MS) return cached.value
  try {
    const value = await fetchStudioCatalogue(origin, (url) =>
      fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(waitMs) }),
    )
    cached = { at: Date.now(), value }
    return value
  } catch {
    return cached?.value ?? EMPTY_CATALOGUE
  }
}

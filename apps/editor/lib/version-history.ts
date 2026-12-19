import { z } from 'zod'

/**
 * Version history is on for everyone. Set `PROPERTYOS_VERSION_HISTORY=off` to switch off the
 * customer-facing list and restore (every save is still recorded by the scene store).
 */
export function versionHistoryEnabled(env: Record<string, string | undefined> = process.env) {
  return env.PROPERTYOS_VERSION_HISTORY?.trim().toLowerCase() !== 'off'
}

export const restoreInput = z.object({ version: z.number().int().positive() })

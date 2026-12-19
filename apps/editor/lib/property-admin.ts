import { z } from 'zod'

export const PROPERTY_ID = /^property-[a-f0-9-]{36}$/
/** What one login may keep: this many rooms in a property, this many properties. */
export const MAX_ROOMS_PER_PROPERTY = 10
export const MAX_PROPERTIES = 5

export const propertyName = z.string().trim().min(1).max(80)

/** Deleting asks for the word typed out; this is the same check the page uses. */
export const typedDelete = z.object({
  confirm: z.string().refine((text) => text.trim().toUpperCase() === 'DELETE'),
})

type SceneSummary = { projectId: string | null; createdAt: string; updatedAt: string }

export type PropertySummary = { id: string; name: string; rooms: number }

/**
 * The customer's properties, newest edit first. A property with no chosen name is called
 * "Property N" by the order its first room was created, so the label does not move around.
 */
export function propertySummaries(
  scenes: SceneSummary[],
  names: Record<string, string>,
): PropertySummary[] {
  const found = new Map<string, { first: string; last: string; rooms: number }>()
  for (const scene of scenes) {
    const id = scene.projectId
    if (!id || !PROPERTY_ID.test(id)) continue
    const entry = found.get(id) ?? { first: scene.createdAt, last: scene.updatedAt, rooms: 0 }
    if (scene.createdAt < entry.first) entry.first = scene.createdAt
    if (scene.updatedAt > entry.last) entry.last = scene.updatedAt
    entry.rooms += 1
    found.set(id, entry)
  }
  const byCreation = [...found.entries()].sort((a, b) => a[1].first.localeCompare(b[1].first))
  const defaults = new Map(byCreation.map(([id], index) => [id, `Property ${index + 1}`]))
  return [...found.entries()]
    .sort((a, b) => b[1].last.localeCompare(a[1].last))
    .map(([id, entry]) => ({ id, name: names[id] ?? defaults.get(id)!, rooms: entry.rooms }))
}

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { STUDIO_ORIGIN } from '@/lib/decoratus-handoff'
import { PROPERTY_ID, propertySummaries } from '@/lib/property-admin'
import { getSceneOperations } from '@/lib/scene-store-server'
import Dashboard from './dashboard'

export const dynamic = 'force-dynamic'
export default async function Customer({
  searchParams,
}: {
  searchParams: Promise<{ property?: string; new?: string; saved?: string }>
}) {
  const { property, new: creating, saved } = await searchParams
  const requested = property && PROPERTY_ID.test(property) ? property : undefined
  const operations = await getSceneOperations(
    new Request(STUDIO_ORIGIN, { headers: await headers() }),
  )
  const scenes = await operations.listScenes({ limit: 1000 })
  const names = operations.canNameProjects ? await operations.listProjectNames() : {}
  const properties = propertySummaries(scenes, names)
  // Signing in opens the customer's most recently edited property; "?new" is the create screen.
  if (!requested && !creating && properties[0]) redirect(`/customer?property=${properties[0].id}`)
  const current = properties.find((p) => p.id === requested)
  if (requested && !current) redirect('/customer')
  return (
    <Dashboard
      key={requested ?? 'new'}
      property={current}
      properties={properties}
      saved={Boolean(saved)}
      rooms={scenes
        .filter((scene) => scene.projectId === requested)
        .map(({ id, name, version, createdAt }) => ({ id, name, version, createdAt }))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))}
    />
  )
}

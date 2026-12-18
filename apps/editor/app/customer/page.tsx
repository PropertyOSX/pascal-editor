import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { STUDIO_ORIGIN } from '@/lib/decoratus-handoff'
import { getSceneOperations } from '@/lib/scene-store-server'
import Dashboard from './dashboard'

export const dynamic = 'force-dynamic'
export default async function Customer({
  searchParams,
}: {
  searchParams: Promise<{ property?: string }>
}) {
  const { property } = await searchParams
  const requested = property && /^property-[a-f0-9-]{36}$/.test(property) ? property : undefined
  const operations = await getSceneOperations(new Request(STUDIO_ORIGIN, { headers: await headers() }))
  if (!requested) {
    // Signing in opens the customer's most recently edited property instead of the create screen.
    const latest = (await operations.listScenes({ limit: 100 })).find(
      (scene) => scene.projectId && /^property-[a-f0-9-]{36}$/.test(scene.projectId),
    )
    if (latest?.projectId) redirect(`/customer?property=${latest.projectId}`)
  }
  const id = requested
  const scenes = id ? await operations.listScenes({ projectId: id, limit: 100 }) : []
  return (
    <Dashboard
      key={id}
      property={id}
      rooms={scenes
        .map(({ id, name, version, createdAt }) => ({ id, name, version, createdAt }))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))}
    />
  )
}

import { headers } from 'next/headers'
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
  const id = property && /^property-[a-f0-9-]{36}$/.test(property) ? property : undefined
  const scenes = id
    ? await (await getSceneOperations(new Request(STUDIO_ORIGIN, { headers: await headers() }))).listScenes({ projectId: id, limit: 100 })
    : []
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

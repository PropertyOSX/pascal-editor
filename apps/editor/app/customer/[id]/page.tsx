import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { SceneLoader } from '@/components/scene-loader'
import { roomInfo } from '@/lib/property-rooms'
import { STUDIO_ORIGIN } from '@/lib/decoratus-handoff'
import { getSceneOperations } from '@/lib/scene-store-server'
import { versionHistoryEnabled } from '@/lib/version-history'

export const dynamic = 'force-dynamic'
export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[a-z0-9-]{1,64}$/.test(id)) notFound()
  const scene = await (
    await getSceneOperations(new Request(STUDIO_ORIGIN, { headers: await headers() }))
  ).loadStoredScene(id)
  if (!scene?.projectId?.startsWith('property-')) notFound()
  const { graph, ...meta } = scene
  const site = graph.nodes[graph.rootNodeIds[0]!] as
    | { metadata?: { propertyRoom?: unknown } }
    | undefined
  const room = roomInfo.safeParse(site?.metadata?.propertyRoom)
  if (!room.success) notFound()
  return (
    <SceneLoader
      history={versionHistoryEnabled()}
      initialScene={graph}
      meta={meta}
      room={room.data}
    />
  )
}

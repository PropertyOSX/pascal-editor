import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { cataloguePrices } from '@/lib/catalogue-prices'
import { STUDIO_ORIGIN } from '@/lib/decoratus-handoff'
import { PROPERTY_ID, propertySummaries } from '@/lib/property-admin'
import { propertyCart, type RoomCart, roomCart } from '@/lib/property-cart'
import { roomInfo } from '@/lib/property-rooms'
import { getSceneOperations } from '@/lib/scene-store-server'
import { publishedCatalogue } from '@/lib/studio-catalogue-server'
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
  const propertyRooms = scenes
    .filter((scene) => scene.projectId === requested)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  // Cocoon being slow only means prices on request here; it never holds the page up for long.
  const prices = cataloguePrices(current ? await publishedCatalogue(2_500) : undefined)
  // A basket that cannot be read must not stop the page opening.
  const cart = current
    ? await Promise.all(
        propertyRooms.map(async (meta): Promise<RoomCart | null> => {
          try {
            const scene = await operations.loadStoredScene(meta.id)
            if (!scene) return null
            const site = scene.graph.nodes[scene.graph.rootNodeIds[0]!] as
              | { metadata?: { propertyRoom?: unknown } }
              | undefined
            const size = roomInfo.safeParse(site?.metadata?.propertyRoom)
            if (!size.success) return null
            return roomCart(
              { id: meta.id, name: meta.name },
              scene.graph.nodes as never,
              size.data,
              prices,
            )
          } catch (error) {
            console.error('Reading a room for the property basket failed', error)
            return null
          }
        }),
      ).then((rooms) => propertyCart(rooms.filter((room): room is RoomCart => room !== null)))
    : undefined
  return (
    <Dashboard
      cart={cart}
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

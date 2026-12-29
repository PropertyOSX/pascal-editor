'use client'
import { useState } from 'react'
import { ImportRoomButton } from '@/components/import-room'
import { PropertyCartButton } from '@/components/property-cart'
import { RenderGalleryButton } from '@/components/render-gallery'
import type { PropertySummary } from '@/lib/property-admin'
import { MAX_PROPERTIES, MAX_ROOMS_PER_PROPERTY } from '@/lib/property-admin'
import type { PropertyCart } from '@/lib/property-cart'
import { propertyInput } from '@/lib/property-rooms'
import './rooms.css'

type Room = { id: string; name: string; version: number; createdAt: string }
type Pending =
  | { kind: 'room'; id: string; name: string }
  | { kind: 'reset'; id: string; name: string }
  | { kind: 'property' }

function DeleteBox({
  warning,
  busy,
  onConfirm,
  onCancel,
}: {
  warning: string
  busy: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const [typed, setTyped] = useState('')
  return (
    <div className="confirmBox" role="alertdialog">
      <p>{warning}</p>
      <label>
        Type DELETE to confirm
        <input
          autoComplete="off"
          onChange={(e) => setTyped(e.target.value)}
          placeholder="DELETE"
          value={typed}
        />
      </label>
      <div className="confirmButtons">
        <button disabled={busy} onClick={onCancel} type="button">
          Cancel
        </button>
        <button
          className="danger"
          disabled={busy || typed.trim().toUpperCase() !== 'DELETE'}
          onClick={onConfirm}
          type="button"
        >
          {busy ? 'Deleting…' : 'Delete for good'}
        </button>
      </div>
    </div>
  )
}

export default function Dashboard({
  property,
  properties,
  rooms,
  saved,
  cart,
}: {
  cart?: PropertyCart
  property?: PropertySummary
  properties: PropertySummary[]
  rooms: Room[]
  saved?: boolean
}) {
  const [pending, setPending] = useState<Pending | null>(null)
  const [title, setTitle] = useState(property?.name ?? '')
  const [count, setCount] = useState('1')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const n = Number(count)
  const rows = Number.isInteger(n) && n > 0 && n <= 100 ? n : 0
  async function send(url: string, method: string, data: unknown, next?: string) {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      const result = await response.json()
      if (!response.ok)
        throw Error(
          response.status === 409
            ? 'Room changed. Refresh and try again.'
            : 'Could not save. Check the measurements and try again.',
        )
      location.assign(
        next ?? `/customer?property=${encodeURIComponent(property?.id ?? result.projectId)}`,
      )
    } catch (e) {
      setBusy(false)
      setError(e instanceof Error ? e.message : 'Unable to save.')
    }
  }
  async function act(url: string, method: string, data: unknown, then: string) {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      if (!response.ok)
        throw Error(
          response.status === 409
            ? 'Room changed. Refresh and try again.'
            : 'That did not work. Nothing was lost; try again.',
        )
      location.assign(then)
    } catch (e) {
      setBusy(false)
      setError(e instanceof Error ? e.message : 'That did not work.')
    }
  }
  const here = property ? `/customer?property=${encodeURIComponent(property.id)}` : '/customer'
  return (
    <main className="propertyRooms">
      <section>
        <small>PROPERTYOS{property ? ` / ${property.name.toUpperCase()}` : ''}</small>
        <form action="/api/auth/logout" method="post">
          <button type="submit">Return to sign-in</button>
        </form>
        {property && cart && <PropertyCartButton cart={cart} />}
        {property && <RenderGalleryButton />}
        {property ? (
          <form
            className="propertyTitle"
            onSubmit={(e) => {
              e.preventDefault()
              const name = title.trim()
              if (!name) return setError('Enter a property name.')
              void act(`/api/customer/properties/${property.id}`, 'PATCH', { name }, here)
            }}
          >
            <input
              aria-label="Property name"
              maxLength={80}
              onChange={(e) => setTitle(e.target.value)}
              value={title}
            />
            {title.trim() !== property.name && (
              <button disabled={busy} type="submit">
                Save name
              </button>
            )}
          </form>
        ) : (
          <h1>Set up your property</h1>
        )}
        {properties.length > 0 && (
          <label className="propertyPicker">
            Property
            <select
              onChange={(e) =>
                location.assign(
                  e.target.value === 'new'
                    ? '/customer?new=1'
                    : `/customer?property=${encodeURIComponent(e.target.value)}`,
                )
              }
              value={property?.id ?? 'new'}
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.rooms} {p.rooms === 1 ? 'room' : 'rooms'})
                </option>
              ))}
              {properties.length < MAX_PROPERTIES && <option value="new">+ New property</option>}
            </select>
          </label>
        )}
        {property ? (
          <>
            <p>
              Open a room to configure its design. Bookmark this page to return to your property.
            </p>
            <div className="roomCards">
              {rooms.map((room, index) => (
                <article key={room.id}>
                  <small>ROOM {index + 1}</small>
                  <h2>{room.name}</h2>
                  <a href={`/customer/${encodeURIComponent(room.id)}`}>Open room →</a>
                  <details>
                    <summary>Rename</summary>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        const name = String(new FormData(e.currentTarget).get('name')).trim()
                        if (!name) return setError('Enter a room name.')
                        void send(`/api/scenes/${room.id}`, 'PATCH', {
                          name,
                          expectedVersion: room.version,
                        })
                      }}
                    >
                      <input
                        aria-label={`Rename ${room.name}`}
                        name="name"
                        defaultValue={room.name}
                        maxLength={80}
                        required
                      />
                      <button disabled={busy} type="submit">
                        Save name
                      </button>
                    </form>
                  </details>
                  {pending && 'id' in pending && pending.id === room.id ? (
                    pending.kind === 'room' ? (
                      <DeleteBox
                        busy={busy}
                        onCancel={() => setPending(null)}
                        onConfirm={() =>
                          void act(
                            `/api/customer/rooms/${room.id}`,
                            'DELETE',
                            { confirm: 'DELETE' },
                            rooms.length > 1 ? here : '/customer',
                          )
                        }
                        warning={`Deleting ${room.name} removes it and all its saved versions for good.`}
                      />
                    ) : (
                      <div className="confirmBox" role="alertdialog">
                        <p>
                          Reset {room.name}? Everything placed in it and all paint and finishes are
                          removed. Walls, doors and windows stay. The earlier version stays in its
                          version history.
                        </p>
                        <div className="confirmButtons">
                          <button disabled={busy} onClick={() => setPending(null)} type="button">
                            Cancel
                          </button>
                          <button
                            disabled={busy}
                            onClick={() =>
                              void act(`/api/scenes/${room.id}/reset`, 'POST', {}, here)
                            }
                            type="button"
                          >
                            {busy ? 'Resetting…' : 'Reset room'}
                          </button>
                        </div>
                      </div>
                    )
                  ) : (
                    <div className="roomActions">
                      <button
                        className="plain"
                        disabled={busy}
                        onClick={() => setPending({ kind: 'reset', id: room.id, name: room.name })}
                        type="button"
                      >
                        Reset room
                      </button>
                      <button
                        className="plain"
                        disabled={busy}
                        onClick={() => setPending({ kind: 'room', id: room.id, name: room.name })}
                        type="button"
                      >
                        Delete room
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
            <ImportRoomButton
              full={
                rooms.length >= MAX_ROOMS_PER_PROPERTY
                  ? `This property has ${MAX_ROOMS_PER_PROPERTY} rooms, which is the most it can hold.`
                  : null
              }
              propertyId={property.id}
            />
            {!rooms.length && <p>No rooms found for this property.</p>}
            <p>
              {properties.length < MAX_PROPERTIES ? (
                <a href="/customer?new=1">Set up another property</a>
              ) : (
                'Property limit reached. Delete existing property to add new.'
              )}
            </p>
            {pending?.kind === 'property' ? (
              <DeleteBox
                busy={busy}
                onCancel={() => setPending(null)}
                onConfirm={() =>
                  void act(
                    `/api/customer/properties/${property.id}`,
                    'DELETE',
                    { confirm: 'DELETE' },
                    '/customer',
                  )
                }
                warning={`Deleting ${property.name} removes all ${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'} in it and every saved version for good.`}
              />
            ) : (
              <button
                className="plain"
                disabled={busy}
                onClick={() => setPending({ kind: 'property' })}
                type="button"
              >
                Delete this property
              </button>
            )}
          </>
        ) : (
          <>
            <p>Scanned the room with an iPhone? Import it, or type the sizes in below.</p>
            <ImportRoomButton
              full={properties.length >= MAX_PROPERTIES ? 'Property limit reached.' : null}
            />
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const data = new FormData(e.currentTarget)
                const another =
                  (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'another'
                const name = String(data.get('propertyName') ?? '').trim()
                const parsed = propertyInput.safeParse({
                  ...(name ? { name } : {}),
                  rooms: Array.from({ length: rows }, (_, i) => ({
                    width: Number(data.get(`width${i}`)),
                    length: Number(data.get(`length${i}`)),
                    height: Number(data.get(`height${i}`)),
                  })),
                })
                if (!parsed.success) return setError('Use positive measurements in metres.')
                void send(
                  '/api/customer',
                  'POST',
                  parsed.data,
                  another ? '/customer?new=1&saved=1' : undefined,
                )
              }}
            >
              {saved && (
                <p role="status">
                  Property saved. Add the next one below, or switch property from the list above.
                </p>
              )}
              <div className="roomCards">
                <label>
                  Property name
                  <input
                    autoComplete="off"
                    maxLength={80}
                    name="propertyName"
                    placeholder="e.g. Beach house"
                  />
                </label>
                <label>
                  Number of rooms
                  <input
                    type="number"
                    required
                    min="1"
                    max={MAX_ROOMS_PER_PROPERTY}
                    value={count}
                    onChange={(e) => setCount(e.target.value)}
                  />
                </label>
              </div>
              <p>
                Measure between the inside faces of the walls. You can name rooms later. For an
                L-shaped room, put its longest width and length here; add the missing corner,
                chimney breasts and alcoves inside the room, under Room shape and size.
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Room</th>
                    <th>Width (m)</th>
                    <th>Length (m)</th>
                    <th>Ceiling height (m)</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: rows }, (_, i) => (
                    <tr key={`room${i}`}>
                      <th scope="row">Room {i + 1}</th>
                      {['width', 'length', 'height'].map((k) => (
                        <td key={k}>
                          <input
                            aria-label={`Room ${i + 1} ${k === 'height' ? 'ceiling height' : k}`}
                            name={k + i}
                            type="number"
                            min="0"
                            required
                            step="any"
                            defaultValue={k === 'height' ? '2.5' : undefined}
                            placeholder="0.00"
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {properties.length >= MAX_PROPERTIES && (
                <p role="alert">Property limit reached. Delete existing property to add new.</p>
              )}
              <div className="confirmButtons">
                <button
                  type="submit"
                  value="create"
                  disabled={busy || !rows || properties.length >= MAX_PROPERTIES}
                >
                  {busy ? 'Creating rooms…' : 'Create property'}
                </button>
                <button
                  className="plain"
                  type="submit"
                  value="another"
                  disabled={busy || !rows || properties.length + 1 >= MAX_PROPERTIES}
                >
                  Add another property
                </button>
              </div>
            </form>
          </>
        )}
        <p role="alert">{error}</p>
      </section>
    </main>
  )
}

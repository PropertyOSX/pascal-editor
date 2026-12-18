'use client'
import { useState } from 'react'
import { propertyInput } from '@/lib/property-rooms'
import './rooms.css'

type Room = { id: string; name: string; version: number; createdAt: string }
export default function Dashboard({ property, rooms }: { property?: string; rooms: Room[] }) {
  const [count, setCount] = useState('1')
  const [height, setHeight] = useState('2.5')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const n = Number(count)
  const rows = Number.isInteger(n) && n > 0 && n <= 100 ? n : 0
  async function send(url: string, method: string, data: unknown) {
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
      location.assign(`/customer?property=${encodeURIComponent(property ?? result.projectId)}`)
    } catch (e) {
      setBusy(false)
      setError(e instanceof Error ? e.message : 'Unable to save.')
    }
  }
  return (
    <main className="propertyRooms">
      <section>
        <small>PROPERTYOS / MY PROPERTY</small>
        <form action="/api/auth/logout" method="post"><button type="submit">Return to sign-in</button></form>
        <h1>{property ? 'Your rooms' : 'Set up your property'}</h1>
        {property ? (
          <>
            <p>Open a room to configure its design. Bookmark this page to return to your property.</p>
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
                </article>
              ))}
            </div>
            {!rooms.length && <p>No rooms found for this property.</p>}
            <a href="/customer">Set up another property</a>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              const parsed = propertyInput.safeParse({
                height: Number(height),
                rooms: Array.from({ length: rows }, (_, i) => ({
                  width: Number(data.get(`width${i}`)),
                  length: Number(data.get(`length${i}`)),
                })),
              })
              if (!parsed.success) return setError('Use positive measurements in metres.')
              void send('/api/customer', 'POST', parsed.data)
            }}
          >
            <div className="roomCards">
              <label>
                Number of rooms
                <input
                  type="number"
                  required
                  min="1"
                  max="100"
                  value={count}
                  onChange={(e) => setCount(e.target.value)}
                />
              </label>
              <label>
                Ceiling height (m)
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={height}
                  onChange={(e) => setHeight(e.target.value)}
                />
              </label>
            </div>
            <p>Measure between the inside faces of the walls. You can name rooms later.</p>
            <table>
              <thead>
                <tr>
                  <th>Room</th>
                  <th>Width (m)</th>
                  <th>Length (m)</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: rows }, (_, i) => (
                  <tr key={`room${i}`}>
                    <th scope="row">Room {i + 1}</th>
                    {['width', 'length'].map((k) => (
                      <td key={k}>
                        <input
                          aria-label={`Room ${i + 1} ${k}`}
                          name={k + i}
                          type="number"
                          min="0"
                          required
                          step="any"
                          placeholder="0.00"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="submit" disabled={busy || !rows}>
              {busy ? 'Creating rooms…' : 'Create property'}
            </button>
          </form>
        )}
        <p role="alert">{error}</p>
      </section>
    </main>
  )
}

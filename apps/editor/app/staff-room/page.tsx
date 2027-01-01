'use client'

import { type ComponentProps, useEffect, useRef, useState } from 'react'
import { SceneLoader } from '@/components/scene-loader'
import { refresh } from '@/lib/use-published-catalogue'

const openArtworks = (token: string) =>
  fetch('/api/designs/staff', {
    method: 'POST',
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    headers: { Authorization: 'Room ' + token },
  }).catch(() => undefined)

export default function StaffRoom() {
  const grant = useRef('')
  const [scene, setScene] = useState<ComponentProps<typeof SceneLoader>>()
  const [attempt, retry] = useState(0)
  const [message, setMessage] = useState('Opening customer room…')
  useEffect(() => {
    grant.current ||= window.location.hash.slice(1)
    window.history.replaceState(window.history.state, '', '/staff-room')
    const controller = new AbortController()
    async function load() {
      const token = grant.current
      if (!token) throw Error()
      const response = await fetch('/api/staff-room', {
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        headers: { Authorization: 'Room ' + token },
        signal: controller.signal,
      })
      if (!response.ok) throw Error()
      const data = await response.json()
      // The customer's own artworks on the walls load as plain pictures; this lets this browser see them.
      await openArtworks(token)
      await refresh(token)
      if (!controller.signal.aborted) setScene({ ...data, staffToken: token })
    }
    // That permission lasts an hour; renew it while the room stays open.
    const renew = setInterval(() => void openArtworks(grant.current), 30 * 60_000)
    void load().catch(() => {
      if (!controller.signal.aborted)
        setMessage('Unable to open this room. Reopen it from the Cocoon project.')
    })
    return () => {
      clearInterval(renew)
      controller.abort()
    }
  }, [attempt])
  if (!scene)
    return (
      <main className="grid h-screen place-items-center" role="status">
        {message}
      </main>
    )
  return (
    <SceneLoader
      {...scene}
      reloadStaffRoom={() => {
        setScene(undefined)
        retry((n) => n + 1)
      }}
    />
  )
}

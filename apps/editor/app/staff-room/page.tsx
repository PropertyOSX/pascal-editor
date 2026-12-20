'use client'

import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { SceneLoader } from '@/components/scene-loader'
import { refresh } from '@/lib/use-published-catalogue'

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
        credentials: 'omit', redirect: 'error', cache: 'no-store',
        headers: { Authorization: 'Room ' + token }, signal: controller.signal,
      })
      if (!response.ok) throw Error()
      const data = await response.json()
      await refresh(token)
      if (!controller.signal.aborted) setScene({ ...data, staffToken: token })
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setMessage('Unable to open this room. Reopen it from the Cocoon project.')
    })
    return () => controller.abort()
  }, [attempt])
  if (!scene) return <main className="grid h-screen place-items-center" role="status">{message}</main>
  return <SceneLoader {...scene} reloadStaffRoom={() => { setScene(undefined); retry(n => n + 1) }} />
}

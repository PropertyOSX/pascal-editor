'use client'

import { useViewer } from '@pascal-app/viewer'

/** Turns off the bounced light and reflections the live view adds when it holds still. */
export function RoomLightButton() {
  const on = useViewer((state) => state.stillLight)
  const setOn = useViewer((state) => state.setStillLight)
  return (
    <button
      aria-pressed={on}
      className="rounded px-2 py-1 text-xs font-medium hover:bg-black/5"
      onClick={() => setOn(!on)}
      title="Realistic light and reflections when the view is still. Turn off if the studio feels slow."
      type="button"
    >
      {on ? 'Room light: on' : 'Room light: off'}
    </button>
  )
}

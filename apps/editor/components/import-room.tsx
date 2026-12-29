'use client'

import { useEffect, useRef, useState } from 'react'
import { Plan } from '@/components/room-plan'
import { roomFromScan, ScanError, type ScannedRoom } from '@/lib/room-scan'
import { roomOutline } from '@/lib/room-shape'
import { readScan, SCAN_TYPES } from '@/lib/scan-file'

const KINDS = { door: 'Door', window: 'Window', opening: 'Open doorway' } as const

/** Makes a room from an iPhone scan: in the property given, or in a new one. */
export function ImportRoomButton({
  propertyId,
  full,
}: {
  propertyId?: string
  full: string | null
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        className="importOpen"
        disabled={Boolean(full)}
        onClick={() => setOpen(true)}
        type="button"
      >
        Import room
      </button>
      {full && <p>{full}</p>}
      {open && <ImportRoom onClose={() => setOpen(false)} propertyId={propertyId} />}
    </>
  )
}

function ImportRoom({ propertyId, onClose }: { propertyId?: string; onClose: () => void }) {
  const [scan, setScan] = useState<ScannedRoom | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<'reading' | 'saving' | null>(null)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])

  async function choose(file: File | undefined) {
    if (!file) return
    setBusy('reading')
    setError('')
    setScan(null)
    try {
      setScan(roomFromScan(await readScan(file)))
    } catch (problem) {
      if (!(problem instanceof ScanError)) console.error('Importing a scan failed', problem)
      setError(
        problem instanceof ScanError
          ? problem.message
          : 'This scan could not be read. Scan the room again, or type its sizes in instead.',
      )
    }
    setBusy(null)
  }

  async function create() {
    if (!scan) return
    setBusy('saving')
    setError('')
    const room = {
      ...scan.room,
      fittings: scan.fittings,
      ...(name.trim() ? { name: name.trim() } : {}),
    }
    try {
      const response = await fetch(
        propertyId ? `/api/customer/properties/${propertyId}/rooms` : '/api/customer',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(propertyId ? room : { rooms: [room] }),
        },
      )
      if (!response.ok)
        throw Error(
          response.status === 409
            ? 'There is no space for another one. Delete one you no longer need first.'
            : 'The room could not be saved. Try again.',
        )
      const { projectId } = await response.json()
      location.assign(`/customer?property=${encodeURIComponent(projectId)}`)
    } catch (problem) {
      setBusy(null)
      setError(problem instanceof Error ? problem.message : 'The room could not be saved.')
    }
  }

  const faces = scan ? roomOutline(scan.room).faces : []
  return (
    <dialog
      aria-label="Import room"
      className="cartDialog importRoom"
      onClose={onClose}
      ref={dialog}
    >
      <div className="cartHead">
        <h3>Import room</h3>
        <button className="plain" onClick={onClose} type="button">
          Close
        </button>
      </div>
      <div className="cartBody">
        {!scan && (
          <>
            <p>
              Scan one room with an iPhone Pro or iPad Pro, using any app that makes a room plan
              with LiDAR. Go all the way round the walls, then save or export the scan as USDZ or
              JSON and choose that file here.
            </p>
            <p>The file stays on this device. Only the sizes of the room are saved.</p>
          </>
        )}
        {scan && (
          <>
            <Plan dims={scan.room} fittings={scan.fittings} />
            {scan.fittings.length > 0 && (
              <p className="importKey">Windows are blue, doors are orange.</p>
            )}
            <p>
              {scan.room.width.toFixed(2)} m wide, {scan.room.length.toFixed(2)} m long, ceiling{' '}
              {scan.room.height.toFixed(2)} m. A scan can be a few centimetres out, so measure
              before you order anything. You can correct the sizes inside the room, under Room shape
              and size.
            </p>
            {scan.notes.length > 0 && (
              <ul className="importNotes">
                {scan.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
            {scan.fittings.map((one, i) => {
              const what = `${KINDS[one.kind]} on ${faces.find(({ key }) => key === one.face)?.name}`
              return (
                <div className="cartRow" key={`${one.face}-${one.from}-${one.sill}`}>
                  <span>
                    {what}
                    <small>
                      {Math.round(one.width * 100)} × {Math.round(one.height * 100)} cm
                      {one.sill > 0 && `, ${Math.round(one.sill * 100)} cm up from the floor`}
                    </small>
                  </span>
                  <button
                    aria-label={`Leave out ${what}`}
                    className="plain"
                    onClick={() =>
                      setScan({ ...scan, fittings: scan.fittings.filter((_, k) => k !== i) })
                    }
                    type="button"
                  >
                    Leave out
                  </button>
                </div>
              )
            })}
            <label>
              Room name
              <input
                autoComplete="off"
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Kitchen"
                value={name}
              />
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="confirmButtons">
        {scan && (
          <button disabled={busy !== null} onClick={() => void create()} type="button">
            {busy === 'saving' ? 'Making the room…' : 'Make this room'}
          </button>
        )}
        <label className={`filePick${scan ? ' plain' : ''}`}>
          {busy === 'reading'
            ? 'Reading the scan…'
            : scan
              ? 'Choose another file'
              : 'Choose a scan'}
          <input
            accept={SCAN_TYPES}
            disabled={busy !== null}
            onChange={(event) => {
              void choose(event.target.files?.[0])
              event.target.value = ''
            }}
            type="file"
          />
        </label>
      </div>
    </dialog>
  )
}

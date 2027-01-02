'use client'

import { useEffect, useState } from 'react'
import { priceText, totalText } from '@/lib/basket'
import type { PropertyCart } from '@/lib/property-cart'

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/** The property's master cart: a summary that opens into a room-by-room breakdown. */
export function PropertyCartButton({ cart }: { cart: PropertyCart }) {
  const [open, setOpen] = useState(false)
  const lines = cart.rooms.flatMap((room) => [...room.items, ...room.services])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  return (
    <>
      <button
        aria-haspopup="dialog"
        className="cartSummary"
        onClick={() => setOpen(true)}
        type="button"
      >
        Property basket · {plural(cart.rooms.length, 'room')} · {plural(cart.itemCount, 'item')} ·{' '}
        {plural(cart.serviceCount, 'service')} · {totalText(lines)}
      </button>
      {open && (
        <div className="cartBackdrop" onClick={() => setOpen(false)} role="presentation">
          <div
            aria-label="Property basket"
            aria-modal="true"
            className="cartDialog"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <div className="cartHead">
              <h3>Property basket</h3>
              <button
                aria-label="Close basket"
                className="plain"
                onClick={() => setOpen(false)}
                type="button"
              >
                Close
              </button>
            </div>
            <div className="cartBody">
              {cart.rooms.map((room) => (
                <section key={room.id}>
                  <div className="cartRow cartRoomTitle">
                    <h4>{room.name}</h4>
                    <span>{totalText([...room.items, ...room.services])}</span>
                  </div>
                  <div className="cartRow cartTier">
                    <strong>Items</strong>
                    <span>{totalText(room.items)}</span>
                  </div>
                  {room.items.length ? (
                    room.items.map((line) => (
                      <div className="cartRow" key={line.id}>
                        <span>
                          {line.name}
                          <small>{line.includes}</small>
                        </span>
                        <span>{priceText(line.pence)}</span>
                      </div>
                    ))
                  ) : (
                    <p className="cartNone">Nothing in this room yet.</p>
                  )}
                  <div className="cartRow cartTier">
                    <strong>Services</strong>
                    <span>{totalText(room.services)}</span>
                  </div>
                  {room.services.length ? (
                    room.services.map((line) => (
                      <div className="cartRow" key={line.id}>
                        <span>
                          {line.name} ({Math.round(line.area * 10) / 10} m²)
                        </span>
                        <span>{priceText(line.pence)}</span>
                      </div>
                    ))
                  ) : (
                    <p className="cartNone">No paint or finishes applied yet.</p>
                  )}
                </section>
              ))}
            </div>
            <div className="cartFoot">
              <small>All prices are supply and fit. Shows each room as last saved.</small>
              <div className="cartRow cartGrand">
                <span>Total</span>
                <span>{totalText(lines)}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

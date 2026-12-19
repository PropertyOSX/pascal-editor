import { describe, expect, test } from 'bun:test'
import { createDockAutoCollapse } from './dock-auto-collapse'

function clock() {
  const pending: { run: () => void; at: number; live: boolean }[] = []
  let now = 0
  return {
    schedule: (run: () => void, delayMs: number) => {
      const entry = { run, at: now + delayMs, live: true }
      pending.push(entry)
      return () => {
        entry.live = false
      }
    },
    advance(ms: number) {
      now += ms
      for (const entry of pending.slice()) {
        if (entry.live && entry.at <= now) {
          entry.live = false
          entry.run()
        }
      }
    },
  }
}

describe('a floating dock folding away', () => {
  test('stays open while the pointer is on it, and folds a few seconds after it leaves', () => {
    const time = clock()
    let collapsed = 0
    const dock = createDockAutoCollapse({
      delayMs: 3000,
      isBusy: () => false,
      collapse: () => collapsed++,
      schedule: time.schedule,
    })
    dock.setHovered(true)
    dock.setOpen(true)
    time.advance(10_000)
    expect(collapsed).toBe(0)
    dock.setHovered(false)
    time.advance(2999)
    expect(collapsed).toBe(0)
    time.advance(1)
    expect(collapsed).toBe(1)
  })

  test('coming back before the time is up keeps it open', () => {
    const time = clock()
    let collapsed = 0
    const dock = createDockAutoCollapse({
      delayMs: 3000,
      isBusy: () => false,
      collapse: () => collapsed++,
      schedule: time.schedule,
    })
    dock.setOpen(true)
    dock.setHovered(true)
    dock.setHovered(false)
    time.advance(2000)
    dock.setHovered(true)
    time.advance(5000)
    expect(collapsed).toBe(0)
  })

  test('opened with the pointer elsewhere, it folds after the delay', () => {
    const time = clock()
    let collapsed = 0
    const dock = createDockAutoCollapse({
      delayMs: 3000,
      isBusy: () => false,
      collapse: () => collapsed++,
      schedule: time.schedule,
    })
    dock.setOpen(true)
    time.advance(3000)
    expect(collapsed).toBe(1)
  })

  test('waits while something keeps it busy, then folds once that is done', () => {
    const time = clock()
    let collapsed = 0
    let busy = true
    const dock = createDockAutoCollapse({
      delayMs: 3000,
      isBusy: () => busy,
      collapse: () => collapsed++,
      schedule: time.schedule,
    })
    dock.setOpen(true)
    time.advance(3000)
    time.advance(3000)
    expect(collapsed).toBe(0)
    busy = false
    time.advance(3000)
    expect(collapsed).toBe(1)
  })

  test('closed, it never folds again, and disposing cancels a pending fold', () => {
    const time = clock()
    let collapsed = 0
    const dock = createDockAutoCollapse({
      delayMs: 3000,
      isBusy: () => false,
      collapse: () => collapsed++,
      schedule: time.schedule,
    })
    dock.setOpen(true)
    dock.setOpen(false)
    time.advance(10_000)
    expect(collapsed).toBe(0)
    dock.setOpen(true)
    dock.dispose()
    time.advance(10_000)
    expect(collapsed).toBe(0)
  })
})

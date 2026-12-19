/**
 * When a floating dock folds itself away: a while after it opened or the pointer left it, unless
 * the pointer is back on it or the person is in the middle of something (a menu open, a field
 * being typed in). Timers are injected so the rule is testable without a clock.
 */
export interface DockAutoCollapse {
  setOpen(open: boolean): void
  setHovered(hovered: boolean): void
  dispose(): void
}

type Schedule = (callback: () => void, delayMs: number) => () => void

const browserSchedule: Schedule = (callback, delayMs) => {
  const id = setTimeout(callback, delayMs)
  return () => clearTimeout(id)
}

export function createDockAutoCollapse({
  delayMs,
  isBusy,
  collapse,
  schedule = browserSchedule,
}: {
  delayMs: number
  /** True while something keeps the dock needed (an open menu or dialog, a focused field). */
  isBusy: () => boolean
  collapse: () => void
  schedule?: Schedule
}): DockAutoCollapse {
  let open = false
  let hovered = false
  let cancel: (() => void) | null = null

  const disarm = () => {
    cancel?.()
    cancel = null
  }

  const arm = () => {
    disarm()
    if (!open || hovered) return
    cancel = schedule(() => {
      cancel = null
      if (!open || hovered) return
      if (isBusy()) arm()
      else collapse()
    }, delayMs)
  }

  return {
    setOpen(next) {
      open = next
      arm()
    },
    setHovered(next) {
      hovered = next
      arm()
    },
    dispose: disarm,
  }
}

import { MAIN_BRANCH_POLL_MS } from "../panes/sidebar/view-core"

type Listener = () => void

const listeners = new Set<Listener>()
let tickCount = 0
let timer: ReturnType<typeof setInterval> | null = null

function tick(): void {
  tickCount++
  for (const listener of listeners) {
    try {
      listener()
    } catch {}
  }
}

export function sidebarPollClockSnapshot(): number {
  return tickCount
}

export function subscribeSidebarPollClock(listener: Listener): () => void {
  listeners.add(listener)
  if (timer === null) {
    timer = setInterval(tick, MAIN_BRANCH_POLL_MS)
    timer.unref?.()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer)
      timer = null
    }
  }
}

import { SPINNER_FRAME_MS, SPINNER_TICK_CYCLE } from "../panes/sidebar/row-view"

type Listener = () => void

const listeners = new Set<Listener>()
let frame = 0
let timer: ReturnType<typeof setInterval> | null = null

function tick(): void {
  frame = (frame + 1) % SPINNER_TICK_CYCLE
  for (const listener of listeners) {
    try {
      listener()
    } catch {}
  }
}

export function spinnerFrameSnapshot(): number {
  return frame
}

export function subscribeSpinnerFrame(listener: Listener): () => void {
  listeners.add(listener)
  if (timer === null) {
    timer = setInterval(tick, SPINNER_FRAME_MS)
    timer.unref?.()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer)
      timer = null
      frame = 0
    }
  }
}

export function spinnerTimerRunning(): boolean {
  return timer !== null
}

import type { GhosttyTerminal } from "../../ghostty/terminal.ts"

export interface Reveal {
  readonly done: boolean
  painted(drawn: boolean): void
  retry(): void
}

export function createReveal(
  gterm: GhosttyTerminal,
  el: HTMLElement,
  onPainted: () => void,
  gone: () => boolean,
): Reveal {
  let done = false
  let waiting = false
  const painted = (drawn: boolean): void => {
    if (done || gone()) return
    if (el.dataset) el.dataset.termPainted = "1"
    if (!drawn) {
      onPainted()
      return
    }
    void gterm
      .readViewport()
      .then(({ viewportRows }) => {
        waiting = !viewportRows.some((row) => row.text.trim())
        if (gone() || waiting || done) return
        done = true
        requestAnimationFrame(() => {
          if (gone()) return
          if (el.dataset) el.dataset.termReady = "1"
          onPainted()
        })
      })
      .catch(() => painted(false))
  }
  return {
    get done() {
      return done
    },
    painted,
    retry: () => {
      if (waiting) painted(true)
    },
  }
}

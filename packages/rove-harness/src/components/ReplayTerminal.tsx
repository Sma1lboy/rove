import type { Terminal } from "@xterm/xterm"
import { useEffect, useRef } from "react"
import {
  type Cast,
  type CastMarker,
  castDuration,
  castMarkers,
  parseCast,
  planSeek,
} from "../lib/cast.ts"
import {
  loadTerminalFont,
  openHarnessTerminal,
} from "../lib/harness-terminal.ts"
import type { TerminalRendererMode } from "../lib/terminal-renderer.ts"

export type ReplayControl = {
  load(text: string): Promise<{ duration: number; markers: CastMarker[] }>
  seek(t: number): Promise<boolean>
}

declare global {
  interface Window {
    __replay?: ReplayControl
  }
}

function painted(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>()
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  return promise
}

export function ReplayTerminal({
  renderer,
  transparent,
  hostBackground,
  scale = 1,
}: {
  renderer: TerminalRendererMode
  transparent: boolean
  hostBackground?: string
  scale?: number
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    let disposed = false
    let term: Terminal | null = null

    void (async () => {
      await loadTerminalFont()
      if (disposed) return
      const t = openHarnessTerminal(el, {
        renderer,
        transparent,
        hostBackground,
        cursorBlink: false,
        fontScale: scale,
      })
      term = t
      let cast: Cast | null = null
      let cursor = 0
      const rewind = (c: Cast): void => {
        t.reset()
        t.resize(c.cols, c.rows)
      }
      window.__replay = {
        async load(text) {
          cast = parseCast(text)
          cursor = 0
          rewind(cast)
          await painted()
          return { duration: castDuration(cast), markers: castMarkers(cast) }
        },
        async seek(time) {
          if (!cast) throw new Error("__replay.seek before load")
          const plan = planSeek(cast, cursor, time)
          if (plan.reset) rewind(cast)
          for (const step of plan.steps) {
            if (step.kind === "resize") {
              t.resize(step.cols, step.rows)
              continue
            }
            const { promise, resolve } = Promise.withResolvers<void>()
            t.write(step.data, resolve)
            await promise
          }
          cursor = plan.cursor
          const changed = plan.reset || plan.steps.length > 0
          if (changed) await painted()
          return changed
        },
      }
      el.dataset.replayReady = "true"
    })()

    return () => {
      disposed = true
      delete window.__replay
      term?.dispose()
    }
  }, [renderer, transparent, hostBackground, scale])

  return (
    <div
      ref={ref}
      data-testid="opentui-terminal"
      className="h-full w-full overflow-hidden"
    />
  )
}

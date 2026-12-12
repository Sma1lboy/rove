import type { BridgeClient } from "../bridge.ts"

export async function nudgeReplay(
  client: BridgeClient,
  stream: string,
  geometry: () => { cols: number; rows: number } | null,
) {
  const initial = geometry()
  if (!initial || initial.rows <= 2) return
  await client.request("term.resize", { stream, cols: initial.cols, rows: initial.rows - 1 })
  await new Promise((ok) => setTimeout(ok, 60))
  const current = geometry()
  if (current) await client.request("term.resize", { stream, cols: current.cols, rows: current.rows })
}

export function replayFrame(show: () => void) {
  let parsed = false
  let resized = false
  let live = false
  let painted = false
  let done = false
  let cap: ReturnType<typeof setTimeout> | undefined
  const dispose = () => {
    done = true
    clearTimeout(cap)
  }
  const reveal = () => {
    if (done || !parsed) return
    dispose()
    show()
  }
  return {
    parsed() {
      parsed = true
      if (painted) reveal()
      else if (!done) cap = setTimeout(reveal, 500)
    },
    resized() {
      resized = true
    },
    live() {
      live = resized
    },
    rendered() {
      if (!live) return
      painted = true
      reveal()
    },
    dispose,
  }
}

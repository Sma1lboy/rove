import { useEffect, useRef, useState } from "react"
import type { BridgeClient } from "../../bridge.ts"
import { type PortHome, askedOf } from "./port-home.ts"

const ASK_AGAIN_MS = 3_000

export interface PortView {
  readonly state: "open" | "closed" | "denied" | "barred" | "old" | "away"
  readonly missed: number
  readonly seen: string
}

export interface PortTrouble {
  readonly state: Exclude<PortView["state"], "open">
  readonly covers: boolean
}

export function troubleOf(view: PortView | null, missedWhenOpen: number | null): PortTrouble | null {
  if (!view || view.state === "open") return null
  return { state: view.state, covers: missedWhenOpen === null || view.missed > missedWhenOpen }
}

export function usePortState(
  client: BridgeClient,
  home: PortHome | undefined,
  port: number | null,
  enabled: boolean,
): PortTrouble | null {
  const [view, setView] = useState<PortView | null>(null)
  const missedWhenOpen = useRef<number | null>(null)
  const { taskId, machine } = home ?? {}
  useEffect(() => {
    setView(null)
    missedWhenOpen.current = null
    if (!enabled || port === null || !taskId || !machine) return
    let live = true
    let timer = 0
    const ask = (seen?: string) => {
      const asked = askedOf({ taskId, machine, label: machine })
      client.request<PortView>("browser.portState", { port, ...asked, ...(seen ? { seen } : {}) }).then(
        (next) => {
          if (!live) return
          if (next.state === "open") missedWhenOpen.current = next.missed
          setView((was) => (was?.seen === next.seen ? was : next))
          ask(next.seen)
        },
        () => {
          if (live) timer = window.setTimeout(() => ask(), ASK_AGAIN_MS)
        },
      )
    }
    ask()
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [client, taskId, machine, port, enabled])
  return troubleOf(view, missedWhenOpen.current)
}

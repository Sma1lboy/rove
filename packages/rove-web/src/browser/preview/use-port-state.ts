import type { Site } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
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
  site: Site | null,
  enabled: boolean,
): PortTrouble | null {
  const [view, setView] = useState<PortView | null>(null)
  const missedWhenOpen = useRef<number | null>(null)
  const asked = home && site && enabled ? JSON.stringify(askedOf(site, home)) : null
  useEffect(() => {
    setView(null)
    missedWhenOpen.current = null
    if (asked === null) return
    const at = JSON.parse(asked) as object
    let live = true
    let timer = 0
    const ask = (seen?: string) => {
      client.request<PortView>("browser.portState", { ...at, ...(seen ? { seen } : {}) }).then(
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
  }, [client, asked])
  return troubleOf(view, missedWhenOpen.current)
}

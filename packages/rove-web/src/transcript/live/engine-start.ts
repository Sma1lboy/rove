import { useEffect, useState } from "react"
import type { TabRow } from "rove-bridge/protocol"

export interface ScreenSays {
  readonly startedOver?: boolean
  readonly waits?: "signIn" | "setup"
  readonly asks?: "trust"
  readonly said?: boolean
}

export const START_MS = 10_000
const began = new Map<string, number>()

type EngineTab = Pick<TabRow, "alive" | "engineAlive" | "exit">

export function engineStarting(key: string, tab: EngineTab | undefined, now = Date.now()): boolean {
  const failure = tab?.exit?.failure
  const failed = failure !== undefined && (tab?.alive !== false || failure.cause !== "stopped")
  if (!tab || tab.engineAlive !== false || failed) {
    began.delete(key)
    return false
  }
  const at = began.get(key)
  if (at !== undefined) return now - at < START_MS
  if (tab.alive !== false) return false
  began.set(key, now)
  return true
}

export function useEngineStarting(key: string, tab: EngineTab | undefined): boolean {
  const [, look] = useState(0)
  const starting = engineStarting(key, tab)
  useEffect(() => {
    if (!starting) return
    const left = START_MS - (Date.now() - (began.get(key) ?? 0))
    const timer = setTimeout(() => look((n) => n + 1), Math.max(0, left) + 1)
    return () => clearTimeout(timer)
  }, [starting, key])
  return starting
}

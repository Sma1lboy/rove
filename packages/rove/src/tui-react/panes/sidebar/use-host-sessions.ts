import { useEffect, useRef, useState } from "react"
import { getSharedPtyClient } from "../../../tui/panes/terminal/pty-hosted-client"
import type { LiveSession } from "./orphan-tabs"

const POLL_MS = 2_000

const EMPTY: readonly LiveSession[] = []

export function sameSessions(a: readonly LiveSession[], b: readonly LiveSession[]): boolean {
  if (a.length !== b.length) return false
  return a.every((s, i) => {
    const other = b[i]
    return (
      other !== undefined &&
      s.key === other.key &&
      s.alive === other.alive &&
      s.title === other.title &&
      s.pid === other.pid &&
      s.restored === other.restored
    )
  })
}

function pollingAllowed(): boolean {
  return process.env.NODE_ENV !== "test" && process.env.BUN_TEST !== "1" && process.env.VITEST !== "true"
}

export function useHostSessions(enabled = pollingAllowed()): readonly LiveSession[] {
  const [sessions, setSessions] = useState<readonly LiveSession[]>(EMPTY)
  const currentRef = useRef(sessions)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const publish = (next: readonly LiveSession[]): void => {
      if (cancelled || sameSessions(currentRef.current, next)) return
      currentRef.current = next
      setSessions(next)
    }
    const poll = async (): Promise<void> => {
      try {
        const client = await getSharedPtyClient()
        const { sessions: live = [] } = await client.request<{ sessions?: LiveSession[] }>("pty.list", {})
        publish(live)
      } catch {
        publish(EMPTY)
      }
    }
    void poll()
    const timer = setInterval(() => void poll(), POLL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [enabled])

  return sessions
}

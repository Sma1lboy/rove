import { useEffect, useState } from "react"
import type { AppModel } from "./model.ts"

export function useContextPercent(model: AppModel, taskId: string, tabId: string | null, cue: unknown): number | null {
  const at = `${taskId}/${tabId}`
  const [read, setRead] = useState<{ at: string; percent: number | null }>({ at, percent: null })
  // biome-ignore lint/correctness/useExhaustiveDependencies: `cue` is the tab's status: occupancy moves once a turn
  useEffect(() => {
    if (!tabId) return
    let live = true
    model.client
      .request<{ meter: { percent: number | null } | null }>("context.usage", { taskId, tabId, probe: true })
      .then(
        (reply) => live && setRead({ at, percent: reply.meter?.percent ?? null }),
        () => {},
      )
    return () => {
      live = false
    }
  }, [model, taskId, tabId, at, cue])
  return read.at === at ? read.percent : null
}

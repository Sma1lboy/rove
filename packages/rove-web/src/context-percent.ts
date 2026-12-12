import { useEffect, useState } from "react"
import type { ContextMeter } from "./context-view.tsx"
import type { AppModel } from "./model.ts"

export function useContextPercent(model: AppModel, taskId: string, tabId: string | null, cue: unknown): number | null {
  return useContextMeter(model, taskId, tabId, cue)?.percent ?? null
}

export function useContextMeter(model: AppModel, taskId: string, tabId: string | null, cue: unknown) {
  const at = `${taskId}/${tabId}`
  const [read, setRead] = useState<{ at: string; meter: ContextMeter | null } | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `cue` is the tab's status: occupancy moves once a turn
  useEffect(() => {
    if (!tabId) return
    let live = true
    model.client.request<{ meter: ContextMeter | null }>("context.usage", { taskId, tabId, probe: true }).then(
      (reply) => live && setRead({ at, meter: reply.meter }),
      () => {},
    )
    return () => {
      live = false
    }
  }, [model, taskId, tabId, at, cue])
  return read?.at === at ? read.meter : null
}

import { useEffect, useMemo, useState } from "react"
import type { AppModel } from "../model.ts"
import type { ContextMeter } from "./context-view.tsx"
import { keepEntry, keptEntries } from "./kept.ts"

const KEPT_KEY = "rove.web.context"
const KEPT_METERS = 12

type Kept = { at: string; meter: ContextMeter }

export interface ContextRead {
  readonly meter: ContextMeter | null
  readonly settled: boolean
}

export const keptMeter = (at: string) => keptEntries<Kept>(KEPT_KEY).find((kept) => kept.at === at)?.meter ?? null
const detailed = (meter: ContextMeter | null) => (meter?.rows.filter((row) => row.share !== undefined).length ?? 0) > 1

export function useContextPercent(model: AppModel, taskId: string, tabId: string | null, cue: unknown): number | null {
  return useContextMeter(model, taskId, tabId, cue).meter?.percent ?? null
}

export function useContextMeter(model: AppModel, taskId: string, tabId: string | null, cue: unknown): ContextRead {
  const at = `${taskId}/${tabId}`
  const [read, setRead] = useState<{ at: string; meter: ContextMeter | null } | null>(null)
  const kept = useMemo(() => (tabId ? keptMeter(at) : null), [at, tabId])
  // biome-ignore lint/correctness/useExhaustiveDependencies: `cue` is the tab's status: occupancy moves once a turn
  useEffect(() => {
    if (!tabId) return
    let live = true
    const ask = (probe: boolean) =>
      model.client.request<{ meter: ContextMeter | null }>("context.usage", { taskId, tabId, probe }).then((reply) => {
        if (!live || (!probe && !detailed(reply.meter) && detailed(keptMeter(at)))) return
        setRead({ at, meter: reply.meter })
        keepEntry<Kept>(KEPT_KEY, KEPT_METERS, (entry) => entry.at === at, reply.meter && { at, meter: reply.meter })
      })
    ask(false)
      .then(() => (live ? ask(true) : undefined))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [model, taskId, tabId, at, cue])
  return read?.at === at ? { meter: read.meter, settled: true } : { meter: kept, settled: false }
}

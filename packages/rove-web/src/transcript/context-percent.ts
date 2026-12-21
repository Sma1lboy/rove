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

const PROBE_RECHECK_MS = 2_000
/** Past the daemon's own 30s limit on a probe. */
const PROBE_RECHECKS = 20

function pageShown(): Promise<void> {
  if (typeof document === "undefined" || !document.hidden) return Promise.resolve()
  return new Promise((resolve) => {
    const check = () => {
      if (document.hidden) return
      document.removeEventListener("visibilitychange", check)
      resolve()
    }
    document.addEventListener("visibilitychange", check)
  })
}

/** The daemon answers at once and works the breakdown out behind it: ask again, while the page shows, until it is in. */
export async function probedMeter(
  model: AppModel,
  at: { readonly taskId: string; readonly tabId: string },
  live: () => boolean,
  waitMs = PROBE_RECHECK_MS,
): Promise<ContextMeter | null> {
  let meter: ContextMeter | null = null
  for (let asked = 0; asked <= PROBE_RECHECKS; asked++) {
    if (asked > 0) await new Promise((resolve) => setTimeout(resolve, waitMs))
    await pageShown()
    if (!live()) break
    const reply = await model.client.request<{ meter: ContextMeter | null; probing?: true }>("context.usage", {
      ...at,
      probe: true,
      background: true,
    })
    meter = reply.meter
    if (!reply.probing) break
  }
  return meter
}

/** A reading without the breakdown (the probe failed, or is not in yet) never takes a kept breakdown away. */
export const losesBreakdown = (next: ContextMeter | null, kept: ContextMeter | null | undefined): boolean =>
  !detailed(next) && detailed(kept ?? null)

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
    const show = (meter: ContextMeter | null) => {
      if (!live || losesBreakdown(meter, keptMeter(at))) return
      setRead({ at, meter })
      keepEntry<Kept>(KEPT_KEY, KEPT_METERS, (entry) => entry.at === at, meter && { at, meter })
    }
    model.client
      .request<{ meter: ContextMeter | null }>("context.usage", { taskId, tabId, probe: false })
      .then(async (reply) => {
        show(reply.meter)
        if (live) show(await probedMeter(model, { taskId, tabId }, () => live))
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [model, taskId, tabId, at, cue])
  return read?.at === at ? { meter: read.meter, settled: true } : { meter: kept, settled: false }
}

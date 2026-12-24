import { useEffect, useMemo, useState } from "react"
import type { AppModel } from "../../model.ts"
import { keepEntry, keptEntries } from "../kept.ts"
import type { ContextMeter } from "./context-view.tsx"

const KEPT_KEY = "rove.web.context"
const KEPT_METERS = 12

type Kept = { at: string; meter: ContextMeter }

export interface ContextRead {
  readonly meter: ContextMeter | null
  readonly settled: boolean
  readonly probed: boolean
  readonly readDetails: () => void
}

export const keptMeter = (at: string) => keptEntries<Kept>(KEPT_KEY).find((kept) => kept.at === at)?.meter ?? null
export const detailed = (meter: ContextMeter | null | undefined) =>
  (meter?.rows.filter((row) => row.share !== undefined).length ?? 0) > 1

const PROBE_RECHECK_MS = 2_000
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

export async function probedMeter(
  model: AppModel,
  at: { readonly taskId: string; readonly tabId: string },
  live: () => boolean,
  waitMs = PROBE_RECHECK_MS,
  details = false,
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
      ...(details ? { details } : {}),
    })
    meter = reply.meter
    if (!reply.probing) break
  }
  return meter
}

export const losesBreakdown = (next: ContextMeter | null, kept: ContextMeter | null | undefined): boolean =>
  !detailed(next) && detailed(kept) && !(next && kept?.estimated)

export function useContextPercent(model: AppModel, taskId: string, tabId: string | null, cue: unknown): number | null {
  return useContextMeter(model, taskId, tabId, cue).meter?.percent ?? null
}

export function useContextMeter(model: AppModel, taskId: string, tabId: string | null, cue: unknown): ContextRead {
  const at = `${taskId}/${tabId}`
  const [read, setRead] = useState<{ at: string; meter: ContextMeter | null } | null>(null)
  const [probed, setProbed] = useState("")
  const [details, setDetails] = useState("")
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
        if (live) show(await probedMeter(model, { taskId, tabId }, () => live, undefined, details === at))
      })
      .catch(() => {})
      .finally(() => live && setProbed(at))
    return () => {
      live = false
    }
  }, [model, taskId, tabId, at, cue, details])
  return {
    meter: read?.at === at ? read.meter : kept,
    settled: read?.at === at,
    probed: probed === at,
    readDetails: () => setDetails(at),
  }
}

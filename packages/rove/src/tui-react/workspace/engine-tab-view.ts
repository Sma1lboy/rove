import type { EngineTabStateMap, TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import { completionStampOf } from "../panes/sidebar/row-cards"

function liveState(es: TaskEngineState | undefined): string | undefined {
  return es && es.state !== "idle" ? es.state : undefined
}

function latestStamp(tabs: ReadonlyMap<string, TaskEngineState> | undefined): number | undefined {
  let latest: TaskEngineState | undefined
  for (const activity of tabs?.values() ?? []) if (!latest || activity.at > latest.at) latest = activity
  return completionStampOf(latest)
}

function sameTabs(
  a: ReadonlyMap<string, TaskEngineState> | undefined,
  b: ReadonlyMap<string, TaskEngineState> | undefined,
): boolean {
  if (a === b) return true
  if (latestStamp(a) !== latestStamp(b)) return false
  for (const id of new Set([...(a?.keys() ?? []), ...(b?.keys() ?? [])])) {
    const x = a?.get(id)
    const y = b?.get(id)
    if (liveState(x) !== liveState(y) || completionStampOf(x) !== completionStampOf(y)) return false
  }
  return true
}

export function sameHostTabView(a: EngineTabStateMap, b: EngineTabStateMap): boolean {
  if (a === b) return true
  for (const id of new Set([...a.keys(), ...b.keys()])) if (!sameTabs(a.get(id), b.get(id))) return false
  return true
}

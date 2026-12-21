import { logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import { parseModUiPayload } from "@sma1lboy/rove-daemon/mods/mod-tree.ts"
import type { OrchestratorSignals } from "./remote-orchestrator-payloads.ts"
import {
  describePayload,
  parseContextUsagePayload,
  parseRowTokensPayload,
  parseTranscriptActivityPayload,
  parseUsageSnapshotPayload,
  parseWorktreeChangesPayload,
  sameContextUsageMap,
  sameRowTokenMap,
  sameTranscriptActivityMap,
  sameUsageSnapshotMap,
  sameWorktreeChangesMap,
} from "./remote-orchestrator-payloads.ts"

interface MapChannel<T> {
  readonly what: string
  readonly parse: (payload: unknown) => T | null
  readonly same: (a: T, b: T) => boolean
  readonly read: (signals: OrchestratorSignals) => T | null
  readonly write: (signals: OrchestratorSignals, next: T) => void
}

// biome-ignore lint/suspicious/noExplicitAny: one table over five differently-typed maps; each row is internally consistent.
const MAP_CHANNELS: Readonly<Record<string, MapChannel<any>>> = {
  "usage.snapshot": {
    what: "usage payload",
    parse: parseUsageSnapshotPayload,
    same: sameUsageSnapshotMap,
    read: (signals) => signals.usageSnapshotAcc(),
    write: (signals, next) => signals.setUsageSnapshotSig(next),
  },
  "usage.context": {
    what: "context payload",
    parse: parseContextUsagePayload,
    same: sameContextUsageMap,
    read: (signals) => signals.contextUsageAcc(),
    write: (signals, next) => signals.setContextUsageSig(next),
  },
  "worktree.changes": {
    what: "changes payload",
    parse: parseWorktreeChangesPayload,
    same: sameWorktreeChangesMap,
    read: (signals) => signals.worktreeChangesAcc(),
    write: (signals, next) => signals.setWorktreeChangesSig(next),
  },
  "transcript.activity": {
    what: "activity payload",
    parse: parseTranscriptActivityPayload,
    same: sameTranscriptActivityMap,
    read: (signals) => signals.transcriptActivityAcc(),
    write: (signals, next) => signals.setTranscriptActivitySig(next),
  },
  "mod.ui": {
    what: "mod pane list",
    parse: parseModUiPayload,
    same: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    read: (signals) => signals.modPanesAcc(),
    write: (signals, next) => signals.setModPanesSig(next),
  },
  "task.tokens": {
    what: "token map",
    parse: parseRowTokensPayload,
    same: sameRowTokenMap,
    read: (signals) => signals.rowTokensAcc(),
    write: (signals, next) => signals.setRowTokensSig(next),
  },
}

export function handleMapChannel(name: string, payload: unknown, signals: OrchestratorSignals): boolean {
  const channel = MAP_CHANNELS[name]
  if (!channel) return false
  const next = channel.parse(payload)
  if (!next) {
    logClientError("orch", `dropped ${name} event: malformed ${channel.what} (${describePayload(payload)})`)
    return true
  }
  const current = channel.read(signals)
  if (current && channel.same(current, next)) return true
  channel.write(signals, next)
  return true
}

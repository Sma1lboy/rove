import type { NotSearched } from "@sma1lboy/rove-core/lib/pure/display/search-merge.ts"
import { withinDeadline } from "@sma1lboy/rove-core/machines/deadline.ts"
import { type MachineEntry, dedupeMachines, listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import type { ApiEnvelope, ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { SearchMatch, SearchResult } from "../session-search.ts"

export const MACHINE_SEARCH_MS = 3_000

export interface OtherMachines extends Pick<SearchResult, "matches" | "skipped" | "truncated"> {
  readonly notSearched: readonly NotSearched[]
}

export interface MachineSearchDeps {
  readonly machines: () => readonly MachineEntry[]
  readonly ask: (entry: MachineEntry, params: ApiParams, signal: AbortSignal) => Promise<ApiEnvelope | null>
  readonly deadlineMs: number
}

async function askMachine(entry: MachineEntry, params: ApiParams, signal: AbortSignal): Promise<ApiEnvelope | null> {
  const { forwardVerb, machineDaemonSocket } = await import("@sma1lboy/rove-core/machines/forward.ts")
  const { knownUnreachable } = await import("@sma1lboy/rove-core/machines/reachability.ts")
  if (knownUnreachable(entry)) return null
  const socket = await machineDaemonSocket(entry, signal)
  return socket && !signal.aborted ? forwardVerb(entry, "search", params, socket) : null
}

const TOO_OLD = new Set(["BAD_VERB", "UNKNOWN_VERB", "MACHINE_VERSION_SKEW"])
const NOT_THERE = new Set(["NO_REMOTE_CHECKOUT", "FORK_MATCH", "REPO_UNRESOLVABLE"])

export async function searchOtherMachines(
  params: { readonly query: string; readonly repo?: string; readonly limit?: number },
  { machines = listMachines, ask = askMachine, deadlineMs = MACHINE_SEARCH_MS }: Partial<MachineSearchDeps> = {},
): Promise<OtherMachines> {
  const entries = dedupeMachines(machines())
  const answers = await Promise.all(
    entries.map((entry) => withinDeadline((signal) => ask(entry, params as ApiParams, signal), deadlineMs)),
  )
  const matches: SearchMatch[] = []
  const skipped: SearchResult["skipped"][number][] = []
  const notSearched: NotSearched[] = []
  let truncated = false
  for (const [i, answer] of answers.entries()) {
    const machine = (entries[i] as MachineEntry).alias
    if (answer?.ok) {
      const found = answer.result as SearchResult
      matches.push(...found.matches.map((match) => ({ ...match, machine })))
      skipped.push(...found.skipped)
      truncated ||= found.truncated
    } else if (!answer || !NOT_THERE.has(answer.error.code)) {
      notSearched.push({ machine, reason: answer && TOO_OLD.has(answer.error.code) ? "too-old" : "no-answer" })
    }
  }
  return { matches, skipped, notSearched, truncated }
}

import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { engineCanFork, getEngineProtocol } from "../core/engine-presets"
import { type TranscriptOrigin, taskSessionId } from "../history/task-transcript.ts"
import { engineDisplayName } from "./interactive-command"
import { buildHandoffPrompt, handoffContext } from "./session-handoff"

export interface HandoffSourceTab {
  readonly id?: string
  readonly kind: string
  readonly sessionId?: string | null
  readonly liveVendor?: string | null
  readonly vendor?: string
}

export type ChatForkPlan =
  | { readonly kind: "fork"; readonly sessionId: string }
  | { readonly kind: "handoff"; readonly prompt: string }
  | { readonly kind: "no-session" }
  | { readonly kind: "no-transcript"; readonly engine: string; readonly unmatched?: true }

export function liveSourceProtocol(active: HandoffSourceTab, tabVendor: VendorId): VendorId {
  if (getEngineProtocol(tabVendor)) return tabVendor
  const live = active.kind === "engine" ? active.liveVendor : undefined
  return live && getEngineProtocol(live) ? live : tabVendor
}

export async function planChatContinuation(
  active: HandoffSourceTab,
  source: VendorId,
  target: VendorId,
  worktree: string,
  taskTitle?: string,
  origin?: TranscriptOrigin,
): Promise<ChatForkPlan> {
  if (target === source && engineCanFork(source)) {
    const sessionId = await forkSourceSessionId(active, source, worktree, origin)
    return sessionId ? { kind: "fork", sessionId } : { kind: "no-session" }
  }
  return planWorktreeHandoff(active, source, worktree, taskTitle, false, origin)
}

export async function planWorktreeHandoff(
  active: HandoffSourceTab,
  source: VendorId,
  worktree: string,
  taskTitle?: string,
  excerptOnly = false,
  origin?: TranscriptOrigin,
): Promise<ChatForkPlan> {
  const { protocolEntry } = await import("../core/registry.ts")
  const { history } = protocolEntry(source)
  const sessionId =
    excerptOnly && !history.matchSession
      ? active.sessionId
      : await forkSourceSessionId(active, source, worktree, origin)
  if (!sessionId)
    return history.matchSession
      ? { kind: "no-transcript", engine: engineDisplayName(source), unmatched: true }
      : { kind: "no-session" }
  const transcriptPath = excerptOnly ? undefined : await history.transcriptPath(sessionId, worktree)
  const context = handoffContext(await history.readHistory(sessionId).catch(() => []))
  if (!transcriptPath && context.excerpt.length === 0)
    return { kind: "no-transcript", engine: engineDisplayName(source) }
  return {
    kind: "handoff",
    prompt: buildHandoffPrompt({
      fromEngine: engineDisplayName(source),
      ...(transcriptPath ? { transcriptPath } : {}),
      worktree,
      ...(taskTitle ? { taskTitle } : {}),
      ...context,
    }),
  }
}

export function tabSessionId(
  active: HandoffSourceTab,
  tabVendor: VendorId,
  worktree: string,
  origin?: TranscriptOrigin,
): Promise<string | null> {
  return forkSourceSessionId(active, liveSourceProtocol(active, tabVendor), worktree, origin)
}

async function forkSourceSessionId(
  active: HandoffSourceTab,
  vendor: VendorId,
  worktree: string,
  origin?: TranscriptOrigin,
): Promise<string | null> {
  if (active.kind !== "engine") return null
  if (active.sessionId) return active.sessionId
  const { protocolEntry } = await import("../core/registry.ts")
  return taskSessionId(protocolEntry(vendor).history, worktree, origin, active.id)
}

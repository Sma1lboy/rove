import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { engineCanFork, getEngineProtocol } from "./engine-presets"
import { engineDisplayName } from "./interactive-command"
import { buildHandoffPrompt, handoffContext } from "./session-handoff"

export interface HandoffSourceTab {
  readonly kind: string
  readonly sessionId?: string | null
  readonly liveVendor?: string | null
  readonly vendor?: string
}

export type ChatForkPlan =
  | { readonly kind: "fork"; readonly sessionId: string }
  | { readonly kind: "handoff"; readonly prompt: string }
  | { readonly kind: "no-session" }
  | { readonly kind: "no-transcript"; readonly engine: string }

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
): Promise<ChatForkPlan> {
  if (target === source && engineCanFork(source)) {
    const sessionId = await forkSourceSessionId(active, source, worktree)
    return sessionId ? { kind: "fork", sessionId } : { kind: "no-session" }
  }
  return planWorktreeHandoff(active, source, worktree, taskTitle)
}

export async function planWorktreeHandoff(
  active: HandoffSourceTab,
  source: VendorId,
  worktree: string,
  taskTitle?: string,
  excerptOnly = false,
): Promise<ChatForkPlan> {
  const sessionId = excerptOnly ? active.sessionId : await forkSourceSessionId(active, source, worktree)
  if (!sessionId) return { kind: "no-session" }
  const { protocolEntry } = await import("./registry.ts")
  const { history } = protocolEntry(source)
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

export function tabSessionId(active: HandoffSourceTab, tabVendor: VendorId, worktree: string): Promise<string | null> {
  return forkSourceSessionId(active, liveSourceProtocol(active, tabVendor), worktree)
}

async function forkSourceSessionId(
  active: HandoffSourceTab,
  vendor: VendorId,
  worktree: string,
): Promise<string | null> {
  if (active.kind !== "engine") return null
  if (active.sessionId) return active.sessionId
  const { protocolEntry } = await import("./registry.ts")
  const ids = await protocolEntry(vendor).history.listSessionIdsForWorktree(worktree)
  return ids.at(-1) ?? null
}

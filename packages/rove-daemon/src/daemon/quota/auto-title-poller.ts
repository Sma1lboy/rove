import { isUnnamedUngrouped } from "../../task-scratch.ts"
import type { DaemonOrchestrator, VendorId } from "../contracts/contracts.ts"
import { logDaemonError } from "../infra/crash-log"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import { startTicker } from "../runtime/ticker.ts"

export const DEFAULT_AUTO_TITLE_POLL_MS = 4000

export type TitleDeriver = (worktree: string, vendor: VendorId) => Promise<string>

export type SessionTitleDeriver = (vendor: VendorId, sessionId: string) => Promise<string>

export type ConversationOf = (taskId: string) => { readonly vendor?: VendorId; readonly sessionId: string } | undefined

export interface TitleRetry {
  readonly stamp: (vendor: VendorId, worktree: string) => Promise<number>
  readonly failed: Map<string, number>
}

export interface SharedDirNaming {
  readonly requiresTaskSession?: (vendor: VendorId) => boolean
  readonly conversationOf: ConversationOf
  readonly deriveById: SessionTitleDeriver
}

export function pinnedConversation(
  state: { readonly tabs: readonly { readonly kind: string; readonly [field: string]: unknown }[] } | null,
): ReturnType<ConversationOf> {
  const tab = state?.tabs.find((t) => t.kind === "engine" && typeof t.sessionId === "string" && t.sessionId)
  if (!tab) return undefined
  const vendor = typeof tab.vendor === "string" ? (tab.vendor as VendorId) : undefined
  return { sessionId: tab.sessionId as string, ...(vendor ? { vendor } : {}) }
}

export interface AutoTitled {
  readonly id: string
  readonly title: string
}

export async function runAutoTitlePass(
  orch: DaemonOrchestrator,
  derive: TitleDeriver,
  placeholderTitle: string,
  defaultVendor: VendorId,
  shared?: SharedDirNaming,
  retry?: TitleRetry,
): Promise<AutoTitled[]> {
  const renamed: AutoTitled[] = []
  const snapshot = orch.listTasks()
  const unnamed = (t: { kind?: string; title: string; noProject?: boolean }) =>
    t.title === placeholderTitle || isUnnamedUngrouped(t)
  for (const task of snapshot) {
    if (!unnamed(task) || !task.worktreePath) continue
    try {
      const ownOnly =
        shared?.requiresTaskSession?.(task.vendor ?? defaultVendor) ||
        isUnnamedUngrouped(task) ||
        snapshot.some((t) => t.id !== task.id && t.worktreePath === task.worktreePath)
      const own = ownOnly ? shared?.conversationOf(task.id) : undefined
      if (ownOnly && !own) continue
      const stamp = retry ? await retry.stamp(own?.vendor ?? task.vendor ?? defaultVendor, task.worktreePath) : 0
      if (stamp > 0 && retry?.failed.get(task.id) === stamp) continue
      const derived = own
        ? await (shared as SharedDirNaming).deriveById(own.vendor ?? task.vendor ?? defaultVendor, own.sessionId)
        : await derive(task.worktreePath, task.vendor ?? defaultVendor)
      if (!derived) {
        if (stamp > 0) retry?.failed.set(task.id, stamp)
        continue
      }
      retry?.failed.delete(task.id)
      const title = withGroupOrdinal(derived, task.id, task.groupTitle ? undefined : task.groupId, snapshot)
      const current = orch.getTask(task.id)
      if (!current || !unnamed(current)) continue
      await orch.setTitle(task.id, title)
      renamed.push({ id: task.id, title })
    } catch (err) {
      logDaemonError("auto-title-poller", err)
    }
  }
  if (retry) for (const id of retry.failed.keys()) if (!snapshot.some((t) => t.id === id)) retry.failed.delete(id)
  return renamed
}

function withGroupOrdinal(
  title: string,
  taskId: string,
  groupId: string | undefined,
  snapshot: readonly { id: string; groupId?: string }[],
): string {
  if (!groupId) return title
  const siblings = snapshot.filter((t) => t.groupId === groupId)
  if (siblings.length < 2) return title
  const ordinal = siblings.findIndex((t) => t.id === taskId)
  if (ordinal < 0) return title
  return `${title} #${ordinal + 1}/${siblings.length}`
}

export function startAutoTitlePoller(
  orch: DaemonOrchestrator,
  runtime: Pick<
    DaemonRuntimeAdapter,
    | "requiresTaskSession"
    | "deriveTitleFromSession"
    | "deriveTitleFromSessionId"
    | "placeholderTaskTitle"
    | "defaultTaskVendor"
    | "latestTranscriptMtime"
  >,
  intervalMs: number = DEFAULT_AUTO_TITLE_POLL_MS,
  hasSubscribers?: () => boolean,
  conversationOf?: ConversationOf,
): ReturnType<typeof startTicker> {
  const shared = conversationOf
    ? { conversationOf, deriveById: runtime.deriveTitleFromSessionId, requiresTaskSession: runtime.requiresTaskSession }
    : undefined
  const retry: TitleRetry = { stamp: runtime.latestTranscriptMtime, failed: new Map() }
  return startTicker({
    name: "auto-title-poller",
    tickMs: intervalMs,
    ...(hasSubscribers ? { gate: hasSubscribers } : {}),
    run: () =>
      runAutoTitlePass(
        orch,
        runtime.deriveTitleFromSession,
        runtime.placeholderTaskTitle,
        runtime.defaultTaskVendor,
        shared,
        retry,
      ),
  })
}

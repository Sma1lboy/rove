import { readThread, threadKey, updateThread } from "@sma1lboy/rove-core/bots/chat-chain.ts"
import { botOfTask } from "@sma1lboy/rove-core/bots/home/chats.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import type { ConversationCutter, NewFolder } from "@sma1lboy/rove-core/engine/history/conversation-cut.ts"
import { isGroupTab } from "@sma1lboy/rove-core/engine/session/group-tab.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { readDaemonTabs } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { EngineTab } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import type { RewindPlan } from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { hostedKeyFor } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import { taskToActOn } from "../handlers/handler-helpers.ts"
import { ptyScopeOf } from "../tabs/pty-scope.ts"
import { type PinnedHistory, snapshotTabHistory } from "../tabs/read-output.ts"
import { ApiError } from "../verbs/types.ts"

export interface RewindTab {
  readonly task: SerializedTask
  readonly tabId: string
  readonly key: string
  readonly worktree: string
  readonly row: EngineTab
  readonly history: PinnedHistory | null
}

export type Part<T> = ({ readonly available: true } & T) | { readonly available: false; readonly reason: string }

export interface RewindPoint {
  readonly at: number
  readonly prompt: string
  readonly conversation: Part<{ readonly cut: (folder?: NewFolder) => Promise<string | null> }>
}

const NEAR_MS = 120_000

export async function sentAround({ history }: RewindTab, ...times: readonly (number | undefined)[]): Promise<number[]> {
  if (!history) return []
  const { reader, sessionId } = history
  const typed = (m: Message) =>
    m.role === "user" && (reader.cutter ? m.ref !== undefined : m.blocks.some((b) => b.type === "text"))
  const all = (await reader.readHistory(sessionId)).filter(typed).map((m) => Date.parse(m.timestamp))
  return all.filter((at) => times.some((time) => time !== undefined && Math.abs(at - time) <= NEAR_MS))
}

export type EndPoint = Omit<RewindPoint, "at"> & {
  readonly at?: number
  readonly turn?: { readonly from: number; readonly to: number }
}

export async function rewindTab(daemon: DaemonRpc, taskId: string, tabId: string): Promise<RewindTab> {
  const task = await taskToActOn(daemon, taskId)
  const scope = await ptyScopeOf(daemon, task)
  const row = (await readDaemonTabs(daemon, taskId))?.tabs.find((tab) => tab.id === tabId)
  const key = hostedKeyFor(taskId, tabId, scope)
  if (row?.kind !== "engine" || row.ptyTask || isGroupTab(tabId) || key === null)
    throw new ApiError(`${tabId} of task ${taskId} has no conversation of its own`, "TAB_NOT_FOUND", {
      taskId,
      tabId,
      nextCommandArgs: ["api", "get-task", "--task-id", taskId],
    })
  const worktree = taskCwd(task)
  if (!worktree) throw new ApiError(`task ${taskId} has no worktree yet`, "NO_WORKTREE")
  const history = await snapshotTabHistory(daemon, task, tabId, [row])
  return { task, tabId, key, worktree, row, history: typeof history === "string" ? null : history }
}

const botOf = (task: SerializedTask) => (runsBot(task.connector) ? botOfTask(task.id) : undefined)

export function moveBotChain({ task, tabId }: RewindTab, from: string | null, to: string | null): void {
  const bot = botOf(task)
  if (!bot) return
  updateThread(bot.id, threadKey(task.id, tabId), (thread) => {
    const last = thread?.chain.at(-1)
    if (!thread || !last || last.sessionId !== from) return thread
    return { ...thread, chain: [...thread.chain.slice(0, -1), { ...last, sessionId: to }] }
  })
}

function gone(ref: string): ApiError {
  return new ApiError(`no message ${ref} that this conversation can go back to`, "MESSAGE_NOT_FOUND", {
    hint: "it may have been sent into a turn that was already running, or belong to an earlier conversation",
  })
}

export async function rewindPoint(tab: RewindTab, ref: string, after?: string): Promise<RewindPoint> {
  if (ref.startsWith("@")) {
    const at = Number(ref.slice(1))
    if (!Number.isFinite(at)) throw gone(ref)
    return { at, prompt: "", conversation: { available: false, reason: "ENGINE_UNSUPPORTED" } }
  }
  if (!tab.history) throw gone(ref)
  const { reader, sessionId } = tab.history
  const cutter: ConversationCutter | undefined = await reader.cutter?.()
  const found = await cutter?.find(sessionId, ref, after)
  if (!cutter || !found) throw gone(ref)
  const { at, prompt, keep } = found
  const bot = botOf(tab.task)
  const chain = bot ? readThread(bot.id, threadKey(tab.task.id, tab.tabId))?.chain : undefined
  const joined = chain && chain.length > 1 ? chain.at(-1)?.at : undefined
  if (joined !== undefined && (!keep || at < joined))
    return { at, prompt, conversation: { available: false, reason: "EARLIER_ENGINE" } }
  const cut = async (folder?: NewFolder) => (keep ? await cutter.save(sessionId, keep, folder) : null)
  return { at, prompt, conversation: { available: true, cut } }
}

export async function pointAfter(tab: RewindTab, ref: string): Promise<EndPoint> {
  if (!tab.history) throw gone(ref)
  const { reader, sessionId } = tab.history
  const cutter: ConversationCutter | undefined = await reader.cutter?.()
  const messages = await reader.readHistory(sessionId)
  const i = messages.findIndex((message) => message.ref === ref)
  if (!cutter || i < 0) throw gone(ref)
  const from = Date.parse(messages[i]?.timestamp ?? "")
  const turn = { from, to: from }
  for (const { ref: next, role, timestamp } of messages.slice(i + 1)) {
    if (next && (await cutter.find(sessionId, next)))
      return { ...(await rewindPoint(tab, next, ref)), turn, prompt: "" }
    if (role !== "system") turn.to = Math.max(turn.to, Date.parse(timestamp))
  }
  const whole = await cutter.whole(sessionId)
  if (!whole) throw gone(ref)
  const cut = (folder?: NewFolder) => cutter.save(sessionId, whole, folder)
  return { turn, prompt: "", conversation: { available: true, cut } }
}

export const codeOf = (err: unknown): string =>
  (err instanceof Error && /^([A-Z][A-Z_]+):/.exec(err.message)?.[1]) || "UNAVAILABLE"

export async function filePlan(
  daemon: DaemonRpc,
  tab: RewindTab,
  where: { readonly before: number; readonly sent: readonly number[] } | { readonly to: number; readonly undo: true },
  includeHand: boolean,
): Promise<Part<{ readonly plan: RewindPlan }>> {
  try {
    const plan = await daemon.request<RewindPlan>("task.rewindPlan", {
      taskId: tab.task.id,
      tabId: tab.tabId,
      ...where,
      ...(includeHand ? { includeHand } : {}),
    })
    return { available: true, plan }
  } catch (err) {
    return { available: false, reason: codeOf(err) }
  }
}

import { groupTabSession } from "@sma1lboy/rove-core/bots/group-session.ts"
import {
  type DaemonRpc,
  conversationLinks,
  taskRows,
  transcriptOrigin,
} from "@sma1lboy/rove-core/client/daemon-session.ts"
import { sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import type { EngineHistoryReader } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { structuredHistoryReader } from "@sma1lboy/rove-core/engine/history/history-loaders.ts"
import type { HistoryRange, HistoryWindow } from "@sma1lboy/rove-core/engine/history/history-window.ts"
import { type SearchableTask, taskConversations } from "@sma1lboy/rove-core/engine/history/search/task-conversations.ts"
import { taskSessionId } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { isGroupTab } from "@sma1lboy/rove-core/engine/session/group-tab.ts"
import { readTabsSnapshot, taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { type TerminalTab, leftSessions } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type PtyScope, ptyScopeFor } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import { canonicalEngineTab } from "@sma1lboy/rove-daemon/daemon/stores/engine-tabs.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { ApiError } from "../verbs/types.ts"
import { engineScreenError, peekTaskTerminal, terminalWaits } from "./engine-screen.ts"
import {
  type ChainPart,
  type ChainRead,
  botChainParts,
  chainContinue,
  chainLatest,
  readWindow,
} from "./read-output-chain.ts"
import { liftReactions, readAnswered, readFinalMessage } from "./read-output-final.ts"
import {
  DEFAULT_PAGE_MESSAGES,
  DEFAULT_TAIL_LINES,
  type FallbackReason,
  type HistoryCursor,
  MAX_PAGE_MESSAGES,
  type ReadOutputEnvelope,
  type ReadSourceArg,
  TERMINAL_TAIL_LINES,
  type TerminalCursor,
  type TerminalPeekPage,
  boundedTail,
  decodeCursor,
  encodeCursor,
  historyEnvelope,
} from "./read-output-page.ts"
import { hadEarlierConversation, readsStartedOver } from "./read-output-started-over.ts"

export {
  boundedTail,
  clipStrings,
  DEFAULT_PAGE_MESSAGES,
  DEFAULT_TAIL_LINES,
  MAX_PAGE_MESSAGES,
  TERMINAL_TAIL_BYTES,
  TERMINAL_TAIL_LINES,
} from "./read-output-page.ts"
export { STRING_CLIP_CHARS } from "@sma1lboy/rove-core/lib/pure/display/clip-middle.ts"
export { type SessionTimes, hadEarlierConversation, readsStartedOver } from "./read-output-started-over.ts"
export type {
  ReadOutputEnvelope,
  TerminalPeekPage,
} from "./read-output-page.ts"

export interface PinnedHistory {
  readonly reader: EngineHistoryReader
  readonly sessionId: string
}

type TabHistory = PinnedHistory | FallbackReason | null

export interface ReadOutputDeps {
  readonly history: EngineHistoryReader | null
  tabHistory(tab: string): TabHistory | Promise<TabHistory>
  ownHistory?(): TabHistory | Promise<TabHistory>
  chain?(): Promise<readonly ChainPart[] | null>
  peekTerminal(tab: string | undefined, sinceOffset?: number): Promise<TerminalPeekPage | null | "host-unreachable">
}

export interface ReadOutputInput {
  readonly taskId: string
  readonly worktree: string | null
  readonly source: ReadSourceArg
  readonly tab?: string
  readonly sharesWorkspace?: boolean
  readonly cursor?: string
  readonly limit?: number
}

function sourceChanged(detail: string): ApiError {
  return new ApiError(`${detail} — restart the read without the cursor`, "SOURCE_CHANGED")
}

const readPinned = ({ reader, sessionId }: PinnedHistory, range: HistoryRange) => readWindow(reader, sessionId, range)

export async function readTaskOutput(input: ReadOutputInput, deps: ReadOutputDeps): Promise<ReadOutputEnvelope> {
  const messageLimit = Math.min(Math.max(input.limit ?? DEFAULT_PAGE_MESSAGES, 1), MAX_PAGE_MESSAGES)
  const lineLimit = Math.min(Math.max(input.limit ?? DEFAULT_TAIL_LINES, 1), TERMINAL_TAIL_LINES)

  if (input.cursor) {
    const cursor = decodeCursor(input.cursor, input.taskId)
    if (input.source !== "auto" && input.source !== cursor.src) {
      throw new ApiError(
        `cursor is pinned to source "${cursor.src}" but --source is "${input.source}"`,
        "CURSOR_INVALID",
      )
    }
    if ((cursor.tab ?? null) !== (input.tab ?? null)) {
      throw new ApiError(
        `cursor is pinned to tab ${cursor.tab ?? "canonical"} — pass the same --tab or restart without the cursor`,
        "CURSOR_INVALID",
      )
    }
    if (cursor.src !== "history") return continueTerminal(input, deps, cursor, lineLimit)
    const parts = await chainOf(deps)
    return parts
      ? continueChain(input, parts, cursor, messageLimit)
      : continueHistory(input, deps, cursor, messageLimit)
  }

  if (input.source === "terminal") return firstTerminalPage(input, deps, null, lineLimit)
  const parts = await chainOf(deps)
  const stitched = parts ? await chainLatest(parts, messageLimit).catch(() => null) : null
  if (
    parts &&
    stitched &&
    (stitched.pieces.some((p) => p.window.messages.length > 0 || p.window.hasOlder) || stitched.prev)
  )
    return historyEnvelope(input, tipOf(parts, stitched), stitched.pieces[0]!.window, false, messageLimit, stitched)

  const pinned = await resolveHistory(input, deps)
  if (pinned === null) {
    if (input.source === "history") {
      throw new ApiError(`${input.tab} is not an engine tab — it has no structured history`, "HISTORY_REQUIRED")
    }
    return firstTerminalPage(input, deps, null, lineLimit)
  }
  if (typeof pinned === "string") {
    if (input.source === "history") {
      throw new ApiError(`structured history unavailable for ${input.taskId}: ${pinned}`, "HISTORY_REQUIRED")
    }
    return firstTerminalPage(input, deps, pinned, lineLimit)
  }
  let window: HistoryWindow
  try {
    window = await readPinned(pinned, { limit: messageLimit })
  } catch {
    if (input.source === "history") {
      throw new ApiError(`structured history unavailable for ${input.taskId}: history_unreadable`, "HISTORY_REQUIRED")
    }
    return firstTerminalPage(input, deps, "history_unreadable", lineLimit)
  }
  if (window.messages.length === 0 && !window.hasOlder && input.source === "auto") {
    return firstTerminalPage(input, deps, "history_missing", lineLimit)
  }
  return historyEnvelope(input, pinned.sessionId, window, false, messageLimit)
}

async function resolveHistory(
  input: ReadOutputInput,
  deps: ReadOutputDeps,
): Promise<PinnedHistory | FallbackReason | null> {
  if (input.tab) return deps.tabHistory(input.tab)
  if (input.sharesWorkspace || deps.history?.matchSession) return deps.ownHistory?.() ?? "history_missing"
  if (!deps.history) return "engine_unsupported"
  if (!input.worktree) return "history_missing"
  let ids: readonly string[]
  try {
    ids = await deps.history.listSessionIdsForWorktree(input.worktree)
  } catch {
    return "history_unreadable"
  }
  const sid = ids[ids.length - 1]
  return sid ? { reader: deps.history, sessionId: sid } : "history_missing"
}

async function continueHistory(
  input: ReadOutputInput,
  deps: ReadOutputDeps,
  cursor: HistoryCursor,
  limit: number,
): Promise<ReadOutputEnvelope> {
  const pinned = await resolveHistory(input, deps)
  if (pinned === null || pinned === "engine_unsupported") {
    throw sourceChanged("the engine no longer provides structured history")
  }
  if (pinned === "history_unreadable") {
    throw new ApiError("history became unreadable — retry, or restart without the cursor", "HISTORY_UNREADABLE")
  }
  const sid = typeof pinned === "string" ? null : pinned.sessionId
  if (typeof pinned === "string" || sid !== cursor.sid) {
    throw sourceChanged(`the engine session changed (was ${cursor.sid}, now ${sid ?? "none"})`)
  }
  if (cursor.ln === undefined) throw sourceChanged("the cursor is from an older rove")
  const pos = { id: cursor.idx, line: cursor.ln }
  let window: HistoryWindow
  try {
    window = await readPinned(pinned, cursor.older ? { before: pos, limit } : { from: pos, limit })
  } catch (err) {
    if (err instanceof Error && /shrank/.test(err.message)) throw sourceChanged("the pinned transcript shrank")
    throw new ApiError("history became unreadable — retry, or restart without the cursor", "HISTORY_UNREADABLE")
  }
  if (window.total !== undefined && cursor.idx > window.total) throw sourceChanged("the pinned transcript shrank")
  return historyEnvelope(input, cursor.sid, window, !cursor.older, limit)
}

async function chainOpening(
  deps: ReadOutputDeps,
  envelope: ReadOutputEnvelope,
): Promise<{ history: EngineHistoryReader | null; envelope: { readonly history?: { readonly sessionId?: string } } }> {
  const first = (await chainOf(deps))?.find((part) => part.sessionId)
  return first?.sessionId
    ? { history: first.reader, envelope: { history: { sessionId: first.sessionId } } }
    : { history: deps.history, envelope }
}

const tipOf = (parts: readonly ChainPart[], read: ChainRead): string =>
  parts.at(-1)?.sessionId ?? read.pieces.at(-1)?.sessionId ?? ""

async function chainOf(deps: ReadOutputDeps): Promise<readonly ChainPart[] | null> {
  const parts = await deps.chain?.().catch(() => null)
  return parts && parts.length > 1 ? parts : null
}

async function continueChain(
  input: ReadOutputInput,
  parts: readonly ChainPart[],
  cursor: HistoryCursor,
  limit: number,
): Promise<ReadOutputEnvelope> {
  let read: Awaited<ReturnType<typeof chainContinue>>
  try {
    read = await chainContinue(parts, cursor, limit)
  } catch (err) {
    if (err instanceof Error && /shrank/.test(err.message)) throw sourceChanged("the pinned transcript shrank")
    throw new ApiError("history became unreadable — retry, or restart without the cursor", "HISTORY_UNREADABLE")
  }
  if (read === "moved") throw sourceChanged("the bot's conversation moved to another engine session")
  return historyEnvelope(input, tipOf(parts, read), read.pieces[0]!.window, !cursor.older, limit, read)
}

async function firstTerminalPage(
  input: ReadOutputInput,
  deps: ReadOutputDeps,
  fallbackReason: FallbackReason | null,
  lines: number,
): Promise<ReadOutputEnvelope> {
  const t = await deps.peekTerminal(input.tab)
  if (!t || t === "host-unreachable") {
    const unreachable = t === "host-unreachable"
    return {
      taskId: input.taskId,
      source: "terminal",
      terminal: { tail: [], truncated: false, live: false, tab: input.tab },
      cursor: null,
      olderCursor: null,
      fallbackReason: unreachable ? "pty_host_unreachable" : fallbackReason,
      warnings: [
        unreachable
          ? "the pty host could not be reached — this is 'could not look', not 'no session'"
          : "no live terminal session for this task",
      ],
    }
  }
  const { tail, truncated } = boundedTail(t.text, lines, t.cols)
  return {
    taskId: input.taskId,
    source: "terminal",
    terminal: { tail, truncated, live: t.live, exit: t.exit ?? null, tab: input.tab },
    cursor: encodeCursor({
      v: 1,
      task: input.taskId,
      src: "terminal",
      pid: t.pid,
      off: t.offset,
      fr: fallbackReason,
      tab: input.tab,
    }),
    olderCursor: null,
    fallbackReason,
    warnings: [],
  }
}

async function continueTerminal(
  input: ReadOutputInput,
  deps: ReadOutputDeps,
  cursor: TerminalCursor,
  lines: number,
): Promise<ReadOutputEnvelope> {
  const t = await deps.peekTerminal(cursor.tab, cursor.off)
  if (t === "host-unreachable") throw sourceChanged("the pty host could not be reached")
  if (!t) throw sourceChanged("the terminal session is gone")
  if (t.pid !== cursor.pid) throw sourceChanged("the terminal session restarted (new process)")
  const warnings = t.sinceValid ? [] : ["scrollback trimmed — there is a gap before this page"]
  const { tail, truncated } = boundedTail(t.text, lines, t.cols)
  const fr = cursor.fr ?? null
  return {
    taskId: input.taskId,
    source: "terminal",
    terminal: { tail, truncated, live: t.live, exit: t.exit ?? null, tab: cursor.tab },
    cursor: encodeCursor({ v: 1, task: input.taskId, src: "terminal", pid: t.pid, off: t.offset, fr, tab: cursor.tab }),
    olderCursor: null,
    fallbackReason: fr,
    warnings,
  }
}

export async function snapshotTabHistory(
  daemon: Pick<DaemonRpc, "request">,
  task: SerializedTask,
  tabId: string | undefined,
  tabs: readonly TerminalTab[] = readTabsSnapshot(task.id)?.tabs ?? [],
): Promise<TabHistory> {
  if (tabId && isGroupTab(tabId)) {
    const group = groupTabSession(task.id, tabId)
    const reader = await structuredHistoryReader(sessionProtocol("claude"))
    return group && reader ? { reader, sessionId: group.sessionId } : "history_missing"
  }
  const tab = tabId ? tabs.find((t) => t.id === tabId) : canonicalEngineTab(tabs)
  if ((tabId && !tab) || (tab && tab.kind !== "engine")) return null
  const vendor = tab?.vendor ?? (task.vendor as VendorId | undefined)
  const reader = vendor ? await structuredHistoryReader(sessionProtocol(vendor)) : null
  if (!reader) return "engine_unsupported"
  const sessionId =
    tab?.sessionId ??
    (reader.matchSession && task.worktreePath
      ? await taskSessionId(reader, task.worktreePath, transcriptOrigin(daemon, task), tab?.id).catch(() => null)
      : null)
  return sessionId && !leftSessions(tab).includes(sessionId) ? { reader, sessionId } : "history_missing"
}

async function earlierHistory(
  daemon: Pick<DaemonRpc, "request">,
  task: SerializedTask,
  allTasks: readonly SearchableTask[],
  sessionId: string,
): Promise<PinnedHistory> {
  const { found } = await taskConversations(allTasks, await conversationLinks(daemon, task.id), task.id)
  const row = found.find((c) => c.sessionId === sessionId)
  if (row) return { reader: row.reader, sessionId }
  throw new ApiError(`${task.id} has no conversation ${sessionId}`, "HISTORY_REQUIRED")
}

export interface ReadOutputFromDaemonOptions {
  readonly taskId: string
  readonly task?: SerializedTask
  readonly allTasks?: readonly SerializedTask[]
  readonly tab?: string
  readonly session?: string
  readonly source?: ReadSourceArg
  readonly cursor?: string
  readonly limit?: number
  readonly final?: boolean
  readonly skipLiveness?: boolean
  readonly visitor?: boolean
  readonly isTaskRunning?: (taskId: string, argv: readonly string[], scope: PtyScope) => Promise<boolean | null>
}

export async function readOutputFromDaemon(
  daemon: Pick<DaemonRpc, "request">,
  opts: ReadOutputFromDaemonOptions,
): Promise<unknown> {
  const { taskId, tab, session } = opts
  const task = opts.task ?? (await daemon.request<{ task: SerializedTask }>("task.get", { taskId })).task
  type Row = Pick<SerializedTask, "id" | "ptyAlias" | "worktreePath">
  let tasksPromise: Promise<readonly Row[]> | null = opts.allTasks ? Promise.resolve(opts.allTasks) : null
  const listTasks = (): Promise<readonly Row[]> => {
    if (!tasksPromise) tasksPromise = taskRows(daemon, ["id", "ptyAlias", "worktreePath"]).catch(() => [])
    return tasksPromise
  }
  let scopePromise: Promise<PtyScope> | null = null
  const scopeOf = (): Promise<PtyScope> => {
    if (!scopePromise)
      scopePromise = listTasks().then((tasks) => {
        const s = ptyScopeFor(tasks, task.id)
        return task.ptyAlias ? { ...s, alias: task.ptyAlias } : s
      })
    return scopePromise
  }
  const alias = task.ptyAlias
  const tabs = readTabsSnapshot(task.id)?.tabs ?? []
  const canonical = canonicalEngineTab(tabs)
  const useTabHistory =
    canonical?.kind === "engine" &&
    (leftSessions(canonical).length > 0 || (canonical.vendor !== undefined && canonical.vendor !== task.vendor))
  const sharesWorkspace =
    alias !== undefined ||
    useTabHistory ||
    session !== undefined ||
    (!tab &&
      (Boolean(task.sharesWorkspaceOf) ||
        (Boolean(task.worktreePath) &&
          (await listTasks()).some((t) => t.id !== task.id && samePath(t.worktreePath, task.worktreePath)))))
  const vendor = task.vendor as VendorId | undefined
  const engineBin = vendor || task.command ? taskEngineArgv(task)[0] : undefined
  const running =
    opts.skipLiveness || !opts.isTaskRunning
      ? null
      : scopeOf().then((scope) => opts.isTaskRunning?.(taskId, taskEngineArgv(task), scope))
  running?.catch(() => {})
  const earlier = session
    ? await earlierHistory(
        daemon,
        task,
        [transcriptOrigin(daemon, task), ...(await listTasks()).filter((row) => row.id !== taskId)] as SearchableTask[],
        session,
      )
    : null
  const chainParts = earlier ? Promise.resolve(null) : botChainParts(task, tab, tabs).catch(() => null)
  let shown: string | undefined
  const deps: ReadOutputDeps = {
    history: vendor ? await structuredHistoryReader(sessionProtocol(vendor)) : null,
    tabHistory: (tabId) => earlier ?? snapshotTabHistory(daemon, task, tabId, tabs),
    ownHistory: () => earlier ?? snapshotTabHistory(daemon, task, alias?.tabId, tabs),
    chain: () => chainParts,
    peekTerminal: async (tabId, sinceOffset) => {
      const owner = alias && (tabId === undefined || tabId === alias.tabId) ? alias.taskId : taskId
      try {
        const page = await peekTaskTerminal(
          owner,
          engineBin,
          tabId ?? alias?.tabId,
          sinceOffset,
          await scopeOf(),
          opts.visitor,
        )
        if (page && page !== "host-unreachable") shown = page.key
        return page
      } catch (err) {
        if (!tabId && alias && err instanceof ApiError && err.code === "TAB_NOT_FOUND") return null
        throw err
      }
    },
  }
  const input: ReadOutputInput = {
    taskId,
    worktree: task.worktreePath ?? null,
    sharesWorkspace,
    source: session ? "history" : (opts.source ?? "auto"),
    tab,
    cursor: opts.cursor,
    limit: opts.limit,
  }
  const envelope = await readTaskOutput(input, deps)
  const engineError =
    !opts.skipLiveness && envelope.source === "history" && !tab && !session ? await engineScreenError(task) : undefined
  if (opts.final && envelope.source === "history") {
    const older = (cursor: string) => readTaskOutput({ ...input, cursor }, deps)
    const final = await readFinalMessage(envelope, older, { bot: runsBot(task.connector) })
    const answered = await readAnswered(envelope, older)
    return {
      vendor: vendor ?? null,
      ...(running ? { running: await running } : {}),
      taskId,
      source: "history",
      final,
      ...(answered.length > 0 ? { answered } : {}),
      cursor: envelope.cursor,
      ...(engineError ? { engineError } : {}),
    }
  }
  const waits =
    envelope.source === "terminal" && !runsBot(task.connector) && !session
      ? await terminalWaits(vendor, envelope, shown)
      : undefined
  const opening = await chainOpening(deps, envelope)
  const startedOver =
    !session &&
    readsStartedOver(task, opts.cursor, opts.source) &&
    (await hadEarlierConversation(task, tab, tabs, opening.history, opening.envelope))
  return {
    vendor: vendor ?? null,
    ...(running ? { running: await running } : {}),
    ...(runsBot(task.connector) ? liftReactions(envelope) : envelope),
    ...waits,
    ...(engineError ? { engineError } : {}),
    ...(startedOver ? { startedOver } : {}),
  }
}

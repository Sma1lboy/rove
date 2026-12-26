import { randomUUID } from "node:crypto"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { listHostedSessionsOrNull } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { signal, treeOf } from "@sma1lboy/rove-core/engine/session/process-tree.ts"
import { applyTabOps, fieldsBack, readDaemonTabs } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { EngineTab, Rewind } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import { connectOrStartDaemon } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { tabKey } from "@sma1lboy/rove-daemon/daemon/activity/open-turns.ts"
import type {
  CheckpointRecord,
  RewindFile,
  RewindResult,
} from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { promptTargetOf } from "../handlers/handler-helpers.ts"
import { ENGINE_BUSY, readActivityRegistry } from "../tabs/activity-view.ts"
import { ensureHostFor } from "../tabs/session-failed.ts"
import { ApiError, type VerbContext } from "../verbs/types.ts"
import { type RewindTab, moveBotChain } from "./rewind-point.ts"

const KEPT_REWINDS = 10
const LABEL_CHARS = 120
const MARK_EVERY_MS = 20_000
const FILES_UNTOUCHED = /^(CHECKPOINT_|PLAN_CHANGED|NO_CHECKPOINT|TASK_BUSY)/
const DAEMON_GONE = /daemon connection (closed|is not open)|ECONNREFUSED|ECONNRESET|EPIPE|connect ENOENT/
const MOVED = ["sessionId", "spawned", "forkFrom", "initialPrompt", "rewinds"] as const

export interface FileMove {
  readonly to: number
  readonly undo?: true
  readonly includeHand?: true
  readonly expect?: string
}

export interface Move {
  readonly session?: { readonly to: string | null }
  readonly files?: FileMove
  readonly isNew?: true
  readonly record: (back: Rewind["back"]) => readonly Rewind[]
}

export interface Moved {
  readonly sessionId?: string | null
  readonly files: readonly RewindFile[]
}

const why = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const READS = new Set([
  "debug.inspect",
  "gateway.sessionEnv",
  "tabs.get",
  "task.checkpointList",
  "task.get",
  "task.list",
])

function sameWhenRepeated(name: string, payload: unknown): boolean {
  const { ops, ask, source } = (payload ?? {}) as { ops?: { op: string }[]; ask?: string; source?: string }
  if (name === "tabs.apply") return ops?.every(({ op }) => op === "patch" || op === "seed") === true
  if (name === "task.rewind") return ask !== undefined
  if (name === "engine.reportEvent") return source === "stop"
  return READS.has(name)
}

export function askingAgain(daemon: DaemonRpc): DaemonRpc {
  return {
    subscribe: (opts) => daemon.subscribe(opts),
    onChannel: (channel, handler) => daemon.onChannel(channel, handler),
    async request<T>(...asked: Parameters<DaemonRpc["request"]>): Promise<T> {
      const ask = () => daemon.request<T>(...asked)
      const lost = (err: unknown) => {
        if (!DAEMON_GONE.test(why(err)) || !sameWhenRepeated(asked[0], asked[1])) throw err
      }
      try {
        return await ask()
      } catch (err) {
        lost(err)
      }
      try {
        return await ask()
      } catch (err) {
        lost(err)
      }
      const started = await connectOrStartDaemon()
      started.close()
      return ask()
    },
  }
}

export type TabPlace = Pick<RewindTab, "task" | "tabId" | "key">

export async function tabState(daemon: DaemonRpc, { task, tabId }: TabPlace): Promise<string | undefined> {
  return (await readActivityRegistry(daemon))?.tabs[task.id]?.[tabId]?.state
}

export const isBusy = (state: string | undefined): boolean => state !== undefined && ENGINE_BUSY.has(state)

const stillRunning = (tab: TabPlace, reason = "the session did not stop, so nothing was changed") =>
  new ApiError(reason, "ENGINE_STILL_RUNNING", {
    taskId: tab.task.id,
    tabId: tab.tabId,
  })

async function closeEngine(daemon: DaemonRpc, tab: TabPlace): Promise<void> {
  const busy = isBusy(await tabState(daemon, tab))
  const host = await ensureHostFor(tab.task.id, "no PTY host to stop the session in")
  try {
    const sessions = await listHostedSessionsOrNull(host.rpc)
    const unseen = "could not see what the session is running, so nothing was changed"
    if (!sessions) throw stillRunning(tab, unseen)
    const session = sessions.find((row) => row.key === tab.key && row.alive)
    if (session) {
      const [, ...started] = session.pid
        ? await treeOf(session.pid).catch(() => {
            throw stillRunning(tab, unseen)
          })
        : []
      if (started.includes(process.pid))
        throw stillRunning(
          tab,
          "a session cannot restart or take itself back while it runs; do it from the chat or another session",
        )
      const { ended } = await host.rpc.request<{ ended?: boolean }>("pty.kill", {
        key: tab.key,
        wait: true,
        reason: "rove-replace",
      })
      signal(started, "SIGKILL")
      if (ended === false) throw stillRunning(tab)
    }
  } finally {
    host.close()
  }
  const report = (what: object) =>
    daemon.request("engine.reportEvent", { ...what, taskId: tab.task.id, tabId: tab.tabId })
  const stopped = () => report({ source: "stop" }).then(() => {})
  await (busy ? report({ kind: "turn-interrupted" }).catch(stopped) : stopped()).catch(() => {})
}

export const patchTab = (daemon: DaemonRpc, tab: TabPlace, set: Record<string, unknown>, unset: readonly string[]) =>
  applyTabOps(daemon, tab.task.id, [{ op: "patch", id: tab.tabId, set, unset }])

export async function moveSession(ctx: VerbContext, client: DaemonRpc, tab: RewindTab, move: Move): Promise<Moved> {
  const daemon = askingAgain(client)
  const reopens = move.session !== undefined || isBusy(await tabState(daemon, tab))
  if (!reopens) return relocate(ctx, daemon, tab, move, false)
  return whileClosed(daemon, tab, () => relocate(ctx, daemon, tab, move, true))
}

export async function whileClosed<T>(daemon: DaemonRpc, tab: TabPlace, work: () => Promise<T>): Promise<T> {
  return whileReopening(daemon, tab, async () => {
    await closeEngine(daemon, tab)
    return work()
  })
}

export async function whileReopening<T>(
  daemon: DaemonRpc,
  tab: TabPlace,
  work: () => Promise<T>,
  updating = false,
): Promise<T> {
  const mark = async () =>
    void (await patchTab(daemon, tab, { reopening: Date.now(), ...(updating && { updating }) }, []))
  await mark()
  let marked = Promise.resolve()
  const again = setInterval(() => {
    marked = marked.then(mark).catch(() => {})
  }, MARK_EVERY_MS)
  try {
    return await work()
  } finally {
    clearInterval(again)
    await marked
    await patchTab(daemon, tab, {}, ["reopening", "updating"]).catch(() => {})
  }
}

export async function finishPending(daemon: DaemonRpc, tab: RewindTab, rewind: Rewind): Promise<Rewind> {
  const { pending, ...made } = rewind
  if (!pending) return made
  const { checkpoints } = await daemon.request<{ checkpoints: CheckpointRecord[] }>("task.checkpointList", {
    taskId: tab.task.id,
  })
  const who = tabKey(tab.task.id, tab.tabId)
  const undo = checkpoints.find((c) => c.kind === "undo" && c.who === who && Date.parse(c.at) >= made.at)
  return undo ? { ...made, back: { ...made.back, files: undo.n } } : made
}

async function filesHalfMoved(daemon: DaemonRpc, tab: RewindTab, since: number, err: unknown) {
  if (FILES_UNTOUCHED.test(why(err))) return { left: / could not be put back /.test(why(err)) }
  const { checkpoints } = await daemon.request<{ checkpoints: CheckpointRecord[] }>("task.checkpointList", {
    taskId: tab.task.id,
  })
  const undo = checkpoints.findLast((c) => c.kind === "undo" && Date.parse(c.at) >= since)
  return { undo: undo?.n, left: false }
}

async function relocate(
  ctx: VerbContext,
  daemon: DaemonRpc,
  tab: RewindTab,
  move: Move,
  reopens: boolean,
): Promise<Moved> {
  const { task, tabId, worktree } = tab
  const files = (payload: object) =>
    daemon.request<RewindResult>("task.rewind", { taskId: task.id, tabId, force: true, ask: randomUUID(), ...payload })
  const patch = (set: Record<string, unknown>, unset: readonly string[]) => patchTab(daemon, tab, set, unset)
  const revive = () =>
    ctx.runtime.reviveTab(daemon, promptTargetOf(task, { worktreePath: worktree }), tabId, worktree, {
      replaceExited: true,
      awaitEngine: true,
      reopening: true,
    })

  const current = (await readDaemonTabs(daemon, task.id))?.tabs.find((row) => row.id === tabId)
  const row = (current?.kind === "engine" ? current : tab.row) as EngineTab
  const from = row.sessionId ?? tab.history?.sessionId ?? null
  const to = move.session?.to
  const began = Date.now()
  let undo: number | undefined
  let filesFailed: unknown
  let patched = false
  const recorded = (back: Rewind["back"]) => move.record(back).slice(-KEPT_REWINDS)
  const conversation = move.session ? { sessionId: from } : {}
  try {
    if (move.files && move.isNew) {
      patched = true
      const [last, ...earlier] = [...recorded(conversation)].reverse()
      if (last) await patch({ rewinds: [...earlier.reverse(), { ...last, pending: true }] }, [])
    }
    const done = move.files
      ? await files(move.files).catch((err: unknown) => {
          filesFailed = err
          throw err
        })
      : undefined
    undo = done?.undo.n
    const rewinds = recorded({ ...conversation, ...(undo ? { files: undo } : {}) })
    patched = true
    const session = to ? { sessionId: to, spawned: true } : {}
    await patch(
      { ...session, rewinds },
      move.session ? ["forkFrom", "initialPrompt", ...(to ? [] : ["sessionId", "spawned"])] : [],
    )
    if (move.session) moveBotChain(tab, from, to ?? null)
    if (reopens) {
      const revived = await revive()
      if (to && !revived.resumed) throw new Error("the engine did not open the shortened conversation")
    }
    return {
      ...(move.session ? { sessionId: to } : {}),
      files: done?.files ?? [],
      ...(done?.aside ? { aside: done.aside } : {}),
    }
  } catch (err) {
    const failed: string[] = []
    const attempt = (what: string, step: () => Promise<unknown>) =>
      step().catch((again: unknown) => failed.push(`${what}: ${why(again)}`))
    if (filesFailed !== undefined)
      await attempt("the files (`checkpoint-list` shows the undo point that holds them)", async () => {
        const half = await filesHalfMoved(daemon, tab, began, filesFailed)
        undo = half.undo
        if (half.left) throw new Error("some are still changed")
      })
    if (undo !== undefined)
      await attempt(`files (checkpoint ${undo} holds them)`, () => files({ to: undo, undo: true }))
    if (patched) {
      await attempt("the tab", async () => {
        const { set, unset } = fieldsBack(row, MOVED)
        await patch(set, unset)
        if (move.session) moveBotChain(tab, to ?? null, from)
      })
    }
    if (reopens) await attempt("the session", revive)
    const after = failed.length === 0 ? "everything was put back as it was" : `could not put back ${failed.join("; ")}`
    const code = /^(PLAN_CHANGED|CHECKPOINT_REFUSED|CHECKPOINT_UNREACHABLE)/.exec(why(err))?.[1] ?? "REWIND_FAILED"
    throw new ApiError(`${why(err)} — ${after}`, code, { taskId: task.id, tabId })
  }
}

export function newRewind(text: string): Omit<Rewind, "back"> {
  const line = text.replace(/\s+/g, " ").trim()
  return { id: randomUUID().slice(0, 8), at: Date.now(), text: line.slice(0, LABEL_CHARS) }
}

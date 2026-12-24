import { realpath } from "node:fs/promises"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import type { NewFolder } from "@sma1lboy/rove-core/engine/history/conversation-cut.ts"
import { FORK_UNSUPPORTED_CODE } from "@sma1lboy/rove-core/orchestrator/errors.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { patchSeededTab } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { tabKey } from "@sma1lboy/rove-daemon/daemon/activity/open-turns.ts"
import { checkpointAfter, checkpointBefore } from "@sma1lboy/rove-daemon/daemon/checkpoints/turn-snapshots.ts"
import type { CheckpointRecord, LargeFiles } from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { daemonOf, promptTargetOf } from "../handlers/handler-helpers.ts"
import { F } from "../verbs/flags.ts"
import { ApiError, type VerbContext, type VerbSpec } from "../verbs/types.ts"
import {
  type EndPoint,
  type RewindTab,
  codeOf,
  pointAfter,
  rewindPoint,
  rewindTab,
  sentAround,
} from "./rewind-point.ts"
import { isBusy, tabState } from "./rewind-session.ts"

type Files = "then" | "now" | "shared"

interface FilesFrom {
  readonly files: Files
  readonly n?: number
  readonly large?: LargeFiles
}

async function checkpointFor(daemon: DaemonRpc, tab: RewindTab, { at, turn }: EndPoint): Promise<FilesFrom> {
  const { task, tabId } = tab
  const sent = await sentAround(tab, at, turn?.from)
  try {
    const { checkpoints } = await daemon.request<{ checkpoints: CheckpointRecord[] }>("task.checkpointList", {
      taskId: task.id,
    })
    const who = tabKey(task.id, tabId)
    const then = turn
      ? checkpointAfter(checkpoints, who, turn, at, sent)
      : at !== undefined && checkpointBefore(checkpoints, who, at, sent)
    if (then) return { files: "then", n: then.n, large: then.large }
    const { checkpoint } = await daemon.request<{ checkpoint: CheckpointRecord }>("task.checkpoint", {
      taskId: task.id,
      tabId,
    })
    return { files: "now", n: checkpoint.n, large: checkpoint.large }
  } catch (err) {
    if (codeOf(err) !== "NOT_CHECKPOINTABLE") throw err
    return { files: "shared" }
  }
}

async function newTask(
  daemon: DaemonRpc,
  { task }: RewindTab,
  from: FilesFrom,
): Promise<{ task: SerializedTask; files: Files }> {
  const engine = {
    vendor: task.vendor,
    command: task.command,
    effort: task.modelEffort,
    model: task.model,
    profile: task.profile,
  }
  if (from.n !== undefined) {
    try {
      const made = await daemon.request<{ task: SerializedTask }>("task.create", {
        repo: task.repo,
        forkFrom: task.id,
        forkAt: from.n,
        ...engine,
      })
      return { task: made.task, files: from.files }
    } catch (err) {
      if (codeOf(err) !== FORK_UNSUPPORTED_CODE) throw err
    }
  }
  const { task: child } = await daemon.request<{ task: SerializedTask }>("task.spawn", {
    parentTaskId: task.id,
    worktree: false,
    title: `${task.title} (fork)`,
    ...engine,
  })
  return { task: child, files: "shared" }
}

async function folderOf(from: SerializedTask, to: SerializedTask, cwd: string): Promise<NewFolder | undefined> {
  if (from.worktreePath === to.worktreePath) return undefined
  const real = (dir: string) => realpath(dir).catch(() => dir)
  const [was, sub] = [taskCwd(from), to.cwdSubpath ?? ""]
  const top = sub && was.endsWith(sub) ? was.slice(0, -sub.length).replace(/[\\/]$/, "") : was
  const [old, root] = await Promise.all([real(top), real(to.worktreePath)])
  return { cwd: await real(cwd), from: [top, old], to: root }
}

async function fill(
  ctx: VerbContext,
  daemon: DaemonRpc,
  tab: RewindTab,
  made: SerializedTask,
  conversation: EndPoint["conversation"],
) {
  const cwd = taskCwd(made)
  const sessionId = conversation.available ? await conversation.cut(await folderOf(tab.task, made, cwd)) : null
  const { vendor, engineCommand } = tab.row
  await patchSeededTab(
    daemon,
    made.id,
    "tab-1",
    {
      ...(vendor ? { vendor } : {}),
      ...(engineCommand ? { engineCommand } : {}),
      ...(sessionId ? { sessionId, spawned: true } : {}),
    },
    [],
  )
  return async () => {
    const target = promptTargetOf(made, { worktreePath: cwd })
    const { resumed } = await ctx.runtime.reviveTab(daemon, target, "tab-1", cwd, { awaitEngine: true })
    if (sessionId && !resumed) throw new Error("the engine did not open the copied conversation")
  }
}

async function forkFrom(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const tab = await rewindTab(daemon, ctx.args.require("task-id"), ctx.args.require("tab"))
  const ref = ctx.args.require("message")
  const through = ctx.args.bool("through") === true
  const point: EndPoint = through ? await pointAfter(tab, ref) : await rewindPoint(tab, ref)
  if (point.at === undefined && isBusy(await tabState(daemon, tab)))
    throw new ApiError("that turn is still running; fork from it once it ends", "TASK_BUSY", { taskId: tab.task.id })
  const from = await checkpointFor(daemon, tab, point)
  const { conversation } = point
  if (from.files === "shared" && !conversation.available)
    throw new ApiError("neither the conversation nor the files can be copied from there", conversation.reason)
  const { task: made, files } = await newTask(daemon, tab, from)
  let start: () => Promise<void>
  try {
    start = await fill(ctx, daemon, tab, made, conversation)
  } catch (err) {
    const drop = { taskId: made.id, force: true, ...(files === "shared" ? {} : { deleteBranch: true }) }
    await daemon.request("task.delete", drop).catch(() => undefined)
    throw err
  }
  const failed = await start().then(
    () => undefined,
    (err: unknown) => (err instanceof Error ? err.message : String(err)),
  )
  return {
    taskId: made.id,
    tabId: "tab-1",
    worktreePath: made.worktreePath,
    ...(point.prompt ? { text: point.prompt } : {}),
    files,
    ...(files !== "shared" && from.large ? { large: from.large } : {}),
    conversation: conversation.available ? { available: true } : { available: false, reason: conversation.reason },
    started: failed === undefined,
    ...(failed ? { reason: failed } : {}),
  }
}

export const FORK_FROM_VERB: VerbSpec = {
  name: "fork-from",
  brief: "Start a new session from one of a session's messages.",
  group: "create",
  summary:
    "Start a new session that holds the conversation up to a message and the files as they were then, in a worktree and branch of its own. The original session is not touched, and may keep running. Without --through the copy ends just before the message, whose text comes back as `text` to edit and send; with it the copy also holds that message and its whole answer. Returns { taskId, tabId, worktreePath, text?, files, large?, conversation: { available, reason? }, started, reason? }. `files` is `then` (as they were), `now` (no snapshot is left from then, so as they are) or `shared` (this session has no worktree of its own or spans several repos, so the new one works in the same folder). Conversations: Claude and Codex; another engine starts empty. Gitignored files and nested repositories are not part of a snapshot. `large` ({ count, names }) lists files too large for the snapshot: a new one is not in the new session, a tracked one is there without its uncommitted changes. `started: false` means the session exists but its engine did not come up; `tab-revive` opens it.",
  flags: [
    F.taskId(),
    {
      name: "tab",
      type: "string",
      required: true,
      placeholder: "TAB",
      description: "The tab the message is in, from `get-task` .tabs[].id.",
    },
    {
      name: "message",
      type: "string",
      required: true,
      placeholder: "REF",
      description: "A sent message's `.ref`, from `read-output` .history.messages[].",
    },
    {
      name: "through",
      type: "bool",
      description: "Keep the message and its answer too, instead of stopping before it.",
    },
  ],
  handler: forkFrom,
}

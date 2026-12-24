import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { type CommandOwner, commandsRunning } from "@sma1lboy/rove-core/engine/session/background-running.ts"
import { withDeliveryLock } from "@sma1lboy/rove-core/engine/session/delivery-lock.ts"
import { applyTabOps } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { type Rewind, flippableRewinds } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import type { RewindResult } from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { F } from "../verbs/flags.ts"
import { ApiError, type VerbContext, type VerbSpec, helpStep } from "../verbs/types.ts"
import { type Part, type RewindTab, filePlan, rewindPoint, rewindTab, sentAround } from "./rewind-point.ts"
import { type Move, finishPending, isBusy, moveSession, newRewind, tabState } from "./rewind-session.ts"

const LOCK_WAIT_MS = 60_000

interface QueueItem {
  readonly id: string
  readonly text: string
}

const withoutPlan = (part: Part<object>): Part<object> =>
  part.available ? { available: true } : { available: false, reason: part.reason }

function badFlag(message: string): ApiError {
  return new ApiError(message, "BAD_FLAG", helpStep("rewind"))
}

async function undoOf(daemon: DaemonRpc, tab: RewindTab, id: string): Promise<Rewind> {
  const rewind = flippableRewinds(tab.row.rewinds).find((r) => r.id === id)
  if (rewind) return finishPending(daemon, tab, rewind)
  throw new ApiError(`${id} is not a rewind this tab can take back`, "REWIND_NOT_FOUND", {
    taskId: tab.task.id,
    tabId: tab.tabId,
  })
}

async function preview(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const tab = await rewindTab(daemon, ctx.args.require("task-id"), ctx.args.require("tab"))
  const undo = ctx.args.str("undo")
  const includeHand = ctx.args.bool("include-hand") === true
  const running = isBusy(await tabState(daemon, tab))
  const engine = { id: tab.tabId, vendor: tab.row.vendor, sessionId: tab.history?.sessionId }
  const commands = await commandsRunning(tab.task as CommandOwner, [engine]).catch(() => "unknown")
  const leftRunning = commands === true ? { commands: true } : {}
  const files = (part: Awaited<ReturnType<typeof filePlan>>) =>
    part.available
      ? {
          available: true,
          token: part.plan.token,
          commits: part.plan.commits,
          pushed: part.plan.pushed,
          list: part.plan.files,
          ...(part.plan.old ? { old: true } : {}),
          ...(part.plan.repos ? { repos: part.plan.repos } : {}),
          ...(part.plan.large ? { large: part.plan.large } : {}),
          ...(part.plan.cut ? { cut: part.plan.cut } : {}),
          ...(part.plan.aside ? { aside: part.plan.aside } : {}),
        }
      : part
  if (undo) {
    const { back, text } = await undoOf(daemon, tab, undo)
    const part = back.files ? await filePlan(daemon, tab, { to: back.files, undo: true }, includeHand) : null
    return {
      text,
      running,
      ...leftRunning,
      conversation: { available: back.sessionId !== undefined },
      files: part ? files(part) : { available: false, reason: "NOTHING_CHANGED" },
    }
  }
  const point = await rewindPoint(tab, ctx.args.require("message"))
  return {
    text: point.prompt,
    at: point.at,
    running,
    ...leftRunning,
    conversation: withoutPlan(point.conversation),
    files: files(await filePlan(daemon, tab, { before: point.at, sent: await sentAround(tab, point.at) }, includeHand)),
  }
}

async function moving(ctx: VerbContext, daemon: DaemonRpc, tab: RewindTab, move: Move) {
  const where = { taskId: tab.task.id, tabId: tab.tabId }
  const aside = (more: object) => daemon.request<{ items: QueueItem[] }>("queue.setAside", { ...where, ...more })
  const { items } = move.session ? await aside({}) : { items: [] }
  const queued = items.map(({ id, text }) => ({ id, text }))
  try {
    return { ...(await moveSession(ctx, daemon, tab, move)), queued }
  } catch (err) {
    const back = queued.length === 0 || (await aside({ bringBack: queued.map((item) => item.id) }).catch(() => null))
    if (!back && err instanceof ApiError) throw new ApiError(err.message, err.code, { ...err.data, queued })
    throw err
  }
}

async function takeBack(ctx: VerbContext, daemon: DaemonRpc, tab: RewindTab, id: string): Promise<unknown> {
  const includeHand = ctx.args.bool("include-hand") === true
  const rewind = await undoOf(daemon, tab, id)
  const { sessionId, files } = rewind.back
  const all = tab.row.rewinds ?? []
  const place = all.findIndex((r) => r.id === id)
  if (sessionId === undefined && !files) {
    await applyTabOps(daemon, tab.task.id, [
      { op: "patch", id: tab.tabId, set: { rewinds: all.toSpliced(place, 1) }, unset: [] },
    ])
    return { taskId: tab.task.id, tabId: tab.tabId, undone: id, files: [], queued: [] }
  }
  const moved = await moving(ctx, daemon, tab, {
    ...(sessionId !== undefined ? { session: { to: sessionId } } : {}),
    ...(files ? { files: { to: files, undo: true, ...(includeHand ? { includeHand } : {}) } } : {}),
    record: (back) => {
      const { undone, ...rest } = rewind
      return [...all.slice(0, place), { ...rest, at: Date.now(), ...(undone ? {} : { undone: true }), back }]
    },
  })
  return { taskId: tab.task.id, tabId: tab.tabId, ...(rewind.undone ? { redone: id } : { undone: id }), ...moved }
}

async function goBack(ctx: VerbContext, daemon: DaemonRpc, tab: RewindTab, ref: string): Promise<unknown> {
  const only = ctx.args.str("only")
  if (only !== undefined && only !== "files" && only !== "conversation")
    throw badFlag("--only is files or conversation")
  const includeHand = ctx.args.bool("include-hand") === true
  const expect = ctx.args.str("expect")
  const point = await rewindPoint(tab, ref)
  const part =
    only === "conversation"
      ? null
      : await filePlan(daemon, tab, { before: point.at, sent: await sentAround(tab, point.at) }, includeHand)
  if (only === "files" && part && !part.available)
    throw new ApiError("the files cannot be taken back to that message", part.reason, { taskId: tab.task.id })
  if (only === "conversation" && !point.conversation.available)
    throw new ApiError("the conversation cannot be taken back to that message", point.conversation.reason)
  const plan = part?.available ? part.plan : undefined
  if (part && expect !== undefined && expect !== plan?.token)
    throw new ApiError("files were edited since the preview; look at the new list first", "PLAN_CHANGED")
  const reverts = plan?.files.some((file) => file.reverts) === true
  const session = only !== "files" && point.conversation.available ? { to: await point.conversation.cut() } : undefined
  if (!session && !reverts)
    throw new ApiError("nothing has changed since that message", "NOTHING_CHANGED", { taskId: tab.task.id })
  const made = newRewind(point.prompt)
  const kept = (tab.row.rewinds ?? []).filter((r) => !r.undone)
  const earlier = (await Promise.all(kept.map((r) => finishPending(daemon, tab, r)))).filter(
    ({ back }) => back.sessionId !== undefined || back.files,
  )
  const moved = await moving(ctx, daemon, tab, {
    ...(session ? { session } : {}),
    ...(plan && reverts
      ? {
          files: {
            to: plan.target.n,
            ...(includeHand ? { includeHand: true as const } : {}),
            ...(expect ? { expect } : {}),
          },
        }
      : {}),
    isNew: true,
    record: (back) => [...earlier, { ...made, back }],
  })
  return { taskId: tab.task.id, tabId: tab.tabId, ...moved, ...(session ? { text: point.prompt } : {}) }
}

async function rewind(ctx: VerbContext): Promise<unknown> {
  const taskId = ctx.args.require("task-id")
  const daemon = daemonOf(ctx)
  const [to, message, undo] = [ctx.args.int("to"), ctx.args.str("message"), ctx.args.str("undo")]
  if ([to, message, undo].filter((v) => v !== undefined).length !== 1)
    throw badFlag("pass one of --message, --undo or --to")
  if (to !== undefined) {
    const force = ctx.args.bool("force") === true ? { force: true } : {}
    return { taskId, ...(await daemon.request<RewindResult>("task.rewind", { taskId, to, ...force })) }
  }
  const tabId = ctx.args.str("tab")
  if (!tabId) throw badFlag("--message and --undo need --tab")
  const go = async () => {
    const tab = await rewindTab(daemon, taskId, tabId)
    return undo ? takeBack(ctx, daemon, tab, undo) : goBack(ctx, daemon, tab, message as string)
  }
  return withDeliveryLock(`${taskId}::${tabId}::replace`, go, { timeoutMs: LOCK_WAIT_MS })
}

const TAB_FLAG = {
  name: "tab",
  type: "string",
  placeholder: "TAB",
  description: "The tab the message is in, from `get-task` .tabs[].id.",
} as const
const MESSAGE_FLAG = {
  name: "message",
  type: "string",
  placeholder: "REF",
  description: "A sent message's `.ref`, from `read-output` .history.messages[].",
} as const
const UNDO_FLAG = {
  name: "undo",
  type: "string",
  placeholder: "ID",
  description: "A rewind to take back (or, once taken back, to do again): the id in the tab's `rewinds`.",
} as const
const HAND_FLAG = {
  name: "include-hand",
  type: "bool",
  description: "Also take back files only a person edited; they are kept otherwise.",
} as const

export const REWIND_VERBS: readonly VerbSpec[] = [
  {
    name: "rewind-preview",
    brief: "Show what going back to before a message would take back.",
    group: "worktree",
    summary:
      "Show what `rewind --message` (or `--undo`) would do, changing nothing. Returns { text, at, running, commands?, conversation: { available, reason? }, files: { available, reason?, token, commits, pushed, list, old?, large?, repos?, cut?, aside? } }. Each `list` entry is { path, change, owner, reverts, staged?, added?, removed? }: `owner` is mine (this session), mixed (this session and a person), hand (only a person), other (another session, or unclear in a shared folder), upstream (came in with a pull), ignored (gitignored now or then, in a nested repository, or too large for a snapshot) or missing (a Git LFS file whose content is not on that computer); only mine and mixed go back unless --include-hand. `commands: true` means background commands the session started are running and stop with it. `commits` were made since and stay, `pushed` of them are on a remote. `staged` means a staged version differing from the file on disk goes too, and undoing brings it back. `old` means an older Rove took the snapshot: files created since are kept, and line endings or permissions may change. `large` ({ count, names }, at most 20 names) lists files too large for a snapshot, now or then: they stay as they are. `repos` names submodules and nested repositories that changed: their content, commit and staged entry stay as they are, and `.gitmodules` stays when one was added or removed. `cut` is the checkpoint an earlier rewind saved before it broke off; files someone changed since were left alone, and it holds them as they were. `aside` lists files kept from an earlier rewind because a program was still writing them.",
    flags: [F.taskId(), { ...TAB_FLAG, required: true }, MESSAGE_FLAG, UNDO_FLAG, HAND_FLAG],
    handler: preview,
  },
  {
    name: "rewind",
    brief: "Take a session back to before one of its messages, or its files to a checkpoint.",
    group: "worktree",
    summary:
      "With --tab and --message: take the files this session changed, and its conversation, back to before that message. A running turn is stopped first; if it does not stop, nothing changes. The conversation continues in a shortened copy, so the original stays. Branch, HEAD and commits never move. Files of other sessions, gitignored files and files only a person edited are kept (see `rewind-preview`). `--undo <id>` takes a rewind back, files and conversation both. Conversations: Claude and Codex; other engines take back files only. Returns { sessionId?, text?, files, queued, aside? }: `text` is the message; `queued` lists prompts that were waiting, as { id, text }: they are not sent, and stay in `queue-list` as `aside` until `queue-cancel` takes each out. With --to: restore every file to checkpoint N of the workspace owner, conversation untouched; the staged files come back with an undo point; refused with TASK_BUSY while an engine in the workspace is mid-turn, unless --force. Returns { target, undo, uncaptured, already?, aside? }; `rewind --to <undo.n>` goes back. If the connection drops, ask again: it answers `already: true` when the files had gone back, and otherwise puts everything back first and starts over.",
    flags: [
      F.taskId(),
      TAB_FLAG,
      MESSAGE_FLAG,
      UNDO_FLAG,
      { name: "to", type: "int", placeholder: "N", description: "Checkpoint number from `checkpoint-list`." },
      {
        name: "only",
        type: "string",
        placeholder: "files|conversation",
        description: "Take back just one of the two. Default: both.",
      },
      HAND_FLAG,
      {
        name: "expect",
        type: "string",
        placeholder: "TOKEN",
        description: "The preview's `.files.token`; refused with PLAN_CHANGED when files were edited by hand since.",
      },
      { name: "force", type: "bool", description: "With --to: rewind even while an engine is running." },
    ],
    handler: rewind,
  },
]

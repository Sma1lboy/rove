import { randomUUID } from "node:crypto"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { handOver } from "@sma1lboy/rove-core/engine/headless/hand-over.ts"
import {
  defersOpenCard,
  headlessControlPath,
  headlessLivePath,
  readHeadlessLive,
  sendHeadlessControl,
} from "@sma1lboy/rove-core/engine/headless/live.ts"
import { openQuestion } from "@sma1lboy/rove-core/engine/headless/question.ts"
import type { NoteTarget } from "@sma1lboy/rove-core/engine/hooks/doc-note.ts"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { canonicalEngineTab } from "@sma1lboy/rove-daemon/daemon/stores/engine-tabs.ts"
import { readActivityRegistry } from "../../tabs/activity-view.ts"
import { F } from "../../verbs/flags.ts"
import { ApiError, type DeliveredPrompt, type VerbContext, type VerbSpec, helpStep } from "../../verbs/types.ts"
import { simpleRpc } from "../handler-helpers.ts"
import { interruptOne, interruptSequenceFor } from "./handlers-interrupt.ts"

interface QueueAddReply {
  readonly queued: boolean
  readonly item?: { readonly id: string; readonly tabId: string }
  readonly position?: number
}

const holds = (ctx: VerbContext): boolean => ctx.args.bool("queue") === true || ctx.args.bool("interrupt") === true

const assertsOwnTurn = (ctx: VerbContext): boolean =>
  ctx.args.bool("replace") === true || ctx.args.bool("if-runnable") === true || ctx.args.bool("respawn") === true

export function assertQueueFlags(ctx: VerbContext): void {
  if (!holds(ctx)) return
  const clash = ctx.args.bool("replace")
    ? "--replace"
    : ctx.args.bool("if-runnable")
      ? "--if-runnable"
      : ctx.args.bool("respawn")
        ? "--respawn"
        : null
  if (clash)
    throw new ApiError(
      `${ctx.args.bool("interrupt") ? "--interrupt" : "--queue"} waits for a running turn; it does not combine with ${clash}`,
      "BAD_FLAG",
      helpStep("send"),
    )
}

export const targetTab = (task: SerializedTask, tab: string | undefined): string | undefined =>
  tab ?? canonicalEngineTab(readTabsSnapshot(task.id)?.tabs ?? [])?.id

export function noteTarget(task: SerializedTask, tab: string | undefined): NoteTarget {
  const tabs = readTabsSnapshot(task.id)?.tabs ?? []
  const row = tab ? tabs.find(({ id }) => id === tab) : canonicalEngineTab(tabs)
  const tabId = row?.id ?? tab ?? "tab-1"
  const vendor = row?.kind === "engine" ? row.vendor : undefined
  return {
    taskId: task.id,
    tabId,
    engine: vendor ?? task.vendor,
    headless: readHeadlessLive(headlessLivePath(task.id, tabId)) !== null,
  }
}

export function hostTakes(ctx: VerbContext, task: SerializedTask, tab: string | undefined): "card" | "message" | null {
  const tabId = targetTab(task, tab)
  if (!tabId || assertsOwnTurn(ctx)) return null
  const live = readHeadlessLive(headlessLivePath(task.id, tabId))
  if (defersOpenCard(live)) return "card"
  return live?.took ? "message" : null
}

function writtenFor(ctx: VerbContext): { readonly own?: true; readonly ask?: string } {
  const ask = ctx.args.str("ask")
  if (ask === undefined) return {}
  return ask === "any" ? { own: true } : { own: true, ask: ask === "none" ? "" : ask }
}

const changed = (taskId: string, tabId: string | undefined) =>
  new ApiError("not sent: the question on screen changed before this message arrived", "QUESTION_CHANGED", {
    taskId,
    tabId,
  })

export async function giveToHost(
  ctx: VerbContext,
  task: SerializedTask,
  tab: string | undefined,
  text: string,
  peer = false,
): Promise<DeliveredPrompt | null> {
  const tabId = targetTab(task, tab)
  const live = tabId ? readHeadlessLive(headlessLivePath(task.id, tabId)) : null
  const written = writtenFor(ctx)
  if (!live?.took && written.ask !== undefined && written.ask !== openQuestion(live?.ask)) throw changed(task.id, tabId)
  if (!tabId || !live || (!live.took && (!defersOpenCard(live) || assertsOwnTurn(ctx)))) return null
  if (live.took) {
    const outcome = await handOver(task.id, tabId, {
      id: ctx.once ?? randomUUID(),
      text,
      ...written,
      ...(peer ? { peer } : {}),
    })
    if (outcome === "refused") throw changed(task.id, tabId)
    if (outcome === "unknown")
      throw new ApiError("the session did not say whether it took this message", "UNCONFIRMED", {
        taskId: task.id,
        tabId,
      })
  } else sendHeadlessControl(headlessControlPath(task.id, tabId), { op: "reply", text, ...written })
  const session = `${task.id}::${tabId}`
  return { session, pane: session, started: false, engineReady: true, delivered: true }
}

export async function queueIfBusy(
  ctx: VerbContext,
  daemon: DaemonRpc,
  task: SerializedTask,
  tab: string | undefined,
  text: string,
): Promise<object | null> {
  const tabId = targetTab(task, tab)
  if (!tabId) return null
  const live = readHeadlessLive(headlessLivePath(task.id, tabId))
  const askingOwner = !assertsOwnTurn(ctx) && live?.ask != null && !live.took
  if (!holds(ctx) && !askingOwner) return null
  const { ask } = writtenFor(ctx)
  if (ask !== undefined && ask !== openQuestion(live?.ask)) throw changed(task.id, tabId)
  const interrupt = ctx.args.bool("interrupt") === true
  if (interrupt) interruptSequenceFor(task)
  const reply = await daemon.request<QueueAddReply>("queue.add", {
    taskId: task.id,
    tabId,
    text,
    expectReport: ctx.args.bool("expect-report") === true,
    ...(ctx.once ? { once: ctx.once } : {}),
  })
  if (!reply.queued || !reply.item) return null
  const held = { ok: true, taskId: task.id, tabId, queued: true, queueId: reply.item.id, position: reply.position }
  if (!interrupt) return held
  const state = (await readActivityRegistry(daemon))?.tabs[task.id]?.[tabId]?.state
  if (state !== "running") return { ...held, interrupted: false, ...(state ? { state } : {}) }
  try {
    await interruptOne(ctx, task.id, tabId)
  } catch (err) {
    const back = await daemon
      .request<{ cancelled?: boolean; reason?: string }>("queue.cancel", { id: reply.item.id })
      .catch(() => null)
    if (back?.cancelled === false) return { ...held, interrupted: false }
    throw err
  }
  return { ...held, interrupted: true }
}

export const QUEUE_LIST_VERB: VerbSpec = {
  name: "queue-list",
  brief: "List the prompts `send --queue` is holding for busy tabs.",
  group: "read",
  summary:
    "Prompts `send --queue` is holding for a busy tab, oldest first: {items:[{id, taskId, tabId, text, expectReport, at, waits, lastError?, unsure?, restart?}]}. Each is pasted when its tab's turn ends, one per turn; `lastError` says why the last hand-over did not land (it stays at the head). `waits` says where it stands: `turn` (a running turn), `answer` (a question or menu), `limit` (a usage limit), `line` (prompts ahead of it), `engine` (the session is not running), `rest` (no turn is known to be running; it goes in once Rove sees the session at rest), `quiet` (the session has printed nothing for a while but its turn was never reported over, so nothing is sent by itself; `queue-send` sends it), `sending`, or `unsure`: Rove was cut off while it was going in, so it may have arrived and is never sent again by itself; check the session, then `queue-cancel` it; or `aside`: a rewind took it out of the line, so it is never sent and waits for its text to be taken. An item with `restart` is an engine restart asked for with `tab-engine`, not a prompt; it can also wait on `draft` (text typed into the engine's own box and not sent) or `commands` (commands still running). Held prompts survive a daemon restart.",
  flags: [F.taskId(false)],
  handler: async (ctx) =>
    simpleRpc(ctx, "queue.list", ctx.args.str("task-id") ? { taskId: ctx.args.str("task-id") } : {}),
}

export const QUEUE_EDIT_VERB: VerbSpec = {
  name: "queue-edit",
  brief: "Rewrite a prompt `send --queue` is holding, keeping its place in line.",
  group: "drive",
  summary:
    'Rewrite a prompt `send --queue` is holding (`queue-list` gives the id), keeping its id and its place in line: {edited:true, item} or {edited:false, reason:"not-found"|"pasting"|"unsure"}. `pasting` means its turn already came and the old text is going in; `unsure` means the old text may have arrived.',
  flags: [
    { name: "id", type: "string", required: true, placeholder: "q-N", description: "The held prompt's id." },
    F.prompt(true, "The new text, replacing the held prompt's."),
    F.promptFile(),
  ],
  handler: async (ctx) => {
    const text = ctx.args.promptText()
    if (text === undefined) throw new ApiError("pass --prompt or --prompt-file", "MISSING_FLAG", helpStep("queue-edit"))
    return simpleRpc(ctx, "queue.edit", { id: ctx.args.require("id"), text })
  },
}

export const QUEUE_CANCEL_VERB: VerbSpec = {
  name: "queue-cancel",
  brief: "Take back a prompt `send --queue` is holding.",
  group: "drive",
  summary:
    'Take back a prompt `send --queue` is holding (`queue-list` gives the id): {cancelled:true} or {cancelled:false, reason:"not-found"|"pasting"}. `pasting` means its turn already came and it is going in.',
  flags: [{ name: "id", type: "string", required: true, placeholder: "q-N", description: "The held prompt's id." }],
  handler: async (ctx) => simpleRpc(ctx, "queue.cancel", { id: ctx.args.require("id") }),
}

export const QUEUE_SEND_VERB: VerbSpec = {
  name: "queue-send",
  brief: "Send a prompt `send --queue` is holding for a quiet session now.",
  group: "drive",
  summary:
    "Send a held prompt now instead of waiting for the turn to be reported over (`queue-list` gives the id). For a prompt whose `waits` is `quiet` or `rest`: {sending:true}, or {sending:false, reason}, where `reason` is `not-found`, `pasting`, or what it still waits for. A running turn is never cut into; `interrupt` stops one.",
  flags: [{ name: "id", type: "string", required: true, placeholder: "q-N", description: "The held prompt's id." }],
  handler: async (ctx) => simpleRpc(ctx, "queue.send", { id: ctx.args.require("id") }),
}

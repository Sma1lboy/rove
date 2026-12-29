import { runsBot } from "../../contracts/bot-rows.ts"
import type { DaemonTask } from "../../contracts/contracts.ts"
import {
  PARTICIPANT_PENDING_MAX,
  PARTICIPANT_TEXT_MAX,
  type Participant,
  ParticipantError,
  type ParticipantQueueRow,
  type ParticipantRowWait,
  type ParticipantSessionState,
  type ParticipantView,
  participantText,
} from "../../contracts/participant-contracts.ts"
import { claimSend, noteSend } from "../../infra/sent-once.ts"
import { ptyScopeFor } from "../../pty/pty-alias.ts"
import { canonicalEngineTab } from "../../stores/engine-tabs.ts"
import type { Participants } from "../../stores/participants/participants.ts"
import type { PromptQueue, QueueRow } from "../../stores/prompt-queue.ts"
import { optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"
import { awaitingMenu } from "./handlers-queue.ts"

interface Seat {
  readonly one: Participant
  readonly tabId: string
  readonly queue: PromptQueue
}

function peopleOf(ctx: DaemonHandlerContext): Participants {
  if (ctx.from !== undefined)
    throw new ParticipantError("FORBIDDEN", "participants are only managed on the computer the session runs on")
  if (!ctx.participants) throw new ParticipantError("PARTICIPANT_UNSUPPORTED", "this daemon takes no participants")
  return ctx.participants
}

const unsupported = (why: string): never => {
  throw new ParticipantError("PARTICIPANT_UNSUPPORTED", why)
}

function speakingTab(ctx: DaemonHandlerContext, task: DaemonTask): string {
  if (runsBot(task.connector)) return unsupported("a bot chat takes no participants")
  const tab = canonicalEngineTab(ctx.tabs?.get(task.id).state?.tabs ?? [])
  if (!tab) return unsupported("start the session once before inviting someone to take part")
  const vendor = "vendor" in tab && typeof tab.vendor === "string" ? tab.vendor : task.vendor
  if (!ctx.runtime.takesParticipants?.(vendor))
    return unsupported(
      "Rove cannot tell this engine's approval prompts from its message box, so nobody else can speak in it",
    )
  return tab.id
}

function openTask(ctx: DaemonHandlerContext, taskId: string): DaemonTask {
  const task = ctx.orch.getTask(taskId)
  if (!task || task.deletion || task.archived) throw new ParticipantError("PARTICIPANT_GONE", "this session is gone")
  return task
}

function seatOf(payload: Record<string, unknown>, ctx: DaemonHandlerContext): Seat {
  const one = peopleOf(ctx).get(requireString(payload, "id"))
  if (!one) throw new ParticipantError("PARTICIPANT_GONE", "the owner ended this invitation")
  if (!ctx.promptQueue) return unsupported("this daemon has no prompt queue")
  return { one, tabId: speakingTab(ctx, openTask(ctx, one.taskId)), queue: ctx.promptQueue }
}

function say(payload: Record<string, unknown>, ctx: DaemonHandlerContext): { id: string } {
  const { one, tabId, queue } = seatOf(payload, ctx)
  const raw = requireString(payload, "text")
  const text = raw.length > PARTICIPANT_TEXT_MAX * 2 ? "" : participantText(raw)
  if (!text || text.length > PARTICIPANT_TEXT_MAX)
    throw new ParticipantError("BAD_ARGS", `a message is 1 to ${PARTICIPANT_TEXT_MAX} characters`)
  const once = requireString(payload, "once").slice(0, 100)
  const key = `participant-${one.id}-${once}`
  const mine = queue.list(one.taskId).filter((item) => item.by?.id === one.id)
  const again = claimSend("daemon", key)
  if (again?.result) return again.result as { id: string }
  const kept = mine.find((item) => item.by?.once === once)
  if (kept) return { id: kept.id }
  try {
    if (mine.length >= PARTICIPANT_PENDING_MAX)
      throw new ParticipantError("PARTICIPANT_BUSY", "earlier messages are still waiting to go in")
    const by = { id: one.id, name: one.name, once }
    const added = queue.add({ taskId: one.taskId, tabId, text, by, atMenu: awaitingMenu(ctx, one.taskId, tabId) })
    if (!added.queued) throw new Error("the message was not queued")
    noteSend("daemon", key, { result: { id: added.item.id } })
    return { id: added.item.id }
  } catch (err) {
    noteSend("daemon", key, null)
    throw err
  }
}

function sessionState(ctx: DaemonHandlerContext, taskId: string, tabId: string): ParticipantSessionState {
  const state = ctx.activity.stateOf(taskId, tabId)
  if (state === "permission_needed" || awaitingMenu(ctx, taskId, tabId)) return "waiting-owner"
  if (state === "running") return "working"
  const alive = ctx.rowStatus?.list().tasks[taskId]?.tabs[tabId]?.alive
  return state === "error" || state === "dead" || state === "rate_limited" || !alive ? "stopped" : "idle"
}

export function participantWait(item: QueueRow): ParticipantRowWait | undefined {
  if (item.unsure) return "unsure"
  if (item.waits === "sending") return item.lastError === undefined ? "sending" : "retrying"
  if (item.waits === "answer") return "waiting-owner"
  if (item.waits === "draft") return "draft"
  if (item.waits === "turn") return "working"
  if (item.waits === "limit") return "limit"
  if (item.waits === "engine" || item.waits === "commands") return "held"
  return undefined
}

function rowFor(me: string, item: QueueRow): ParticipantQueueRow {
  const waits = participantWait(item)
  const base = {
    id: item.id,
    at: item.at,
    ...(item.waits === "sending" ? { sending: true as const } : {}),
    ...(item.unsure ? { unsure: true as const } : {}),
    ...(waits ? { waits } : {}),
  }
  if (item.by) {
    const { id, name } = item.by
    return { ...base, from: id === me ? "me" : "participant", name, text: item.text }
  }
  if (item.notice || item.restart || /^\s*\[rove /i.test(item.text)) return { ...base, from: "rove" }
  return { ...base, from: "owner", text: item.text }
}

function view({ one, tabId, queue }: Seat, ctx: DaemonHandlerContext): ParticipantView {
  const rows = queue.rows(one.taskId).filter((item) => item.tabId === tabId && !item.aside)
  return { state: sessionState(ctx, one.taskId, tabId), rows: rows.map((item) => rowFor(one.id, item)) }
}

export const PARTICIPANT_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "participant.invite",
    handle(payload, ctx) {
      const people = peopleOf(ctx)
      const task = openTask(ctx, requireString(payload, "taskId"))
      speakingTab(ctx, task)
      const key = { code: requireString(payload, "code"), sha256: requireString(payload, "sha256") }
      return { participant: people.invite(task.id, requireString(payload, "name"), key) }
    },
  },
  {
    name: "participant.list",
    async handle(payload, ctx) {
      const taskId = optionalString(payload, "taskId")
      const participants = peopleOf(ctx).list(taskId)
      if (!taskId) return { participants }
      try {
        const tabId = speakingTab(ctx, openTask(ctx, taskId))
        const skips = await ctx.runtime
          .skipsPrompts?.(taskId, tabId, ptyScopeFor(ctx.orch.listTasks(), taskId))
          .catch(() => false)
        return { participants, offered: true, ...(skips ? { skipsPrompts: true } : {}) }
      } catch (err) {
        if (err instanceof ParticipantError) return { participants, offered: false, reason: err.message }
        throw err
      }
    },
  },
  {
    name: "participant.end",
    handle(payload, ctx) {
      const id = requireString(payload, "id")
      const ended = peopleOf(ctx).end((one) => one.id === id)
      const landing = ctx.promptQueue?.list().some((item) => item.by?.id === id) === true
      return { ended: ended.length > 0, landing }
    },
  },
  { name: "participant.say", handle: say },
  {
    name: "participant.takeBack",
    handle(payload, ctx) {
      const { one, queue } = seatOf(payload, ctx)
      const id = requireString(payload, "queueId")
      if (!queue.list(one.taskId).some((item) => item.id === id && item.by?.id === one.id))
        return { cancelled: false, reason: "not-found" }
      return queue.cancel(id)
    },
  },
  {
    name: "participant.view",
    handle(payload, ctx) {
      return view(seatOf(payload, ctx), ctx)
    },
  },
]

import { runsBot } from "../../contracts/bot-rows.ts"
import {
  GATE_LOOK_MAX,
  GATE_PRESS_RUN,
  GATE_UNDO_MS,
  type Gate,
  type GateAnswerSurface,
  type GateLook,
  type GateOption,
  type GateStatus,
} from "../../contracts/gate-contracts.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import { ptyScopeFor } from "../../pty/pty-alias.ts"
import { workOf } from "../../spaces/space-jobs.ts"
import { type GateAnswerDelivery, armGateAnswerDelivery, countGateRaiseAsReport } from "../../stores/gate-deliveries.ts"
import { formatGateAnswer, takeUndeliveredGateAnswers } from "../../stores/gate-handoff.ts"
import type { GateSendEnd } from "../../stores/gates-store.ts"
import { optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"

const SURFACES: readonly GateAnswerSurface[] = ["tui", "bridge", "weixin", "cli"]
const STATUS_FILTERS: readonly (GateStatus | "all")[] = ["open", "answered", "withdrawn", "all"]

function parseOptions(raw: unknown): GateOption[] {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw new Error("options must be an array")
  return raw.map((entry) => {
    const o = entry as Partial<GateOption> | null
    if (!o || typeof o.key !== "string" || typeof o.label !== "string")
      throw new Error("each option needs a string key and label")
    return { key: o.key, label: o.label, ...(typeof o.detail === "string" && o.detail ? { detail: o.detail } : {}) }
  })
}

function optionalLook(payload: Record<string, unknown>): { look?: GateLook } {
  const look = payload.look
  if (look === undefined || look === null) return {}
  if (typeof look !== "object" || Array.isArray(look) || JSON.stringify(look).length > GATE_LOOK_MAX)
    throw new Error(`look must be an object of at most ${GATE_LOOK_MAX} characters of JSON`)
  return { look: look as GateLook }
}

const deliveryChains = new Map<string, Promise<unknown>>()

function deliverGateAnswer(ctx: DaemonHandlerContext, gate: Gate): Promise<boolean> {
  const tail = deliveryChains.get(gate.taskId) ?? Promise.resolve()
  const run = tail.then(() => pasteGateAnswer(ctx, gate))
  const next = run.catch(() => {})
  deliveryChains.set(gate.taskId, next)
  void next.then(() => {
    if (deliveryChains.get(gate.taskId) === next) deliveryChains.delete(gate.taskId)
  })
  return run
}

async function pasteGateAnswer(ctx: DaemonHandlerContext, { id }: Gate): Promise<boolean> {
  let ids = [id]
  let end: GateSendEnd = "undelivered"
  let armed: GateAnswerDelivery | null = null
  try {
    const gate = ctx.gates.get(id)
    const task = gate && ctx.orch.getTask(gate.taskId)
    if (!task || task.deletion || !task.worktreePath || gate.handoff !== "undelivered" || gate.status === "open")
      return false
    const owed = [...ctx.gates.undeliveredFor(gate.taskId, gate.tabId), gate]
    ids = owed.map((g) => g.id)
    const target = {
      id: task.id,
      vendor: task.vendor,
      command: task.command,
      worktreePath: task.worktreePath,
      scope: ptyScopeFor(ctx.orch.listTasks(), task.id),
    }
    armed = gate.forward === undefined ? await armGateAnswerDelivery(ctx, task, gate) : null
    const text = [...owed.map(formatGateAnswer), ...(armed ? [armed.footer] : [])].join("\n\n")
    await ctx.gates.startSending(ids)
    end = "unsure"
    const result = gate.tabId
      ? await ctx.runtime.deliverPromptToLiveEngineTabDetailed({ ...target, tabId: gate.tabId }, text)
      : await ctx.runtime.deliverPromptToLiveEngineDetailed(target, text)
    end = result.outcome === "delivered" ? "delivered" : "undelivered"
    if (armed && result.outcome === "delivered") await ctx.deliveries.setTab(armed.deliveryId, result.tabId)
  } catch (err) {
    logDaemonError("gate-answer-delivery", err)
  } finally {
    if (armed && end !== "delivered") await ctx.deliveries.cancel(armed.deliveryId).catch(() => {})
    await ctx.gates.endSending(ids, end)
  }
  return end === "delivered"
}

function sendInBackground(ctx: DaemonHandlerContext, gate: Gate): void {
  const sent = deliverGateAnswer(ctx, gate).then(
    () => {},
    (err) => logDaemonError("gate-answer-delivery", err),
  )
  ctx.track?.(sent)
}

async function tellSkipped(ctx: DaemonHandlerContext, gates: readonly Gate[]): Promise<void> {
  for (const { id, skipped } of gates) {
    if (ctx.gates.get(id)?.skipped !== skipped) continue
    const gate = await ctx.gates.claimAgain(id).catch(() => null)
    if (gate) await deliverGateAnswer(ctx, gate)
  }
}

export function tellSkippedLater(ctx: DaemonHandlerContext, gates: readonly Gate[] = ctx.gates.toldLater()): void {
  const asking = gates.filter(
    (gate) => gate.handoff === "undelivered" && !runsBot(ctx.orch.getTask(gate.taskId)?.connector),
  )
  if (asking.length === 0) return
  const last = Math.max(...asking.map((gate) => Date.parse(gate.skipped ?? "")))
  const tell = () => {
    const told = tellSkipped(ctx, asking).catch((err) => logDaemonError("gate-skip", err))
    ctx.track?.(told)
  }
  setTimeout(tell, Math.max(0, last + GATE_UNDO_MS + 1000 - Date.now())).unref()
}

const gateIds = (payload: Record<string, unknown>): string[] => {
  const ids = payload.gateIds
  if (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => typeof id !== "string"))
    throw new Error("gateIds must be strings")
  return ids as string[]
}

async function raiseGate(payload: Record<string, unknown>, ctx: DaemonHandlerContext, replaces: string | undefined) {
  const taskId = requireString(payload, "taskId")
  const task = ctx.orch.getTask(taskId)
  if (!task || task.deletion) throw new Error(`task not found: ${taskId}`)
  const recommended = optionalString(payload, "recommended")
  const context = optionalString(payload, "context")
  const forward = optionalString(payload, "forward")
  const group = optionalString(payload, "group")
  const gate = await ctx.gates.raise({
    taskId,
    tabId: optionalString(payload, "tabId") ?? null,
    question: requireString(payload, "question"),
    options: parseOptions(payload.options),
    ...(recommended ? { recommended } : {}),
    ...(context ? { context } : {}),
    ...(forward ? { forward } : {}),
    ...(group ? { group } : {}),
    ...optionalLook(payload),
    ...(replaces ? { replaces } : {}),
    ...(payload.approval === true ? { approval: true } : {}),
  })
  const same = replaces || forward ? [] : ctx.gates.sameQuestionOpen(gate).map((g) => g.id)
  const extra = same.length ? { sameQuestionOpen: same } : {}
  if (forward || replaces || payload.report === false) return { gate, ...extra }
  const reported = await countGateRaiseAsReport(ctx, gate)
  return { gate: reported ? await ctx.gates.attachDelivery(gate.id, reported.id) : gate, ...extra }
}

async function answerPress(ctx: DaemonHandlerContext, { press, answer }: Gate): Promise<boolean> {
  if (!press || !ctx.spaces) return false
  try {
    return await ctx.spaces.decide(press, answer?.option === GATE_PRESS_RUN, workOf(ctx))
  } catch (err) {
    logDaemonError("space-press", err)
    return false
  }
}

export const GATE_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "gate.raise",
    handle: (payload, ctx) => raiseGate(payload, ctx, undefined),
  },
  {
    name: "gate.replace",
    handle: (payload, ctx) => raiseGate(payload, ctx, requireString(payload, "replaces")),
  },
  {
    name: "gate.answer",
    async handle(payload, ctx) {
      const by = optionalString(payload, "by") ?? "cli"
      if (!SURFACES.includes(by as GateAnswerSurface)) throw new Error(`by must be one of ${SURFACES.join(", ")}`)
      const gateId = requireString(payload, "gateId")
      const option = optionalString(payload, "option")
      const text = optionalString(payload, "text")
      const gate = await ctx.gates.answer(gateId, {
        ...(option !== undefined ? { option } : {}),
        ...(text !== undefined ? { text } : {}),
        ...optionalLook(payload),
        by: by as GateAnswerSurface,
        claim: true,
      })
      if (gate.press) return { gate, delivered: await answerPress(ctx, gate) }
      if (gate.handoff === "delivered") return { gate, delivered: true }
      if (payload.background === true) {
        sendInBackground(ctx, gate)
        return { gate, delivered: false, pending: true }
      }
      const delivered = await deliverGateAnswer(ctx, gate)
      return { gate: ctx.gates.get(gateId) ?? gate, delivered }
    },
  },
  {
    name: "gate.resend",
    async handle(payload, ctx) {
      const gate = await ctx.gates.claimAgain(requireString(payload, "gateId"))
      sendInBackground(ctx, gate)
      return { gate, pending: true }
    },
  },
  {
    name: "gate.withdraw",
    async handle(payload, ctx) {
      return { gate: await ctx.gates.withdraw(requireString(payload, "gateId")) }
    },
  },
  {
    name: "gate.skip",
    async handle(payload, ctx) {
      const gates = await ctx.gates.skip(gateIds(payload))
      tellSkippedLater(ctx, gates)
      return { gates }
    },
  },
  {
    name: "gate.unskip",
    async handle(payload, ctx) {
      return { gates: await ctx.gates.unskip(gateIds(payload)) }
    },
  },
  {
    name: "gate.list",
    handle(payload, ctx) {
      const status = optionalString(payload, "status") ?? "open"
      if (!STATUS_FILTERS.includes(status as GateStatus | "all"))
        throw new Error(`status must be one of ${STATUS_FILTERS.join(", ")}`)
      const taskId = optionalString(payload, "taskId")
      const repo = optionalString(payload, "repo")
      const gates = ctx.gates
        .list({ status: status as GateStatus | "all", ...(taskId ? { taskId } : {}) })
        .filter((g) => repo === undefined || ctx.orch.getTask(g.taskId)?.repo === repo)
      return { gates }
    },
  },
  {
    name: "gate.takeUndelivered",
    handle(payload, ctx) {
      const handoff = takeUndeliveredGateAnswers(
        ctx.gates,
        requireString(payload, "taskId"),
        optionalString(payload, "tabId"),
      )
      return handoff ?? { text: null, gateIds: [] }
    },
  },
  {
    name: "gate.markDelivered",
    async handle(payload, ctx) {
      await ctx.gates.markDelivered(
        Array.isArray(payload.gateIds) && payload.gateIds.length === 0 ? [] : gateIds(payload),
      )
      return {}
    },
  },
]

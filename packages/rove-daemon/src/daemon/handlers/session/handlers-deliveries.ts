import {
  type Delivery,
  MAX_DELIVERIES_PER_TASK,
  RECENT_DELIVERIES_DEFAULT_LIMIT,
} from "../../contracts/delivery-contracts.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import { ptyScopeFor } from "../../pty/pty-alias.ts"
import { type DeliveryDeps, type DeliveryReportInput, reportDelivery } from "../../stores/delivery-ops.ts"
import { pasteToDispatcher, workerLabel } from "../../stores/dispatcher-notify.ts"
import { taskRetirer } from "../../tasks/retire-task.ts"
import { optionalNumber, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"

export function deliveryDepsOf(ctx: DaemonHandlerContext): DeliveryDeps {
  return {
    deliveries: ctx.deliveries,
    inbox: ctx.inbox,
    orch: ctx.orch,
    automations: ctx.automations,
    stopEngineTab: (taskId, tabId) =>
      ctx.runtime.stopTaskEngineTab(taskId, tabId, ptyScopeFor(ctx.orch.listTasks(), taskId)),
    retireTask: taskRetirer(ctx.orch, ctx.deletions),
  }
}

function evidenceOf(payload: Record<string, unknown>): string[] | undefined {
  const raw = payload.evidence
  if (raw === undefined) return undefined
  if (!Array.isArray(raw) || raw.some((item) => typeof item !== "string")) {
    throw new Error("evidence must be an array of strings")
  }
  return raw as string[]
}

export function reportInputOf(payload: Record<string, unknown>): DeliveryReportInput {
  const next = optionalString(payload, "next")
  const evidence = evidenceOf(payload)
  return {
    outcome: requireString(payload, "outcome") as DeliveryReportInput["outcome"],
    summary: requireString(payload, "summary"),
    ...(evidence ? { evidence } : {}),
    ...(next ? { next } : {}),
  }
}

async function tellDispatcher(ctx: DaemonHandlerContext, delivery: Delivery): Promise<void> {
  if (delivery.source !== "send" || !delivery.report) return
  const worker = ctx.orch.getTask(delivery.taskId)
  if (!worker) return
  const { outcome, summary } = delivery.report
  const line = summary.split("\n").find((l) => l.trim()) ?? summary
  const text = `[ROVE REPORT] ${workerLabel(worker)} ${outcome}: ${line.length > 280 ? `${line.slice(0, 279)}…` : line}`
  await pasteToDispatcher(ctx, worker, text, { to: delivery.from })
}

export function senderOf(payload: Record<string, unknown>): Delivery["from"] {
  const taskId = optionalString(payload, "fromTaskId")
  const tabId = optionalString(payload, "fromTabId")
  return taskId && tabId ? { taskId, tabId } : undefined
}

function optionalCount(payload: Record<string, unknown>, key: string): number | undefined {
  const value = optionalNumber(payload, key)
  if (value !== undefined && (!Number.isInteger(value) || value < 1))
    throw new Error(`${key} must be a positive integer`)
  return value
}

export const DELIVERY_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "delivery.arm",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      if (!ctx.orch.getTask(taskId)) throw new Error(`task not found: ${taskId}`)
      const delivery = await ctx.deliveries.arm({
        taskId,
        tabId: optionalString(payload, "tabId") ?? null,
        source: "send",
        promptHead: requireString(payload, "promptHead"),
        from: senderOf(payload),
      })
      return { deliveryId: delivery.id }
    },
  },
  {
    name: "delivery.settle",
    async handle(payload, ctx) {
      const deliveryId = requireString(payload, "deliveryId")
      if (payload.delivered !== true) return { cancelled: await ctx.deliveries.cancel(deliveryId) }
      const tabId = optionalString(payload, "tabId")
      if (tabId) await ctx.deliveries.setTab(deliveryId, tabId)
      return { cancelled: false }
    },
  },
  {
    name: "delivery.report",
    async handle(payload, ctx) {
      const deliveryId = requireString(payload, "deliveryId")
      const delivery = await reportDelivery(deliveryDepsOf(ctx), deliveryId, reportInputOf(payload))
      if (delivery) {
        const told = tellDispatcher(ctx, delivery).catch((err) => logDaemonError("dispatcher-notify", err))
        ctx.track?.(told)
      }
      return { delivery }
    },
  },
  {
    name: "delivery.list",
    handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const limit = optionalCount(payload, "limit")
      return {
        deliveries: ctx.deliveries.listForTask(
          taskId,
          Math.min(limit ?? MAX_DELIVERIES_PER_TASK, MAX_DELIVERIES_PER_TASK),
        ),
      }
    },
  },
  {
    name: "delivery.recent",
    handle(payload, ctx) {
      return ctx.deliveries.recent({
        taskId: optionalString(payload, "taskId"),
        sinceDays: optionalCount(payload, "sinceDays"),
        limit: optionalCount(payload, "limit") ?? RECENT_DELIVERIES_DEFAULT_LIMIT,
      })
    },
  },
]

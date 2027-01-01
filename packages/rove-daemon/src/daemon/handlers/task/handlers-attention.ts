import type { InboxAction } from "../../stores/attention-inbox.ts"
import { isRowTokenTone } from "../../tasks/row-tokens.ts"
import { optionalBoolean, optionalNumber, optionalString, requireNumber, requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

const INBOX_ACTIONS = ["read", "later", "restore", "handle", "resume", "resumeFailed", "hold"] as const

const isInboxAction = (action: string): action is InboxAction => (INBOX_ACTIONS as readonly string[]).includes(action)

export const ATTENTION_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "attention.dismissRoutine",
    async handle(payload, ctx) {
      await ctx.inbox.deleteRoutineEpisode(requireString(payload, "automationId"))
      return { deleted: true }
    },
  },
  {
    name: "attention.dismiss",
    async handle(payload, ctx) {
      const deliveryId = optionalString(payload, "deliveryId")
      if (deliveryId && payload.taskId === undefined && !ctx.deliveries.get(deliveryId)) {
        return { deleted: false, found: false }
      }
      const taskId = deliveryId
        ? (optionalString(payload, "taskId") ?? (ctx.deliveries.get(deliveryId)?.taskId as string))
        : requireString(payload, "taskId")
      const tabId = optionalString(payload, "tabId") ?? null
      const at = payload.at === undefined ? undefined : requireNumber(payload, "at")
      const deleted = deliveryId
        ? await ctx.inbox.deleteDeliveryEpisode(deliveryId)
        : await ctx.inbox.deleteEpisode(taskId, tabId, at)
      if (deliveryId) await ctx.deliveries.dismiss(deliveryId)
      if (deleted) {
        ctx.mods?.handleUiReport({
          kind: "attention.handled",
          taskId,
          detail: { how: "dismissed", ...(tabId ? { tabId } : {}) },
        })
      }
      return { deleted }
    },
  },
  {
    name: "attention.list",
    handle(_payload, ctx) {
      return { items: ctx.inbox.snapshot() }
    },
  },
  {
    name: "attention.update",
    async handle(payload, ctx) {
      const action = requireString(payload, "action")
      const at = requireNumber(payload, "at")
      const gateId = optionalString(payload, "gateId")
      if (gateId) return { updated: action === "read" && (await ctx.gates.markInboxRead(gateId, at)) }
      if (!isInboxAction(action)) throw new Error("invalid inbox action")
      const item = await ctx.inbox.update(
        requireString(payload, "key"),
        at,
        action,
        optionalString(payload, "needs"),
        optionalString(payload, "error"),
      )
      if (item && action === "handle") {
        if (item.detail?.delivery) await ctx.deliveries.dismiss(item.detail.delivery.id)
        if (item.taskId)
          ctx.mods?.handleUiReport({
            kind: "attention.handled",
            taskId: item.taskId,
            detail: { how: "dismissed", ...(item.tabId ? { tabId: item.tabId } : {}) },
          })
      }
      return { updated: !!item }
    },
  },
  {
    name: "attention.read",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const tabId = optionalString(payload, "tabId") ?? null
      const at = requireNumber(payload, "at")
      const updated = await ctx.inbox.markRead(taskId, tabId, at)
      if (updated) {
        ctx.mods?.handleUiReport({
          kind: "attention.handled",
          taskId,
          detail: { how: "read", ...(tabId ? { tabId } : {}) },
        })
      }
      return { updated }
    },
  },
  {
    name: "task.rowToken",
    handle(payload, ctx) {
      if (!ctx.rowTokens) return { ok: false, reason: "UNSUPPORTED" }
      const taskId = requireString(payload, "taskId")
      const source = optionalString(payload, "source") ?? "cli"
      const key = optionalString(payload, "key") ?? "default"
      if (optionalBoolean(payload, "clear") === true) {
        return { ok: true, cleared: ctx.rowTokens.clear(taskId, source, optionalString(payload, "key")) }
      }
      const tone = payload.tone
      const token = ctx.rowTokens.set({
        taskId,
        source,
        key,
        text: requireString(payload, "text"),
        ...(isRowTokenTone(tone) ? { tone } : {}),
        ...(optionalNumber(payload, "ttlMs") !== undefined ? { ttlMs: optionalNumber(payload, "ttlMs") } : {}),
        ...(optionalBoolean(payload, "keep") === true ? { keep: true } : {}),
      })
      return { ok: true, token }
    },
  },
]

import { chatMovedAt, dispatchOwnerBack, markOwnerActive, ownerActiveAt } from "../../automations/owner-activity.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import type { RowStatusStore } from "../../stores/row-status-store.ts"
import { parseViewerInfo } from "../../stores/viewers.ts"
import { objectPayload, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"
import { runnerDepsOf } from "../work/handlers-automations.ts"

function storeOf(ctx: DaemonHandlerContext): RowStatusStore {
  if (!ctx.rowStatus) throw new Error("row status unavailable")
  return ctx.rowStatus
}

export const ROW_STATUS_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "status.list",
    handle(_payload, ctx) {
      return storeOf(ctx).list()
    },
  },
  {
    name: "ui.viewing",
    handle(payload, ctx) {
      const taskId = payload.taskId === null ? null : requireString(payload, "taskId")
      const tabId = optionalString(payload, "tabId") ?? null
      const viewer = optionalString(payload, "viewer") ?? ""
      storeOf(ctx).setViewing(ctx.clientId, viewer, taskId, tabId, parseViewerInfo(payload, viewer))
      return { ok: true }
    },
  },
  {
    name: "ui.viewers",
    handle(payload, ctx) {
      const at = ownerActiveAt(ctx.daemon.homeDir)
      return {
        viewers: storeOf(ctx).viewers(optionalString(objectPayload(payload), "taskId")),
        ...(at === null ? {} : { ownerActiveAt: new Date(at).toISOString() }),
      }
    },
  },
  {
    name: "owner.active",
    handle(_payload, ctx) {
      const { back } = markOwnerActive(ctx.daemon.homeDir, Date.now())
      if (back)
        void (async () => {
          await ctx.runtime.settleReminders?.(ctx.daemon.socketPath)
          await dispatchOwnerBack(runnerDepsOf(ctx), (taskId, tabId) => chatMovedAt(taskId, tabId, ctx.daemon.homeDir))
        })().catch((err) => logDaemonError("owner-back", err))
      return { ok: true }
    },
  },
  {
    name: "activity.answered",
    handle(payload, ctx) {
      storeOf(ctx).setAnswered(requireString(payload, "taskId"), requireString(payload, "tabId"))
      return { ok: true }
    },
  },
]

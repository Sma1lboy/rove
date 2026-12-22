import type { RowStatusStore } from "../../stores/row-status-store.ts"
import { parseViewerInfo } from "../../stores/viewers.ts"
import { objectPayload, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"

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
      return { viewers: storeOf(ctx).viewers(optionalString(objectPayload(payload), "taskId")) }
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

import {
  chatMovedAt,
  dispatchOwnerBack,
  markOwnerActive,
  missedWhileAway,
  ownerActiveAt,
  ownerBackAt,
} from "../../automations/owner-activity.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import type { RowStatusStore } from "../../stores/row-status-store.ts"
import { parseViewerInfo } from "../../stores/viewers.ts"
import { objectPayload, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"
import { showKeptPanels } from "../session/handlers-panel.ts"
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
      const info = parseViewerInfo(payload, viewer)
      storeOf(ctx).setViewing(ctx.clientId, viewer, taskId, tabId, info)
      if (taskId) showKeptPanels(ctx, taskId, info)
      return { ok: true }
    },
  },
  {
    name: "ui.viewers",
    handle(payload, ctx) {
      const at = ownerActiveAt(ctx.daemon.homeDir)
      const back = ownerBackAt(ctx.daemon.homeDir)
      return {
        viewers: storeOf(ctx).viewers(optionalString(objectPayload(payload), "taskId")),
        ...(at === null ? {} : { ownerActiveAt: new Date(at).toISOString() }),
        ...(back === null ? {} : { ownerBackAt: new Date(back).toISOString() }),
      }
    },
  },
  {
    name: "owner.active",
    handle(_payload, ctx) {
      const seen = markOwnerActive(ctx.daemon.homeDir, Date.now())
      const deps = runnerDepsOf(ctx)
      if (seen.back || missedWhileAway(deps.store, seen.last).length > 0)
        void (async () => {
          if (seen.back) await ctx.runtime.settleReminders?.(ctx.daemon.socketPath)
          await dispatchOwnerBack(deps, (taskId, tabId) => chatMovedAt(taskId, tabId, ctx.daemon.homeDir), seen)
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

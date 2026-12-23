import { ingestAgentTurnsBestEffort } from "../../activity/agent-turns-ingest.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import { chooseEngine, routineQueue } from "../../quota/engine-fallback.ts"
import { normalizeLimit } from "../../quota/quota-message.ts"
import { scheduleQuotaResume } from "../../quota/quota-resume.ts"
import { trackDeliveryTurn } from "../../stores/delivery-ops.ts"
import { tellDispatcherQuotaWall } from "../../stores/dispatcher-notify.ts"
import { matchTaskByCwd, resolvePtyOwner } from "../../worktree/cwd-task.ts"
import { optionalActivityDetail, optionalNumber, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"
import { deliveryDepsOf } from "./handlers-deliveries.ts"

function hasRoutineBackup(ctx: DaemonHandlerContext, taskId: string) {
  const link = ctx.orch.getTask(taskId)?.routine
  if (!link) return false
  const a = ctx.automations.get(link.automationId)
  if (!a?.engineRoute) return false
  try {
    const queue = routineQueue(a, ctx.runtime.getPersistedString("engineFallback"))
    const backup = chooseEngine(a, queue, Date.now())
    return !!backup && backup.selected.vendor !== a.engineRoute.active
  } catch (error) {
    logDaemonError("routine-fallback", error)
    return false
  }
}

async function markCompacted(ctx: DaemonHandlerContext, taskId: string, tabId: string | null): Promise<void> {
  await ctx.automations
    .markSessionCompacted(taskId, tabId)
    .catch((err: unknown) => logDaemonError("automation-compacted", err))
}

async function handleScreenReport(
  payload: Record<string, unknown>,
  ctx: DaemonHandlerContext,
): Promise<Record<string, never>> {
  const tabId = requireString(payload, "tabId")
  const taskId = resolvePtyOwner(ctx.orch.listTasks(), requireString(payload, "taskId"), tabId)
  if (typeof payload.blocked !== "boolean") throw new Error("blocked must be a boolean")
  if (payload.blocked && ctx.inbox.screenHandledBeforeBoot(taskId, tabId)) return {}
  const held = payload.blocked ? ctx.inbox.held(taskId, tabId) : undefined
  const asked = held?.detail?.screen ? held.at : undefined
  const changed = ctx.activity.reportScreen(taskId, tabId, payload.blocked, asked, optionalNumber(payload, "since"))
  if (changed || !payload.blocked) await ctx.inbox.noteScreen(taskId, tabId, payload.blocked)
  if (changed && asked === undefined) {
    await ctx.inbox.record(taskId, payload.blocked ? "awaiting-input" : "turn-start", { screen: true }, tabId)
  }
  return {}
}

async function syncReportedTabSession(
  ctx: DaemonHandlerContext,
  taskId: string,
  tabId: string,
  sessionId: string,
  vendor: string,
): Promise<void> {
  const row = ctx.tabs?.get(taskId).state?.tabs.find((t) => t.id === tabId)
  if (row?.kind !== "engine" || (row.sessionId === sessionId && row.spawned === true)) return
  if (row.sessionId && row.sessionId !== sessionId) await markCompacted(ctx, taskId, tabId)
  const owner = row.vendor ?? ctx.orch.getTask(taskId)?.vendor
  if (
    ctx.runtime.sessionProtocol(vendor) === ctx.runtime.sessionProtocol(typeof owner === "string" ? owner : undefined)
  ) {
    ctx.tabs?.apply(taskId, [{ op: "patch", id: tabId, set: { sessionId, spawned: true } }])
  }
}

function handleTurnStartEffects(ctx: DaemonHandlerContext, taskId: string, tabId: string | undefined): void {
  ctx.sessionFallback?.turnStarted(ctx, taskId, tabId ?? "tab-1")
  if (ctx.orch.getTask(taskId)?.worktreeOnly) {
    ctx.orch.setWorktreeOnly(taskId, false).catch(() => {})
  }
  ctx.runtime
    .maybeAutoStart(ctx.orch, taskId)
    .then((result) => {
      if (result === "moved") {
        console.log(`[status-rules] task ${taskId} auto-moved backlog → in_progress`)
      }
    })
    .catch((err) => logDaemonError("status-rules", err))
  if (ctx.orch.getTask(taskId)?.quotaResume) {
    void ctx.orch.setQuotaResume(taskId, null).catch((err) => logDaemonError("quota-resume", err))
  }
}

function triggerQuotaWallRecovery(
  ctx: DaemonHandlerContext,
  taskId: string,
  tabId: string | undefined,
  failure: "rate_limit" | "billing",
  detail: ReturnType<typeof optionalActivityDetail>,
  explicitId: string | undefined,
  routineTurn: boolean,
  alreadyWalled: boolean,
): void {
  if (alreadyWalled && (failure === "billing" || !detail?.note || ctx.orch.getTask(taskId)?.quotaResume)) return
  const attempt =
    failure === "rate_limit" && !routineTurn && explicitId
      ? alreadyWalled
        ? ctx.sessionFallback?.previous(ctx, taskId, tabId ?? "tab-1")
        : ctx.sessionFallback?.continue(ctx, taskId, tabId ?? "tab-1", "quota", detail?.note)
      : undefined
  const recover = async () => {
    if (attempt && ((await attempt) || ctx.activity.stateOf(taskId, tabId ?? null) !== "rate_limited")) return
    if (failure === "rate_limit") {
      if (hasRoutineBackup(ctx, taskId)) return
      await scheduleQuotaResume(
        ctx.orch,
        ctx.runtime,
        ctx.quotaUsage,
        taskId,
        undefined,
        () => ctx.mods ?? null,
        detail?.note,
      ).catch((err) => logDaemonError("quota-resume", err))
    }
    if (explicitId && !alreadyWalled) await tellDispatcherQuotaWall(ctx, taskId, failure)
  }
  void recover().catch((error) => logDaemonError("dispatcher-notify", error))
}

export const ENGINE_REPORT_HANDLER: DaemonRequestHandler = {
  name: "engine.reportEvent",
  async handle(payload, ctx) {
    if (payload.source === "screen") return await handleScreenReport(payload, ctx)
    const spooledAt = optionalNumber(payload, "at")
    if (spooledAt === undefined) await ctx.hookSpool?.drain()
    const at = spooledAt ?? Date.now()
    if (payload.source === "stop") {
      const tab = requireString(payload, "tabId")
      await ctx.openTurns?.close(resolvePtyOwner(ctx.orch.listTasks(), requireString(payload, "taskId"), tab), tab)
      return {}
    }
    const kind = requireString(payload, "kind")
    if (!ctx.runtime.isEngineActivityKind(kind)) throw new Error(`BAD_EVENT_KIND: unknown engine event kind: ${kind}`)
    const tabId = optionalString(payload, "tabId")
    const rawId = optionalString(payload, "taskId")
    const explicitId = rawId ? resolvePtyOwner(ctx.orch.listTasks(), rawId, tabId) : undefined
    const cwd = optionalString(payload, "cwd")
    const taskId = explicitId ?? (cwd ? matchTaskByCwd(ctx.orch.listTasks(), cwd) : undefined)
    if (!taskId) return {}
    const rawDetail = optionalActivityDetail(payload)
    const detail = kind === "turn-failed" ? normalizeLimit(rawDetail) : rawDetail
    const sessionId = optionalString(payload, "sessionId")
    const transcriptPath = optionalString(payload, "transcriptPath")
    const vendor = optionalString(payload, "engine")
    if (explicitId && tabId && sessionId && vendor) {
      await syncReportedTabSession(ctx, taskId, tabId, sessionId, vendor)
    }
    const session = sessionId ? { id: sessionId, transcriptPath } : undefined
    const failure = kind === "turn-failed" ? detail?.failure : undefined
    const alreadyWalled =
      (failure === "rate_limit" || failure === "billing") &&
      ctx.activity.stateOf(taskId, tabId ?? null) === "rate_limited"
    let routineTurn = false
    if (ctx.runtime.affectsActivityState(kind)) {
      const held = ctx.activity.report(taskId, kind, detail, tabId, session, vendor, undefined, at) === false
      if (explicitId && tabId && !held) await ctx.openTurns?.report(taskId, tabId, kind, at)
      if (kind === "session-start" && tabId) ctx.rowStatus?.setAnswered(taskId, tabId)
      if (explicitId && !held) {
        const closed = await trackDeliveryTurn(deliveryDepsOf(ctx), taskId, tabId ?? null, kind, detail)
        routineTurn = closed
        if (!closed) {
          await ctx.inbox
            .record(taskId, kind, detail, tabId ?? null, at)
            .catch((err) => logDaemonError("attention-inbox-record", err))
        }
      }
    }
    ctx.engineEvents?.append(taskId, {
      kind,
      ...(tabId ? { tabId } : {}),
      ...(vendor ? { vendor } : {}),
      ...(detail ? { detail } : {}),
      at,
    })
    const about = detail?.tool?.name ?? detail?.subagent?.type
    ctx.bus.publish("engine.event", {
      taskId,
      kind,
      at,
      ...(tabId ? { tabId } : {}),
      ...(about ? { detail: about } : {}),
    })
    if (kind === "pre-compact" || kind === "post-compact") await markCompacted(ctx, taskId, tabId ?? null)
    if (kind === "pre-compact" || kind === "post-compact" || kind === "subagent-start" || kind === "subagent-stop") {
      ctx.bus.publish("engine.lifecycle", { taskId, kind, ...(tabId ? { tabId } : {}), at })
    }
    const modReport = {
      kind,
      taskId,
      ...(detail ? { detail: detail as unknown as Record<string, unknown> } : {}),
      ...(vendor ? { vendor } : {}),
      ...(tabId ? { tabId } : {}),
      ...(sessionId ? { sessionId } : {}),
    }
    if (kind !== "turn-complete") ctx.mods?.handleEngineReport(modReport)
    if (kind === "turn-complete") {
      ingestAgentTurnsBestEffort(
        ctx.agentTurns,
        ctx.runtime,
        ctx.orch,
        {
          taskId,
          ...(tabId ? { tabId } : {}),
          ...(vendor ? { vendor } : {}),
          ...(transcriptPath ? { transcriptPath } : {}),
        },
        (latest) =>
          ctx.mods?.handleEngineReport(
            latest ? { ...modReport, detail: { ...(modReport.detail ?? {}), turn: latest } } : modReport,
          ),
      )
      if (ctx.orch.canCheckpoint(taskId)) {
        ctx.checkpoints.schedule(ctx.orch.checkpointScope(taskId).ownerId, () =>
          ctx.orch.takeCheckpoint(taskId, tabId ? { tabId } : undefined),
        )
      }
    }
    if (kind === "turn-start") handleTurnStartEffects(ctx, taskId, tabId)
    if (failure === "rate_limit" || failure === "billing") {
      triggerQuotaWallRecovery(ctx, taskId, tabId, failure, detail, explicitId, routineTurn, alreadyWalled)
    }
    return {}
  },
}

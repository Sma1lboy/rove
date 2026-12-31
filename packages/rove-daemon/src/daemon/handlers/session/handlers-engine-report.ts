import { ingestAgentTurnsBestEffort } from "../../activity/agent-turns-ingest.ts"
import { tabKey } from "../../activity/open-turns.ts"
import type { EngineActivityKind } from "../../contracts/contracts.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import { chooseEngine, routineQueue } from "../../quota/engine-fallback.ts"
import { normalizeLimit } from "../../quota/quota-message.ts"
import { scheduleQuotaResume } from "../../quota/quota-resume.ts"
import { noteDeliveryTurnStart, trackDeliveryTurn } from "../../stores/delivery-ops.ts"
import { tellDispatcherQuotaWall } from "../../stores/dispatcher-notify.ts"
import { matchTaskByCwd, resolvePtyOwner } from "../../worktree/cwd-task.ts"
import { optionalActivityDetail, optionalNumber, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"
import { limitToWorktree } from "../worktree/file-limit.ts"
import { deliveryDepsOf } from "./handlers-deliveries.ts"

const ENDS_A_WAIT: ReadonlySet<EngineActivityKind> = new Set(["turn-start", "turn-complete"])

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
  const filed = payload.blocked ? ctx.inbox.held(taskId, tabId) : undefined
  const asked = filed?.detail?.screen ? filed.at : undefined
  const late = payload.blocked ? undefined : ctx.heldReports?.take(`${taskId}::${tabId}`)
  const since = optionalNumber(payload, "since")
  const changed = ctx.activity.reportScreen(taskId, tabId, payload.blocked, asked ?? late?.at, since)
  if (changed || !payload.blocked) await ctx.inbox.noteScreen(taskId, tabId, payload.blocked)
  if (changed && asked === undefined) {
    await ctx.inbox.record(taskId, payload.blocked ? "awaiting-input" : "turn-start", { screen: true }, tabId)
  }
  if (changed) await late?.run()
  return {}
}

interface TurnReport {
  readonly taskId: string
  readonly tabId: string | undefined
  readonly explicit: boolean
  readonly ptyKey: string
  readonly kind: EngineActivityKind
  readonly detail: ReturnType<typeof optionalActivityDetail>
  readonly session: { readonly id: string; readonly transcriptPath?: string } | undefined
  readonly vendor: string | undefined
  readonly at: number
}

async function screenStillAsks(ctx: DaemonHandlerContext, report: TurnReport): Promise<boolean | null> {
  const { taskId, tabId, vendor, ptyKey } = report
  if (!ctx.heldReports || !tabId || !vendor || !ctx.activity.hookAsks(taskId, tabId)) return null
  const asks = (await ctx.runtime.screenAsks?.(vendor, ptyKey, ctx.daemon.homeDir, true)) ?? null
  return ctx.activity.hookAsks(taskId, tabId) ? asks : null
}

function lookAgain(ctx: DaemonHandlerContext, report: TurnReport): void {
  const { taskId, tabId } = report
  if (!tabId || !ctx.heldReports || !ctx.activity.hookAsks(taskId, tabId)) return
  ctx.heldReports.lookLater(`${taskId}::${tabId}`, async () => {
    try {
      const blocked = await screenStillAsks(ctx, report)
      if (blocked !== null) await handleScreenReport({ taskId, tabId, blocked }, ctx)
    } catch (err) {
      logDaemonError("ask-screen", err)
    }
  })
}

async function takeTurnReport(ctx: DaemonHandlerContext, report: TurnReport): Promise<boolean> {
  const { taskId, tabId, kind, at } = report
  const asks = ENDS_A_WAIT.has(kind) ? await screenStillAsks(ctx, report) : null
  if (tabId && asks === false) ctx.activity.reportScreen(taskId, tabId, false, at)
  if (tabId && asks) {
    ctx.activity.reportScreen(taskId, tabId, true)
    ctx.heldReports?.hold(`${taskId}::${tabId}`, { at, run: () => applyTurnReport(ctx, report) })
    lookAgain(ctx, report)
    return false
  }
  return await applyTurnReport(ctx, report)
}

async function applyTurnReport(ctx: DaemonHandlerContext, report: TurnReport): Promise<boolean> {
  const { taskId, tabId, explicit, kind, detail, session, vendor, at } = report
  ctx.heldReports?.take(`${taskId}::${tabId}`)
  const held = ctx.activity.report(taskId, kind, detail, tabId, session, vendor, undefined, at) === false
  if (explicit && tabId && !held) await ctx.openTurns?.report(taskId, tabId, kind, at)
  if (kind === "session-start" && tabId) ctx.rowStatus?.setAnswered(taskId, tabId)
  if (kind === "awaiting-input") lookAgain(ctx, report)
  if (!explicit || held) return false
  const closed = await trackDeliveryTurn(deliveryDepsOf(ctx), taskId, tabId ?? null, kind, detail)
  if (!closed && !(kind === "turn-complete" && detail?.quiet)) {
    await ctx.inbox
      .record(taskId, kind, detail, tabId ?? null, at)
      .catch((err) => logDaemonError("attention-inbox-record", err))
  }
  return closed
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
        explicitId ? tabId : undefined,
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
    if (payload.silent === true) {
      const deps = deliveryDepsOf(ctx)
      if (kind !== "turn-failed") await noteDeliveryTurnStart(deps, taskId, tabId ?? null)
      await trackDeliveryTurn(deps, taskId, tabId ?? null, kind, detail)
      return {}
    }
    const sessionId = optionalString(payload, "sessionId")
    const transcriptPath = optionalString(payload, "transcriptPath")
    if (transcriptPath) await limitToWorktree(ctx, ctx.orch.getTask(taskId)?.worktreePath ?? "", transcriptPath)
    const vendor = optionalString(payload, "engine")
    if (explicitId && tabId && sessionId && vendor) {
      await syncReportedTabSession(ctx, taskId, tabId, sessionId, vendor)
    }
    const session = sessionId ? { id: sessionId, transcriptPath } : undefined
    const failure = kind === "turn-failed" ? detail?.failure : undefined
    const alreadyWalled =
      (failure === "rate_limit" || failure === "billing") &&
      ctx.activity.stateOf(taskId, tabId ?? null) === "rate_limited"
    const snapshotsItself = tabId !== undefined && ctx.openTurns?.isOpen(taskId, tabId) === true
    let routineTurn = false
    if (ctx.runtime.affectsActivityState(kind)) {
      const report: TurnReport = {
        taskId,
        tabId,
        explicit: explicitId !== undefined,
        ptyKey: `${rawId ?? taskId}::${tabId}`,
        kind,
        detail,
        session,
        vendor,
        at,
      }
      const take = () => takeTurnReport(ctx, report)
      routineTurn = await (tabId && ctx.heldReports ? ctx.heldReports.inOrder(`${taskId}::${tabId}`, take) : take())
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
          ...(sessionId && ctx.from === undefined ? { sessionId } : {}),
        },
        (latest) =>
          ctx.mods?.handleEngineReport(
            latest ? { ...modReport, detail: { ...(modReport.detail ?? {}), turn: latest } } : modReport,
          ),
      )
      if (!snapshotsItself && ctx.orch.canCheckpoint(taskId, { recent: true })) {
        ctx.checkpoints.schedule(ctx.orch.checkpointScope(taskId, { recent: true }).ownerId, () =>
          ctx.orch.takeCheckpoint(
            taskId,
            tabId ? { tabId, who: tabKey(taskId, tabId), kind: "end", now: new Date(at) } : undefined,
          ),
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

import { hostname } from "node:os"
import type { DaemonRpcClient } from "../../client/rpc.ts"
import { readMachineLoad } from "../../machine-load.ts"
import type { DaemonActivityRegistry } from "../activity/activity-registry.ts"
import type { AgentTurnsStore } from "../activity/agent-turns-store.ts"
import { type DaemonStopReason, parseDaemonStopReason } from "../activity/stop-reason.ts"
import type { AutomationsStore } from "../automations/automations-store.ts"
import type { CheckpointQueue } from "../checkpoints/checkpoint-queue.ts"
import type { ChannelName } from "../contracts/channels.ts"
import type { DaemonOrchestrator } from "../contracts/contracts.ts"
import { isForeignDaemonHome } from "../contracts/protocol-compat.ts"
import {
  BLOCKING_RPCS,
  CHANNEL_NAMES,
  DAEMON_PROTOCOL_VERSION,
  type DaemonError,
  type DaemonRequestName,
  FOREIGN_HOME_STOP_REFUSED,
  MIN_COMPATIBLE_PROTOCOL_VERSION,
  OLDER_ROVE_STOP_REFUSED,
  ROVE_API_VERSION,
  isProtocolCompatible,
} from "../contracts/protocol.ts"
import { logDaemonInfo } from "../infra/crash-log.ts"
import { defaultPtyHostSocketPath } from "../infra/paths.ts"
import type { QuotaUsageCache } from "../quota/quota-usage-cache.ts"
import { isSourceCore, restartGoesDown } from "../runtime/daemon-core.ts"
import type { DaemonEventBus } from "../runtime/event-bus.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import type { AttentionInboxStore } from "../stores/attention-inbox.ts"
import type { DeliveriesStore } from "../stores/deliveries-store.ts"
import type { GatesStore } from "../stores/gates-store.ts"
import type { IssuesStore } from "../stores/issues-store.ts"
import type { NotesStore } from "../stores/notes-store.ts"
import type { PromptQueue } from "../stores/prompt-queue.ts"
import type { TabCloseBroker } from "../stores/tab-close-broker.ts"
import type { WorkItemCache } from "../stores/work-items.ts"
import { serializeTask } from "../tasks/serialize-task.ts"
import type { TaskDeletionScheduler } from "../tasks/task-deletion-runner.ts"
import { objectPayload, requireString } from "./handler-validators.ts"
import { INBOX_HANDLERS } from "./inbox/handlers-inbox.ts"
import { API_HANDLERS, invokingVerbs } from "./service/handlers-api.ts"
import { GATEWAY_HANDLERS } from "./service/handlers-gateway.ts"
import { MCP_HANDLERS } from "./service/handlers-mcp.ts"
import { PAGE_HANDLERS } from "./service/handlers-pages.ts"
import { SPACE_HANDLERS } from "./service/handlers-spaces.ts"
import { AGENT_TURN_HANDLERS } from "./session/handlers-agent-turns.ts"
import { ATTACHMENT_HANDLERS } from "./session/handlers-attachment.ts"
import { DELIVERY_HANDLERS } from "./session/handlers-deliveries.ts"
import { DISPATCH_HANDLERS } from "./session/handlers-dispatch.ts"
import { ENGINE_REPORT_HANDLER } from "./session/handlers-engine-report.ts"
import { GRAPHICS_HANDLERS } from "./session/handlers-graphics.ts"
import { PANEL_HANDLERS } from "./session/handlers-panel.ts"
import { PARTICIPANT_HANDLERS } from "./session/handlers-participants.ts"
import { QUEUE_HANDLERS } from "./session/handlers-queue.ts"
import { QUOTA_RESUME_HANDLERS } from "./session/handlers-quota-resume.ts"
import { RUNNABILITY_HANDLERS } from "./session/handlers-runnability.ts"
import { TAB_HANDLERS } from "./session/handlers-tabs.ts"
import { UI_HANDLERS } from "./session/handlers-ui.ts"
import { ATTENTION_HANDLERS } from "./task/handlers-attention.ts"
import { PROJECT_FORGET_HANDLERS } from "./task/handlers-project-forget.ts"
import { ROW_STATUS_HANDLERS } from "./task/handlers-row-status.ts"
import { ARCHIVE_HANDLERS } from "./task/handlers-task-archive.ts"
import { FIELD_HANDLERS } from "./task/handlers-task-fields.ts"
import { SCHEDULE_HANDLERS } from "./task/handlers-task-schedule.ts"
import { SCRATCH_HANDLERS } from "./task/handlers-task-scratch.ts"
import { SESSION_PR_HANDLERS } from "./task/handlers-task-session-pr.ts"
import { TASK_HANDLERS } from "./task/handlers-task.ts"
import { AUTOMATION_HANDLERS } from "./work/handlers-automations.ts"
import { DOC_HANDLERS } from "./work/handlers-docs.ts"
import { GATE_HANDLERS } from "./work/handlers-gates.ts"
import { ISSUE_HANDLERS } from "./work/handlers-issues.ts"
import { PR_HANDLERS } from "./work/handlers-pr.ts"
import { WORK_ITEM_HANDLERS } from "./work/handlers-work-items.ts"
import { WORKFLOW_HANDLERS } from "./work/handlers-workflow.ts"
import { CHECKPOINT_HANDLERS } from "./worktree/handlers-checkpoint.ts"
import { WORKTREE_HANDLERS } from "./worktree/handlers-worktree.ts"

export {
  objectPayload,
  optionalActivityDetail,
  optionalBoolean,
  optionalNumber,
  optionalString,
  optionalVendor,
  requireString,
} from "./handler-validators.ts"

export interface DaemonHandlerContext {
  readonly orch: DaemonOrchestrator
  readonly runtime: DaemonRuntimeAdapter
  readonly bus: DaemonEventBus
  readonly activity: DaemonActivityRegistry
  readonly inbox: AttentionInboxStore
  readonly gates: GatesStore
  readonly pages?: import("../stores/pages.ts").PagesStore
  readonly workflows?: import("../workflow/workflows.ts").Workflows
  readonly spaces?: import("../spaces/spaces.ts").Spaces
  readonly gateway?: import("../../gateway/controller.ts").ProviderGatewayController
  readonly mcp?: import("../../mcp/controller.ts").McpServerController
  readonly rowTokens?: import("../tasks/row-tokens.ts").RowTokenStore
  readonly tabs?: import("../stores/tabs-store.ts").TabsStore
  readonly rowStatus?: import("../stores/row-status-store.ts").RowStatusStore
  readonly dispatches?: import("../stores/dispatch-ledger.ts").DispatchLedger
  readonly promptQueue?: PromptQueue
  readonly participants?: import("../stores/participants/participants.ts").Participants
  readonly deletions: TaskDeletionScheduler
  readonly farArchives?: Pick<import("../tasks/far-archive-runner.ts").FarArchiveRunner, "submit" | "undo" | "seen">
  readonly checkpoints: CheckpointQueue
  readonly issues: IssuesStore
  readonly notes?: NotesStore
  readonly pendingStarts?: import("../stores/pending-starts-store.ts").PendingStartsStore
  readonly workItems: WorkItemCache
  readonly automations: AutomationsStore
  readonly deliveries: DeliveriesStore
  readonly sessionFallback?: import("../quota/session-fallback.ts").SessionFallback
  readonly selfLink: DaemonRpcClient
  readonly quotaUsage: QuotaUsageCache
  readonly agentTurns?: AgentTurnsStore
  readonly heldReports?: import("../activity/asks/held-reports.ts").HeldReports
  readonly openTurns?: import("../activity/open-turns.ts").OpenTurns
  readonly outcomes?: import("../stores/task-outcomes.ts").TaskOutcomesStore
  readonly engineEvents?: import("../activity/engine-events-log.ts").EngineEventLog
  readonly prompts?: import("../stores/prompt-broker.ts").PromptBroker
  readonly graphics?: import("../infra/graphics-ids.ts").GraphicsImageIds
  readonly tabCloses?: TabCloseBroker
  readonly mods?: Pick<
    import("../../mods/runtime.ts").ModRuntime,
    "handleEngineReport" | "handleUiReport" | "pressMod" | "submitMod"
  >
  readonly track?: (work: Promise<void>) => void
  readonly daemon: {
    readonly startedAt: Date
    readonly socketPath: string
    readonly homeDir?: string
    readonly ptySocketPath?: () => string
    readonly pid: number
    readonly resident?: boolean
    readonly stopSignal?: AbortSignal
    guiCount(): number
    guiCellSizes?(): readonly import("../contracts/channels-events.ts").CellPixelSize[]
    clientCount(): number
    hasSubscribersFor?(channel: ChannelName): boolean
    stopSoon(reason?: DaemonStopReason): Promise<void>
    reevaluateIdle(): void
  }
  readonly clientId: number
  readonly gone?: AbortSignal
  readonly progress?: (batch: unknown) => Promise<void>
  readonly tell?: (name: import("../contracts/protocol.ts").DaemonEventName, payload: unknown) => void
  readonly from?: string
  readonly hookSpool?: Pick<import("../activity/hook-spool.ts").HookSpool, "drain">
  readonly phases?: RequestPhase[]
}

export interface RequestPhase {
  readonly name: string
  readonly at: number
}

export interface DaemonRequestHandler {
  readonly name: DaemonRequestName
  readonly blocking?: boolean
  handle(payload: Record<string, unknown>, ctx: DaemonHandlerContext): Promise<unknown> | unknown
}

export function blockingRpcNames(
  registry: ReadonlyMap<DaemonRequestName, DaemonRequestHandler>,
): ReadonlySet<DaemonRequestName> {
  const names = new Set<DaemonRequestName>()
  for (const entry of registry.values()) if (entry.blocking === true) names.add(entry.name)
  return names
}

export function shapeDaemonError(err: unknown): DaemonError {
  const data = err instanceof Error ? (err as { data?: unknown }).data : undefined
  return {
    message: err instanceof Error ? err.message : String(err),
    name: err instanceof Error ? err.name : undefined,
    ...(data !== undefined ? { data } : {}),
  }
}

const SLOW_REQUEST_MS = 2_000

let blockingRequests = 0

function phaseSummary(phases: readonly RequestPhase[], startedAt: number): string {
  if (phases.length === 0) return ""
  const parts = phases.map(({ name, at }, i) => `${name} ${at - (phases[i - 1]?.at ?? startedAt)}ms`)
  return ` (${parts.join(", ")})`
}

export async function dispatchDaemonRequest(
  registry: ReadonlyMap<DaemonRequestName, DaemonRequestHandler>,
  name: string,
  payload: unknown,
  ctx: DaemonHandlerContext,
): Promise<unknown> {
  const entry = registry.get(name as DaemonRequestName)
  if (!entry) throw new Error(`unknown daemon request: ${name}`)
  const startedAt = Date.now()
  const phases: RequestPhase[] = []
  const blocking = BLOCKING_RPCS.has(entry.name)
  if (blocking) blockingRequests++
  try {
    return await entry.handle(objectPayload(payload), { ...ctx, phases })
  } finally {
    if (blocking) blockingRequests--
    const tookMs = Date.now() - startedAt
    if (tookMs >= SLOW_REQUEST_MS && !blocking) {
      logDaemonInfo("slow-request", `${name} took ${tookMs}ms${phaseSummary(phases, startedAt)}`)
    }
  }
}

const coreFields = ({ runtime }: DaemonHandlerContext) => ({
  invocation: runtime.invocation,
  dev: isSourceCore(runtime.invocation),
})

const HELLO_HANDLER: DaemonRequestHandler = {
  name: "hello",
  handle(payload, ctx) {
    const clientVersion =
      typeof payload.protocolVersion === "number" ? payload.protocolVersion : DAEMON_PROTOCOL_VERSION
    const clientMin = typeof payload.minProtocolVersion === "number" ? payload.minProtocolVersion : clientVersion
    if (
      !isProtocolCompatible({
        localVersion: DAEMON_PROTOCOL_VERSION,
        localMin: MIN_COMPATIBLE_PROTOCOL_VERSION,
        remoteVersion: clientVersion,
        remoteMin: clientMin,
      })
    ) {
      throw new Error(
        `daemon is protocol v${DAEMON_PROTOCOL_VERSION} (min v${MIN_COMPATIBLE_PROTOCOL_VERSION}); this client is v${clientVersion} (min v${clientMin}). Upgrade Rove.`,
      )
    }
    return {
      protocolVersion: DAEMON_PROTOCOL_VERSION,
      minProtocolVersion: MIN_COMPATIBLE_PROTOCOL_VERSION,
      roveVersion: ctx.runtime.currentVersion,
      ...coreFields(ctx),
      capabilities: [...CHANNEL_NAMES],
      apiVersion: ROVE_API_VERSION,
      daemonPid: ctx.daemon.pid,
      clientId: ctx.clientId,
      homeDir: ctx.daemon.homeDir,
      hostname: hostname(),
      ...(payload.tasks === false ? {} : { tasks: ctx.orch.listTasks().map(serializeTask) }),
    }
  },
}

const DAEMON_STATUS_HANDLER: DaemonRequestHandler = {
  name: "daemon.status",
  handle(_payload, ctx) {
    return {
      daemonPid: ctx.daemon.pid,
      roveVersion: ctx.runtime.currentVersion,
      ...coreFields(ctx),
      uptimeMs: Date.now() - ctx.daemon.startedAt.getTime(),
      startedAt: ctx.daemon.startedAt.toISOString(),
      attachedClients: ctx.daemon.guiCount(),
      automationHold: ctx.automations.hasEnabled(),
      resident: ctx.daemon.resident ?? false,
      taskCount: ctx.orch.listTasks().length,
      homeDir: ctx.daemon.homeDir,
      socketPath: ctx.daemon.socketPath,
      ptySocketPath: ctx.daemon.ptySocketPath?.() ?? defaultPtyHostSocketPath(ctx.daemon.homeDir),
      hostname: hostname(),
      load: readMachineLoad(),
      connectors: ctx.bus.latest("connectors")?.health ?? {},
      invoking: invokingVerbs(),
      busy: blockingRequests + ctx.automations.openRunCount(),
      ...(ctx.gateway
        ? {
            providerGateway: (() => {
              const gw = ctx.gateway.status()
              return { enabled: gw.enabled, running: gw.running, baseUrl: gw.baseUrl }
            })(),
          }
        : {}),
      ...(ctx.mcp
        ? {
            mcp: (() => {
              const status = ctx.mcp.status()
              return {
                enabled: status.enabled,
                running: status.running,
                endpointUrl: status.endpointUrl,
                mode: status.mode,
              }
            })(),
          }
        : {}),
    }
  },
}

const DAEMON_STOP_HANDLER: DaemonRequestHandler = {
  name: "daemon.stop",
  async handle(payload, ctx) {
    const reason = parseDaemonStopReason(payload.reason) === "restart" ? "restart" : "stop"
    const callerHome = typeof payload.homeDir === "string" ? payload.homeDir : ""
    if (callerHome && isForeignDaemonHome(ctx.daemon.homeDir, callerHome)) {
      logDaemonInfo("lifecycle", `daemon.stop refused: client #${ctx.clientId} uses home ${callerHome}`)
      throw Object.assign(
        new Error(
          `this daemon serves ${ctx.daemon.homeDir}, but the caller uses ${callerHome}; refusing to stop it. ROVE_DAEMON_SOCKET_PATH points outside ROVE_HOME_DIR — unset it`,
        ),
        { name: FOREIGN_HOME_STOP_REFUSED },
      )
    }
    const next = typeof payload.roveVersion === "string" ? payload.roveVersion : null
    const caller = next ? ` (v${next})` : ""
    const core = { version: ctx.runtime.currentVersion, invocation: ctx.runtime.invocation }
    if (reason === "restart" && payload.force !== true && restartGoesDown(core, next)) {
      logDaemonInfo("lifecycle", `daemon.stop (restart) refused: client #${ctx.clientId}${caller} is an older Rove`)
      throw Object.assign(
        new Error(
          `this daemon is Rove ${core.version}, newer than the ${next ?? "older Rove"} asking to replace it. To go down anyway, run \`rove daemon stop\``,
        ),
        { name: OLDER_ROVE_STOP_REFUSED },
      )
    }
    logDaemonInfo("lifecycle", `daemon.stop (${reason}) requested by client #${ctx.clientId}${caller}`)
    await ctx.daemon.stopSoon(reason)
    return {}
  },
}

const DEBUG_INSPECT_HANDLER: DaemonRequestHandler = {
  name: "debug.inspect",
  handle(_payload, ctx) {
    return {
      daemonPid: ctx.daemon.pid,
      roveVersion: ctx.runtime.currentVersion,
      startedAt: ctx.daemon.startedAt.toISOString(),
      activity: ctx.activity.debugSnapshot(),
      attachedClients: ctx.daemon.guiCount(),
      connectedClients: ctx.daemon.clientCount(),
      contextUsage:
        (
          ctx.bus.snapshot().find((event) => event.channel === "usage.context")?.payload as
            | { context?: unknown }
            | undefined
        )?.context ?? null,
    }
  },
}

const CACHED_PROBE_MS = 25

async function settlesWithin(work: Promise<void>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms)
  })
  const settled = work.then(
    () => true as const,
    () => true as const,
  )
  return await Promise.race([settled, late]).finally(() => clearTimeout(timer))
}

const ENGINE_CONTEXT_USAGE_HANDLER: DaemonRequestHandler = {
  name: "engine.contextUsage",
  async handle(payload, ctx) {
    const taskId = requireString(payload, "taskId")
    const tabId = requireString(payload, "tabId")
    const row = ctx.tabs?.get(taskId).state?.tabs.find((tab) => tab.id === tabId && tab.kind === "engine")
    const vendor = (typeof row?.vendor === "string" ? row.vendor : undefined) ?? ctx.orch.getTask(taskId)?.vendor
    const sessionId =
      ctx.activity.liveSessions().find((state) => state.taskId === taskId && state.tabId === tabId)?.sessionId ??
      (typeof row?.sessionId === "string" && row.sessionId ? row.sessionId : undefined)
    if (!vendor || !sessionId) return { usage: null }
    const probe = payload.probe === true ? ctx.runtime.probeEngineContext?.(vendor, sessionId, taskId) : undefined
    const early = payload.background === true
    const probing = probe !== undefined && early && !(await settlesWithin(probe, CACHED_PROBE_MS))
    if (!early) await probe
    const usage = await ctx.runtime.readEngineContextUsage(vendor, sessionId)
    return { usage, ...(probing ? { probing } : {}) }
  },
}

const TASK_RECENT_EVENTS_HANDLER: DaemonRequestHandler = {
  name: "task.recentEvents",
  async handle(payload, ctx) {
    const taskId = requireString(payload, "taskId")
    if (!ctx.orch.getTask(taskId)) throw new Error(`task not found: ${taskId}`)
    return { events: ctx.engineEvents?.recent(taskId) ?? [] }
  },
}

export function createDaemonHandlerRegistry(): ReadonlyMap<DaemonRequestName, DaemonRequestHandler> {
  const entries: DaemonRequestHandler[] = [
    HELLO_HANDLER,
    DAEMON_STATUS_HANDLER,
    DAEMON_STOP_HANDLER,
    ...API_HANDLERS,
    ...TASK_HANDLERS,
    ...ARCHIVE_HANDLERS,
    ...PROJECT_FORGET_HANDLERS,
    ...SCHEDULE_HANDLERS,
    ...QUOTA_RESUME_HANDLERS,
    ...FIELD_HANDLERS,
    ...CHECKPOINT_HANDLERS,
    ...SESSION_PR_HANDLERS,
    ...SCRATCH_HANDLERS,
    ...ATTACHMENT_HANDLERS,
    ...WORKTREE_HANDLERS,
    ...ATTENTION_HANDLERS,
    ...GATE_HANDLERS,
    ...WORKFLOW_HANDLERS,
    ...DOC_HANDLERS,
    ...PAGE_HANDLERS,
    ...SPACE_HANDLERS,
    ...GATEWAY_HANDLERS,
    ...MCP_HANDLERS,
    ...AUTOMATION_HANDLERS,
    ...INBOX_HANDLERS,
    ...DELIVERY_HANDLERS,
    ...DISPATCH_HANDLERS,
    ...QUEUE_HANDLERS,
    ...PARTICIPANT_HANDLERS,
    ...RUNNABILITY_HANDLERS,
    ...WORK_ITEM_HANDLERS,
    ...AGENT_TURN_HANDLERS,
    ...UI_HANDLERS,
    ...GRAPHICS_HANDLERS,
    ...ISSUE_HANDLERS,
    ...TAB_HANDLERS,
    ...ROW_STATUS_HANDLERS,
    ...PANEL_HANDLERS,
    ...PR_HANDLERS,
    DEBUG_INSPECT_HANDLER,
    ENGINE_CONTEXT_USAGE_HANDLER,
    TASK_RECENT_EVENTS_HANDLER,
    ENGINE_REPORT_HANDLER,
  ]
  return new Map(entries.map((entry) => [entry.name, entry]))
}

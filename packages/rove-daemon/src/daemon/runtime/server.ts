import { mkdir } from "node:fs/promises"
import { dirname } from "node:path"
import { ptyHostHasLiveSessions } from "../../client/pty-process.ts"
import { tightenInstalledModPermissions } from "../../mods/permissions.ts"
import { warmRepoIds } from "../../repo-id.ts"
import { HookSpool } from "../activity/hook-spool.ts"
import type { DaemonStopReason } from "../activity/stop-reason.ts"
import type { DaemonOrchestrator } from "../contracts/contracts.ts"
import { type DaemonHandlerContext, createDaemonHandlerRegistry, dispatchDaemonRequest } from "../handlers/handlers.ts"
import { pasteQueued } from "../handlers/session/handlers-queue.ts"
import { tellSkippedLater, watchWaitingAnswers } from "../handlers/work/handlers-gates.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { GraphicsImageIds } from "../infra/graphics-ids.ts"
import { acquireHomeClaim } from "../infra/home-owner.ts"
import { ensureOwnerOnlyStateDir } from "../infra/owner-only.ts"
import {
  defaultDaemonPidPath,
  defaultDaemonSocketPath,
  defaultPromptQueuePath,
  defaultRepoIdsPath,
  isWindowsPipePath,
  resolveDaemonHomeDir,
} from "../infra/paths.ts"
import { PtyLiveHold } from "../pty/pty-live-hold.ts"
import { PromptBroker } from "../stores/prompt-broker.ts"
import { PromptQueue } from "../stores/prompt-queue.ts"
import { closeDaemonStores, initDaemonStores } from "../stores/stores.ts"
import { TabCloseBroker } from "../stores/tab-close-broker.ts"
import type { TabsStore } from "../stores/tabs-store.ts"
import { WorkerStops } from "../stores/worker-stops.ts"
import { createDirectLink } from "../tasks/direct-link.ts"
import { daemonWorkflowHost } from "../workflow/daemon-host.ts"
import { afterReopening } from "./after-reopening.ts"
import { type ClientState, broadcast } from "./client-connection.ts"
import { writeDaemonCore } from "./daemon-core.ts"
import { DaemonEventBus } from "./event-bus.ts"
import { DaemonLifetime, FIRST_GUI_GRACE_MS, resolveIdleGraceMs } from "./lifetime.ts"
import { residentMarkerPath, resolveResident } from "./resident.ts"
import type { DaemonServer, DaemonServerOptions } from "./server-options.ts"
import { DaemonResources } from "./server-resources.ts"
import {
  type DaemonCoreBundle,
  bindAndArmDaemonSocket,
  buildHandlerContext,
  createDaemonSocketServer,
  createRowStatusStore,
  handleDaemonClientRequest,
  wireDaemonWatchers,
} from "./server-wiring.ts"
import { startStep } from "./start-step.ts"

export {
  blockingRpcNames,
  createDaemonHandlerRegistry,
  dispatchDaemonRequest,
  shapeDaemonError,
  type DaemonHandlerContext,
  type DaemonRequestHandler,
} from "../handlers/handlers.ts"
export { readPidFile } from "./socket-guard.ts"
export { IssuesStore, defaultIssuesStorePath } from "../stores/issues-store.ts"
export { NotesStore, defaultNotesStorePath } from "../stores/notes-store.ts"
export type { DaemonClientConnection } from "./client-connection.ts"
export type { DaemonServer, DaemonServerOptions } from "./server-options.ts"

export async function startDaemonServer(
  createOrchestrator: () => DaemonOrchestrator | Promise<DaemonOrchestrator>,
  options: DaemonServerOptions,
): Promise<DaemonServer> {
  const homeDir = resolveDaemonHomeDir(options.homeDir)
  const socketPath = options.socketPath ?? defaultDaemonSocketPath(options.homeDir)
  const lease = await acquireHomeClaim({ homeDir, socketPath })
  const resources = new DaemonResources()
  resources.defer("home lease", () => lease.release())
  resources.defer("core and connectors", () => options.onStop?.())
  try {
    const orch = await startStep(() => "loading the sessions", createOrchestrator)
    return await startOwnedServer(orch, options, resources)
  } catch (err) {
    await resources.close()
    throw err
  }
}

async function initServerRuntimeState(
  orch: DaemonOrchestrator,
  options: DaemonServerOptions,
  resources: DaemonResources,
  socketPath: string,
  pidPath: string,
  homeDir: string,
  clients: Set<ClientState>,
  stopSoon: (reason?: DaemonStopReason) => Promise<void>,
) {
  const residentMarker = residentMarkerPath(pidPath)
  const resident = resolveResident(options.resident ?? false, residentMarker)
  const lifetime = new DaemonLifetime({
    clients: function* () {
      yield* clients
    },
    idleGraceMs: resolveIdleGraceMs(),
    ...(process.env.ROVE_DAEMON_AUTOSPAWNED === "1" ? { firstGuiGraceMs: FIRST_GUI_GRACE_MS } : {}),
    keepAlive: () =>
      stores.automations.hasEnabled() ||
      ptyHold.isHeld() ||
      stores.mcp.isRunning() ||
      stores.workflows.isActive() ||
      orch.listTasks().some((task) => task.quotaResume && !task.archived && !task.deletion) ||
      (options.keepAlive?.() ?? false),
    resident,
    onIdleStop: () => void stopSoon("idle").catch((err) => logDaemonError("daemon-idle-shutdown", err)),
  })
  const ptyHold = new PtyLiveHold({
    probe: () => ptyHostHasLiveSessions(options.homeDir),
    onRelease: () => lifetime.reevaluateIdle(),
  })
  resources.defer("lifetime", () => lifetime.markStopping())
  resources.defer("pty hold", () => ptyHold.stop())

  const bus = new DaemonEventBus()
  bus.onPublish((event) => {
    broadcast(clients, { type: "event", name: event.channel, payload: event.payload })
  })

  const hookSpool = new HookSpool(homeDir)
  const stores = await startStep(
    () => "opening the stores",
    () =>
      initDaemonStores(
        orch,
        options.runtime,
        bus,
        options.homeDir,
        () => lifetime.reevaluateIdle(),
        socketPath,
        hookSpool,
      ),
  )
  resources.defer("provider gateway", () => stores.gateway.close())
  resources.defer("mcp server", () => stores.mcp.close())
  resources.defer("stores", () => closeDaemonStores(stores))
  resources.defer("routine runs", () => stores.automations.cutOffOpenRuns())
  const rowStatus = createRowStatusStore({ bus, homeDir: options.homeDir, stores, lifetime })
  stores.autoContinue.watch((taskId) => rowStatus.viewers(taskId).length > 0)
  resources.defer("row status", () => rowStatus.close())
  resources.defer("task deletions", () => stores.deletions.drain())
  stores.farArchives.resume()
  resources.defer("checkpoints", () => stores.checkpoints.drain())

  await ensureOwnerOnlyStateDir(homeDir)
  if (!isWindowsPipePath(socketPath)) await mkdir(dirname(socketPath), { recursive: true })
  await mkdir(dirname(pidPath), { recursive: true })
  tightenInstalledModPermissions(options.homeDir)

  return { residentMarker, resident, lifetime, ptyHold, bus, stores, rowStatus, hookSpool }
}

function createServerBrokers(resources: DaemonResources) {
  const handlers = createDaemonHandlerRegistry()
  const graphics = new GraphicsImageIds()
  const prompts = new PromptBroker()
  const tabCloses = new TabCloseBroker()
  resources.defer("prompts", () => {
    prompts.clear()
    tabCloses.clear()
  })
  return { handlers, graphics, prompts, tabCloses }
}

function createServerApi(
  socketPath: string,
  pidPath: string,
  startedAt: Date,
  clients: Set<ClientState>,
  lifetime: DaemonLifetime,
  resources: DaemonResources,
  bus: DaemonEventBus,
): DaemonServer {
  return {
    socketPath,
    pidPath,
    startedAt,
    clients,
    closed: resources.closed,
    reevaluateIdle: () => lifetime.reevaluateIdle(),
    publish: (channel, payload) => bus.publish(channel, payload),
    close() {
      lifetime.markStopping()
      return resources.close()
    },
  }
}

function createStopSoon(
  lifetime: DaemonLifetime,
  setReason: (reason: DaemonStopReason) => void,
  getApi: () => DaemonServer,
): (reason?: DaemonStopReason) => Promise<void> {
  return async (reason: DaemonStopReason = "stop") => {
    if (lifetime.isStopping()) return
    setReason(reason)
    lifetime.markStopping()
    setTimeout(() => {
      getApi()
        .close()
        .catch((err) => logDaemonError("daemon-shutdown", err))
    }, 0).unref()
  }
}

async function startOwnedServer(
  orch: DaemonOrchestrator,
  given: DaemonServerOptions,
  resources: DaemonResources,
): Promise<DaemonServer> {
  const opened: { tabs?: TabsStore } = {}
  const runtime = afterReopening(given.runtime, () => opened.tabs)
  const options = { ...given, runtime }
  const socketPath = options.socketPath ?? defaultDaemonSocketPath(options.homeDir)
  const pidPath = options.pidPath ?? defaultDaemonPidPath(options.homeDir)
  const homeDir = resolveDaemonHomeDir(options.homeDir)
  const startedAt = options.startedAt ?? new Date()
  const clients = new Set<ClientState>()
  const requests = new Set<Promise<void>>()
  const track = (work: Promise<void>): void => {
    const pending = work.finally(() => requests.delete(pending))
    requests.add(pending)
  }
  let stopReason: DaemonStopReason = "stop"

  const state = await initServerRuntimeState(orch, options, resources, socketPath, pidPath, homeDir, clients, (r) =>
    stopSoon(r),
  )
  const { residentMarker, resident, lifetime, ptyHold, bus, stores, rowStatus, hookSpool } = state
  opened.tabs = stores.tabs
  const serverApi = createServerApi(socketPath, pidPath, startedAt, clients, lifetime, resources, bus)
  const stopSoon = createStopSoon(
    lifetime,
    (reason) => {
      stopReason = reason
    },
    () => serverApi,
  )
  resources.defer("requests", async () => {
    while (requests.size > 0) await Promise.allSettled(requests)
  })

  const core: DaemonCoreBundle = { orch, runtime, bus, stores, rowStatus, lifetime, clients, socketPath, hookSpool }
  const { handlers, graphics, prompts, tabCloses } = createServerBrokers(resources)
  const server = createDaemonSocketServer({
    clients,
    lifetime,
    rowStatus,
    ptyHold,
    requests,
    onRequest: (req, client) =>
      handleDaemonClientRequest(req, client, { handlers, bus, stores, runtime, lifetime, clients, handlerContext }),
  })
  const waiting = new Set<string>()
  await startStep(
    () => ["reading the workspaces", ...(waiting.size > 0 ? [[...waiting].join(", ")] : [])].join(": "),
    () =>
      warmRepoIds(
        orch.listTasks().map((task) => task.repo),
        defaultRepoIdsPath(options.homeDir),
        waiting,
      ),
  )

  const { modRuntime, sessionFallback } = wireDaemonWatchers({
    core,
    options: {
      ...options,
      isViewed: (taskId) => rowStatus.viewers(taskId).length > 0,
      inUse: (taskId, tabId) =>
        rowStatus.viewers(taskId).some((viewer) => !viewer.tabId || viewer.tabId === tabId) ||
        promptQueue.list(taskId).some((item) => item.tabId === tabId),
    },
    resources,
    stopSoon,
    getSelfLink: () => selfLink,
    promptQueue: () => promptQueue,
    handlerContext,
  })
  function handlerContext(clientId: number): DaemonHandlerContext {
    return buildHandlerContext(
      {
        ...core,
        selfLink,
        sessionFallback,
        promptQueue,
        modRuntime,
        prompts,
        tabCloses,
        graphics,
        startedAt,
        homeDir,
        rawHomeDir: options.homeDir,
        stopSoon,
        track,
      },
      clientId,
    )
  }

  const selfLink = createDirectLink({ ctx: handlerContext })
  const promptQueue = new PromptQueue(
    bus,
    (taskId, tabId) => stores.activity.stateOf(taskId, tabId),
    (item) => pasteQueued(handlerContext(0), item),
    undefined,
    undefined,
    (taskId, tabId) => rowStatus.answeredAt(taskId, tabId),
    defaultPromptQueuePath(options.homeDir),
    (taskId, tabId) => stores.openTurns.list().some((turn) => turn.taskId === taskId && turn.tabId === tabId),
  )
  tellSkippedLater(handlerContext(0))
  resources.defer("waiting answers", watchWaitingAnswers(handlerContext(0)))
  resources.defer("prompt queue", () => promptQueue.close())
  rowStatus.followQueue(promptQueue)
  stores.participants.followedBy((ids) => promptQueue.dropFrom(ids))
  const workerStops = new WorkerStops(bus, () => handlerContext(0))
  resources.defer("worker stops", () => workerStops.close())

  await startStep(
    () => "opening the socket",
    () =>
      bindAndArmDaemonSocket({
        server,
        socketPath,
        pidPath,
        socketWatchMs: options.socketWatchMs,
        resident,
        residentMarker,
        clients,
        currentVersion: runtime.currentVersion,
        getStopReason: () => stopReason,
        stopSoon,
        resources,
      }),
  )
  await writeDaemonCore(homeDir, { version: runtime.currentVersion, invocation: runtime.invocation }).catch((err) =>
    logDaemonError("daemon-core", err),
  )
  resources.defer("hook spool", () => hookSpool.stop())
  await hookSpool.start(async (record, at) => {
    const report = runtime.hookReport?.(record)
    if (report) await dispatchDaemonRequest(handlers, "engine.reportEvent", { ...report, at }, handlerContext(0))
  }, socketPath)
  ptyHold.start()
  resources.defer("workflows", () => stores.workflows.close())
  await stores.workflows
    .start(
      daemonWorkflowHost(() => handlerContext(0)),
      () => lifetime.reevaluateIdle(),
    )
    .catch((err) => logDaemonError("workflows-start", err))
  return serverApi
}

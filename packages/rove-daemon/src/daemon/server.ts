import { mkdir } from "node:fs/promises"
import { type Server, createServer } from "node:net"
import { dirname } from "node:path"
import { ptyHostHasLiveSessions, sweepPtyHostSessions } from "../client/pty-process.ts"
import { readRoveEnv } from "../compat-env.ts"
import { tightenInstalledModPermissions } from "../mods/permissions.ts"
import { maybeStartModRuntime } from "../mods/runtime.ts"
import { warmRepoIds } from "../repo-id.ts"
import { createActivityObserverIo } from "./activity-observer-io.ts"
import type { CellPixelSize } from "./channels-events.ts"
import { type ClientState, broadcast, handleClientLine, writeFrame } from "./client-connection.ts"
import { ClientWriter } from "./client-writer.ts"
import { startDaemonCollectors } from "./collectors.ts"
import type { DaemonOrchestrator } from "./contracts.ts"
import { logDaemonError, logDaemonInfo } from "./crash-log.ts"
import type { DeliveryDeps } from "./delivery-ops.ts"
import { createDirectLink } from "./direct-link.ts"
import { DaemonEventBus } from "./event-bus.ts"
import { GraphicsImageIds } from "./graphics-ids.ts"
import { pasteQueued } from "./handlers-queue.ts"
import {
  type DaemonHandlerContext,
  createDaemonHandlerRegistry,
  dispatchDaemonRequest,
  objectPayload,
  shapeDaemonError,
} from "./handlers.ts"
import { acquireHomeClaim } from "./home-owner.ts"
import { writeTextAtomic } from "./json-file.ts"
import { launchSessionRecorder } from "./launch-session-recorder.ts"
import { stopDaemonProcess } from "./lifecycle.ts"
import { DaemonLifetime, FIRST_GUI_GRACE_MS, resolveIdleGraceMs } from "./lifetime.ts"
import { LineReceiver } from "./line-receiver.ts"
import { ensureOwnerOnlyStateDir } from "./owner-only.ts"
import {
  defaultDaemonPidPath,
  defaultDaemonSocketPath,
  defaultPtyHostPidPath,
  defaultPtyHostSocketPath,
  defaultRepoIdsPath,
  endpointPathFor,
  isWindowsPipePath,
  resolveDaemonHomeDir,
} from "./paths.ts"
import { PromptBroker } from "./prompt-broker.ts"
import { PromptQueue } from "./prompt-queue.ts"
import type { DaemonFrame } from "./protocol.ts"
import { aliasedKeys, ptyScopeFor } from "./pty-alias.ts"
import { type PtyOwnerResolver, startPtyExitWatch } from "./pty-exit-watch.ts"
import { PtyLiveHold } from "./pty-live-hold.ts"
import { clearResidentMarker, residentMarkerPath, resolveResident, writeResidentMarker } from "./resident.ts"
import { taskRetirer } from "./retire-task.ts"
import { RowStatusStore } from "./row-status-store.ts"
import { createDispatchRunnability } from "./runnability.ts"
import { sandboxWatchFromEnv, startSandboxWatch } from "./sandbox-watch.ts"
import { serializeTask } from "./serialize-task.ts"
import type { DaemonServer, DaemonServerOptions } from "./server-options.ts"
import { DaemonResources } from "./server-resources.ts"
import { SessionFallback } from "./session-fallback.ts"
import { createSocketOwnershipGuard, listenOnUnixSocket } from "./socket-guard.ts"
import type { DaemonStopReason, DaemonStoppingPayload } from "./stop-reason.ts"
import { closeDaemonStores, initDaemonStores } from "./stores.ts"
import { handleSubscribe } from "./subscribe.ts"
import { TabCloseBroker } from "./tab-close-broker.ts"
import { TaskDeltaTracker } from "./task-delta.ts"

export {
  blockingRpcNames,
  createDaemonHandlerRegistry,
  dispatchDaemonRequest,
  shapeDaemonError,
  type DaemonHandlerContext,
  type DaemonRequestHandler,
} from "./handlers.ts"
export { readPidFile } from "./socket-guard.ts"
export { IssuesStore, defaultIssuesStorePath } from "./issues-store.ts"
export { NotesStore, defaultNotesStorePath } from "./notes-store.ts"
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
  resources.defer(() => lease.release())
  resources.defer(() => options.onStop?.())
  try {
    const orch = await createOrchestrator()
    return await startOwnedServer(orch, options, resources)
  } catch (err) {
    await resources.close()
    throw err
  }
}

async function startOwnedServer(
  orch: DaemonOrchestrator,
  options: DaemonServerOptions,
  resources: DaemonResources,
): Promise<DaemonServer> {
  const runtime = options.runtime
  const socketPath = options.socketPath ?? defaultDaemonSocketPath(options.homeDir)
  const pidPath = options.pidPath ?? defaultDaemonPidPath(options.homeDir)
  const homeDir = resolveDaemonHomeDir(options.homeDir)
  const startedAt = options.startedAt ?? new Date()
  const clients = new Set<ClientState>()
  let nextClientId = 1
  let stopReason: DaemonStopReason = "stop"
  const requests = new Set<Promise<void>>()

  const residentMarker = residentMarkerPath(pidPath)
  const resident = resolveResident(options.resident ?? false, residentMarker)
  const lifetime = new DaemonLifetime({
    clients: function* () {
      yield* clients
    },
    idleGraceMs: resolveIdleGraceMs(),
    ...(process.env.ROVE_DAEMON_AUTOSPAWNED === "1" ? { firstGuiGraceMs: FIRST_GUI_GRACE_MS } : {}),
    keepAlive: () =>
      automations.hasEnabled() ||
      ptyHold.isHeld() ||
      (stores.spotlight?.hasActive() ?? false) ||
      stores.mcp.isRunning() ||
      (options.keepAlive?.() ?? false),
    resident,
    onIdleStop: () => void stopSoon("idle").catch((err) => logDaemonError("daemon-idle-shutdown", err)),
  })
  const ptyHold = new PtyLiveHold({
    probe: () => ptyHostHasLiveSessions(options.homeDir),
    onRelease: () => lifetime.reevaluateIdle(),
  })
  resources.defer(() => lifetime.markStopping())
  resources.defer(() => ptyHold.stop())

  const graphics = new GraphicsImageIds()
  const bus = new DaemonEventBus()
  bus.onPublish((event) => {
    broadcast(clients, { type: "event", name: event.channel, payload: event.payload })
  })

  const stores = await initDaemonStores(
    orch,
    runtime,
    bus,
    options.homeDir,
    () => lifetime.reevaluateIdle(),
    socketPath,
  )
  const { activity, deletions, automations, deliveries, quotaUsage, inbox, gates } = stores
  const deliveryDeps: DeliveryDeps = {
    deliveries,
    inbox,
    orch,
    automations,
    stopEngineTab: (taskId, tabId) => runtime.stopTaskEngineTab(taskId, tabId, ptyScopeFor(orch.listTasks(), taskId)),
    retireTask: taskRetirer(orch, deletions),
  }
  const runnability = createDispatchRunnability(
    { orch, activity, gates, deliveries },
    quotaUsage,
    runtime.defaultTaskVendor,
  )
  resources.defer(() => closeDaemonStores(stores))
  const rowStatus = new RowStatusStore({
    bus,
    listSessions: createActivityObserverIo(options.homeDir, runtime, activity).listSessions,
    onSessions: (sessions) =>
      void stores.aliases.reconcile(sessions).catch((err) => logDaemonError("alias-reconcile", err)),
    readEpisode: (taskId, tabId, at) => inbox.markRead(taskId, tabId, at),
    dropEpisode: (taskId, tabId, at) => inbox.deleteEpisode(taskId, tabId, at),
    onRestored: (sessions) => void inbox.recordRestored(sessions).catch((err) => logDaemonError("inbox-restored", err)),
    anyGui: () => lifetime.guiCount() > 0,
    tabIdsOf: (taskId) => stores.tabs.get(taskId).state?.tabs.map((tab) => tab.id) ?? null,
  })
  resources.defer(() => rowStatus.close())
  resources.defer(() => deletions.drain())
  resources.defer(() => stores.checkpoints.drain())
  resources.defer(async () => {
    await Promise.allSettled(requests)
  })

  await ensureOwnerOnlyStateDir(homeDir)
  if (!isWindowsPipePath(socketPath)) await mkdir(dirname(socketPath), { recursive: true })
  await mkdir(dirname(pidPath), { recursive: true })
  tightenInstalledModPermissions(options.homeDir)

  const server: Server = createServer((socket) => {
    const client: ClientState = {
      id: nextClientId++,
      connectedAt: new Date(),
      socket,
      writer: new ClientWriter(socket, {
        onOverflow: ({ queuedBytes, frames, frameBytes }) => {
          logDaemonInfo(
            "backpressure",
            `disconnecting client #${client.id} (${client.holdsLifetime ? "gui" : client.subscribed ? "pane" : "unsubscribed"}, last request ${client.lastRequest ?? "none"}): queue held ${queuedBytes} B in ${frames} frame(s), this frame ${frameBytes} B`,
          )
          socket.destroy()
        },
      }),
      subscribed: false,
      holdsLifetime: false,
      channels: null,
      cellPixelSize: null,
    }
    clients.add(client)

    const receiver = new LineReceiver()
    socket.on("data", (chunk: Buffer) => {
      if (
        !receiver.push(chunk, (line) =>
          handleClientLine(client, line, (req, c) => {
            if (lifetime.isStopping()) return
            client.lastRequest = req.name
            const pending = handleRequest(req, c).finally(() => requests.delete(pending))
            requests.add(pending)
          }),
        )
      ) {
        logDaemonInfo(
          "framing",
          `disconnecting client #${client.id} (${client.holdsLifetime ? "gui" : client.subscribed ? "pane" : "unsubscribed"}, last request ${client.lastRequest ?? "none"}): request exceeded 8MiB`,
        )
        socket.destroy()
      }
    })
    socket.on("error", () => {})
    socket.on("close", () => {
      clients.delete(client)
      rowStatus.dropClient(client.id)
      if (client.subscribed) {
        logDaemonInfo(
          "conn",
          `client #${client.id} (${client.holdsLifetime ? "gui" : "pane"}) disconnected — ${clients.size} client(s), ${lifetime.guiCount()} gui left`,
        )
      }
      if (client.holdsLifetime) {
        void ptyHold.probeSoon().then(() => lifetime.clientDisconnected(true))
      }
    })
  })

  let sweep: Promise<void> | undefined
  let sweepNeeded = false
  const scheduleSweep = (): void => {
    sweepNeeded = true
    sweep ??= (async () => {
      while (sweepNeeded && !lifetime.isStopping()) {
        sweepNeeded = false
        await sweepPtyHostSessions(
          () => (lifetime.isStopping() ? null : orch.listTasks().map((task) => task.id)),
          options.homeDir,
          () => aliasedKeys(orch.listTasks()),
        )
      }
    })().finally(() => {
      sweep = undefined
      if (sweepNeeded && !lifetime.isStopping()) scheduleSweep()
    })
  }
  resources.defer(async () => {
    await sweep
  })
  await warmRepoIds(
    orch.listTasks().map((task) => task.repo),
    defaultRepoIdsPath(options.homeDir),
  )
  const taskDeltas = new TaskDeltaTracker()
  const unsubscribeStore = orch.subscribeTasks((snapshot) => {
    const { state, delta } = taskDeltas.next(snapshot.map(serializeTask))
    bus.publish("task.snapshot", state)
    broadcast(clients, { type: "event", name: "task.delta", payload: delta })
    scheduleSweep()
  })
  resources.defer(unsubscribeStore)
  deletions.resume(orch.listTasks())

  bus.publish("active-task", { taskId: orch.activeTaskSignal?.()?.() ?? null })

  const ownerOf: PtyOwnerResolver = (taskId, tabId, at) => stores.aliases.ownerOf(taskId, tabId, at)
  const tabsOf = (taskId: string) => stores.tabs.get(taskId).state
  const recordLaunch = launchSessionRecorder(orch, runtime, stores.tabs)
  const stopCollectors = startDaemonCollectors(
    orch,
    runtime,
    bus,
    (channel) => lifetime.hasSubscribersFor(channel),
    {
      ...options,
      ownerOf,
      tabsOf,
      onLiveEngine(taskId, tabId, vendor) {
        rowStatus.setEngine(taskId, tabId, vendor)
        if (vendor) recordLaunch(taskId, tabId, vendor)
      },
    },
    quotaUsage,
    {
      store: automations,
      deliveryDeps,
      link: () => selfLink,
      mods: () => modRuntime,
      inbox,
      gates,
      runnability,
      dispatches: stores.dispatches,
      pendingStarts: stores.pendingStarts,
      socketPath,
    },
    activity,
    inbox,
  )

  resources.defer(stopCollectors)

  const sandboxWatch = sandboxWatchFromEnv()
  if (sandboxWatch) {
    const retire = async (reason: string): Promise<void> => {
      logDaemonInfo("sandbox", `${reason} — ending this dev sandbox (PTY host, engines, daemon)`)
      await stopDaemonProcess(defaultPtyHostSocketPath(options.homeDir), defaultPtyHostPidPath(options.homeDir), {
        force: true,
      }).catch((err) => logDaemonError("sandbox-retire", err))
      await stopSoon("stop")
    }
    const everyMs = Number(readRoveEnv("SANDBOX_WATCH_MS")) || undefined
    resources.defer(startSandboxWatch(sandboxWatch, retire, everyMs))
  }

  const modRuntime = maybeStartModRuntime(bus, options, socketPath, (line) => logDaemonInfo("mod-runtime", line))
  resources.defer(() => modRuntime?.stop())
  const sessionFallback = new SessionFallback()
  const stopPtyExitWatch = startPtyExitWatch({
    ...(options.homeDir ? { homeDir: options.homeDir } : {}),
    mods: () => modRuntime,
    activity,
    inbox,
    deliveries: deliveryDeps,
    ownerOf,
    onStartupFailure: (taskId, tabId) => {
      const prior = activity.stateOf(taskId, tabId)
      if (prior === undefined || prior === "idle")
        void sessionFallback.continue(handlerContext(0), taskId, tabId, "startup")
    },
    log: (line) => logDaemonInfo("mod-runtime", line),
  })

  resources.defer(stopPtyExitWatch)

  const prompts = new PromptBroker()
  const tabCloses = new TabCloseBroker()
  resources.defer(() => {
    prompts.clear()
    tabCloses.clear()
  })

  const sockGuard = createSocketOwnershipGuard({
    socketPath,
    pidPath,
    ...(options.socketWatchMs !== undefined ? { watchMs: options.socketWatchMs } : {}),
    onLost: () => {
      logDaemonInfo("sock", "socket path was taken over or removed — stopping so clients reconnect to the new owner")
      void stopSoon("socket-lost").catch((err) => logDaemonError("daemon-socket-lost-shutdown", err))
    },
  })
  const serverApi: DaemonServer = {
    socketPath,
    pidPath,
    startedAt,
    clients,
    reevaluateIdle: () => lifetime.reevaluateIdle(),
    close() {
      lifetime.markStopping()
      return resources.close()
    },
  }
  resources.defer(async () => {
    const payload: DaemonStoppingPayload = { reason: stopReason, roveVersion: runtime.currentVersion }
    broadcast(clients, { type: "event", name: "daemon.stopping", payload })
    for (const client of clients) client.socket.destroy()
    await sockGuard.release(server)
  })

  const handlers = createDaemonHandlerRegistry()

  function handlerContext(clientId: number): DaemonHandlerContext {
    return {
      orch,
      runtime,
      bus,
      ...stores,
      rowStatus,
      selfLink,
      sessionFallback,
      promptQueue,
      ...(modRuntime ? { mods: modRuntime } : {}),
      prompts,
      tabCloses,
      graphics,
      daemon: {
        startedAt,
        socketPath,
        homeDir,
        ptySocketPath: () => defaultPtyHostSocketPath(options.homeDir),
        pid: process.pid,
        resident: lifetime.isResident(),
        guiCount: () => lifetime.guiCount(),
        guiCellSizes: () => {
          const sizes: CellPixelSize[] = []
          for (const c of clients) if (c.holdsLifetime && c.cellPixelSize) sizes.push(c.cellPixelSize)
          return sizes
        },
        clientCount: () => clients.size,
        hasSubscribersFor: (channel) => lifetime.hasSubscribersFor(channel),
        stopSoon,
        reevaluateIdle: () => lifetime.reevaluateIdle(),
      },
      clientId,
    }
  }

  const selfLink = createDirectLink({ ctx: handlerContext })
  const promptQueue = new PromptQueue(
    bus,
    (taskId, tabId) => activity.stateOf(taskId, tabId),
    (item) => pasteQueued(handlerContext(0), item),
  )
  resources.defer(() => promptQueue.close())

  await listenOnUnixSocket(server, socketPath)
  await sockGuard.arm(server)
  await writeTextAtomic(pidPath, `${process.pid}\n`)
  await writeTextAtomic(endpointPathFor(pidPath), `${socketPath}\n`)
  if (resident) {
    writeResidentMarker(residentMarker)
    resources.defer(() => {
      if (stopReason === "stop") clearResidentMarker(residentMarker)
    })
  }

  async function stopSoon(reason: DaemonStopReason = "stop"): Promise<void> {
    if (lifetime.isStopping()) return
    stopReason = reason
    lifetime.markStopping()
    setTimeout(() => {
      serverApi.close().catch((err) => logDaemonError("daemon-shutdown", err))
    }, 0).unref()
  }

  async function dispatch(req: Extract<DaemonFrame, { type: "request" }>, client: ClientState): Promise<unknown> {
    if (req.name === "subscribe") {
      const hadSubscribers = lifetime.hasSubscribers()
      const result = handleSubscribe(client, objectPayload(req.payload), {
        bus,
        activity,
        lifetime,
        clientCount: () => clients.size,
        writeEvent: (target, name, payload) => writeFrame(target as ClientState, { type: "event", name, payload }),
      })
      if (!hadSubscribers && lifetime.hasSubscribers()) {
        void quotaUsage.refreshOverlay()
        for (const vendor of runtime.vendorsWithQuotaProbe()) void quotaUsage.refreshIfDue(vendor)
      }
      return result
    }
    return dispatchDaemonRequest(handlers, req.name, req.payload, handlerContext(client.id))
  }

  async function handleRequest(req: Extract<DaemonFrame, { type: "request" }>, client: ClientState): Promise<void> {
    try {
      const payload = await dispatch(req, client)
      writeFrame(client, { type: "response", id: req.id, name: req.name, payload })
    } catch (err) {
      writeFrame(client, { type: "response", id: req.id, name: req.name, error: shapeDaemonError(err) })
    }
  }

  ptyHold.start()
  return serverApi
}

import { type Server, createServer } from "node:net"
import { sweepPtyHostSessions } from "../../client/pty-process.ts"
import { readRoveEnv } from "../../compat-env.ts"
import { SHUTDOWN_GRACE_MS } from "../../mods/hook-run.ts"
import { type ModRuntime, maybeStartModRuntime } from "../../mods/runtime.ts"
import { listObservedPtyHost } from "../activity/activity-observer-io.ts"
import { dropGonePaneAsks } from "../activity/asks/gone-panes.ts"
import type { HookSpool } from "../activity/hook-spool.ts"
import { claimRestorer } from "../activity/restore-claim.ts"
import type { DaemonStopReason, DaemonStoppingPayload } from "../activity/stop-reason.ts"
import type { CellPixelSize } from "../contracts/channels-events.ts"
import type { DaemonOrchestrator } from "../contracts/contracts.ts"
import type { DaemonFrame, DaemonRequestName } from "../contracts/protocol.ts"
import {
  type DaemonHandlerContext,
  type DaemonRequestHandler,
  dispatchDaemonRequest,
  objectPayload,
  shapeDaemonError,
} from "../handlers/handlers.ts"
import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"
import type { GraphicsImageIds } from "../infra/graphics-ids.ts"
import { writeTextAtomic } from "../infra/json-file.ts"
import { defaultPtyHostPidPath, defaultPtyHostSocketPath, endpointPathFor } from "../infra/paths.ts"
import { prSettledInto } from "../pr/pr-now.ts"
import { aliasedKeys, ptyScopeFor } from "../pty/pty-alias.ts"
import { type PtyOwnerResolver, startPtyExitWatch } from "../pty/pty-exit-watch.ts"
import type { PtyLiveHold } from "../pty/pty-live-hold.ts"
import { launchSessionRecorder } from "../quota/launch-session-recorder.ts"
import { createDispatchRunnability } from "../quota/runnability.ts"
import { SessionFallback } from "../quota/session-fallback.ts"
import type { DeliveryDeps } from "../stores/delivery-ops.ts"
import type { PromptBroker } from "../stores/prompt-broker.ts"
import type { PromptQueue } from "../stores/prompt-queue.ts"
import { RowStatusStore } from "../stores/row-status-store.ts"
import type { DaemonStores } from "../stores/stores.ts"
import type { TabCloseBroker } from "../stores/tab-close-broker.ts"
import { taskRetirer } from "../tasks/retire-task.ts"
import { serializeTask } from "../tasks/serialize-task.ts"
import { TaskDeltaTracker } from "../tasks/task-delta.ts"
import { sandboxWatchFromEnv, startSandboxWatch } from "../worktree/sandbox-watch.ts"
import { type ClientState, broadcast, broadcastTaskDelta, handleClientLine, writeFrame } from "./client-connection.ts"
import { ClientWriter } from "./client-writer.ts"
import { startDaemonCollectors } from "./collectors.ts"
import type { DaemonEventBus } from "./event-bus.ts"
import { stopDaemonProcess } from "./lifecycle.ts"
import type { DaemonLifetime } from "./lifetime.ts"
import { LineReceiver } from "./line-receiver.ts"
import { clearResidentMarker, writeResidentMarker } from "./resident.ts"
import type { DaemonRuntimeAdapter } from "./runtime.ts"
import type { DaemonServerOptions } from "./server-options.ts"
import type { DaemonResources } from "./server-resources.ts"
import { createSocketOwnershipGuard, listenOnUnixSocket } from "./socket-guard.ts"
import { handleSubscribe } from "./subscribe.ts"

export type DaemonRequestFrame = Extract<DaemonFrame, { type: "request" }>

const COLLECTORS_STOP_MS = 2_000

export function createRowStatusStore(deps: {
  readonly bus: DaemonEventBus
  readonly homeDir: string | undefined
  readonly stores: DaemonStores
  readonly lifetime: DaemonLifetime
}): RowStatusStore {
  const { bus, homeDir, stores, lifetime } = deps
  return new RowStatusStore({
    bus,
    listSessions: async () => {
      const askedAt = Date.now()
      const host = await listObservedPtyHost(homeDir)
      await stores.openTurns.reconcile(host, askedAt).catch((err) => logDaemonError("open-turns", err))
      if (host) {
        const panes = {
          activity: stores.activity,
          inbox: stores.inbox,
          ownerOf: stores.aliases.ownerOf.bind(stores.aliases),
        }
        await dropGonePaneAsks(host.sessions, askedAt, panes).catch((err) => logDaemonError("gone-panes", err))
      }
      return host?.sessions ?? null
    },
    onSessions: (sessions) =>
      void stores.aliases.reconcile(sessions).catch((err) => logDaemonError("alias-reconcile", err)),
    readEpisode: (taskId, tabId, at) => stores.inbox.markRead(taskId, tabId, at),
    dropEpisode: (taskId, tabId, at) => stores.inbox.deleteEpisode(taskId, tabId, at),
    onRestored: (sessions) =>
      void stores.inbox.recordRestored(sessions).catch((err) => logDaemonError("inbox-restored", err)),
    anyGui: () => lifetime.guiCount() > 0,
    tabIdsOf: (taskId) => stores.tabs.get(taskId).state?.tabs.map((tab) => tab.id) ?? null,
    tablessOf: (taskId) => stores.activity.tablessOf(taskId),
  })
}

export function createDaemonSocketServer(deps: {
  readonly clients: Set<ClientState>
  readonly lifetime: DaemonLifetime
  readonly rowStatus: RowStatusStore
  readonly ptyHold: PtyLiveHold
  readonly requests: Set<Promise<void>>
  readonly onRequest: (req: DaemonRequestFrame, client: ClientState) => Promise<void>
}): Server {
  let nextClientId = 1
  const { clients, lifetime, rowStatus, ptyHold, requests, onRequest } = deps
  return createServer((socket) => {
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
      gone: new AbortController(),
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
            const pending = onRequest(req, c).finally(() => requests.delete(pending))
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
      client.gone.abort()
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
}

export function createPtySessionSweeper(deps: {
  readonly orch: DaemonOrchestrator
  readonly lifetime: DaemonLifetime
  readonly homeDir: string | undefined
}): { scheduleSweep: () => void; drain: () => Promise<void> } {
  let sweep: Promise<void> | undefined
  let sweepNeeded = false
  const scheduleSweep = (): void => {
    sweepNeeded = true
    sweep ??= (async () => {
      while (sweepNeeded && !deps.lifetime.isStopping()) {
        sweepNeeded = false
        await sweepPtyHostSessions(
          () => (deps.lifetime.isStopping() ? null : deps.orch.listTasks().map((task) => task.id)),
          deps.homeDir,
          () => aliasedKeys(deps.orch.listTasks()),
        )
      }
    })().finally(() => {
      sweep = undefined
      if (sweepNeeded && !deps.lifetime.isStopping()) scheduleSweep()
    })
  }
  return {
    scheduleSweep,
    async drain() {
      await sweep
    },
  }
}

export function wireSandboxWatch(deps: {
  readonly homeDir: string | undefined
  readonly stopSoon: (reason?: DaemonStopReason) => Promise<void>
  readonly resources: DaemonResources
}): void {
  const sandboxWatch = sandboxWatchFromEnv()
  if (!sandboxWatch) return
  const retire = async (reason: string): Promise<void> => {
    logDaemonInfo("sandbox", `${reason} — ending this dev sandbox (PTY host, engines, daemon)`)
    await stopDaemonProcess(defaultPtyHostSocketPath(deps.homeDir), defaultPtyHostPidPath(deps.homeDir), {
      force: true,
    }).catch((err) => logDaemonError("sandbox-retire", err))
    await deps.stopSoon("stop")
  }
  const everyMs = Number(readRoveEnv("SANDBOX_WATCH_MS")) || undefined
  deps.resources.defer("sandbox watch", startSandboxWatch(sandboxWatch, retire, everyMs))
}

export function buildHandlerContext(
  deps: {
    readonly orch: DaemonOrchestrator
    readonly runtime: DaemonRuntimeAdapter
    readonly bus: DaemonEventBus
    readonly stores: DaemonStores
    readonly rowStatus: RowStatusStore
    readonly selfLink: DaemonHandlerContext["selfLink"]
    readonly sessionFallback: SessionFallback
    readonly promptQueue: PromptQueue
    readonly modRuntime: ModRuntime | null
    readonly prompts: PromptBroker
    readonly tabCloses: TabCloseBroker
    readonly graphics: GraphicsImageIds
    readonly startedAt: Date
    readonly socketPath: string
    readonly homeDir: string
    readonly rawHomeDir: string | undefined
    readonly lifetime: DaemonLifetime
    readonly clients: Set<ClientState>
    readonly stopSoon: (reason?: DaemonStopReason) => Promise<void>
    readonly track: (work: Promise<void>) => void
    readonly hookSpool: HookSpool
  },
  clientId: number,
): DaemonHandlerContext {
  return {
    orch: deps.orch,
    runtime: deps.runtime,
    bus: deps.bus,
    ...deps.stores,
    rowStatus: deps.rowStatus,
    selfLink: deps.selfLink,
    sessionFallback: deps.sessionFallback,
    promptQueue: deps.promptQueue,
    ...(deps.modRuntime ? { mods: deps.modRuntime } : {}),
    prompts: deps.prompts,
    tabCloses: deps.tabCloses,
    graphics: deps.graphics,
    track: deps.track,
    hookSpool: deps.hookSpool,
    daemon: {
      startedAt: deps.startedAt,
      socketPath: deps.socketPath,
      homeDir: deps.homeDir,
      ptySocketPath: () => defaultPtyHostSocketPath(deps.rawHomeDir),
      pid: process.pid,
      resident: deps.lifetime.isResident(),
      stopSignal: deps.lifetime.stopSignal,
      guiCount: () => deps.lifetime.guiCount(),
      guiCellSizes: () => {
        const sizes: CellPixelSize[] = []
        for (const c of deps.clients) if (c.holdsLifetime && c.cellPixelSize) sizes.push(c.cellPixelSize)
        return sizes
      },
      clientCount: () => deps.clients.size,
      hasSubscribersFor: (channel) => deps.lifetime.hasSubscribersFor(channel),
      stopSoon: deps.stopSoon,
      reevaluateIdle: () => deps.lifetime.reevaluateIdle(),
    },
    clientId,
  }
}

export async function handleDaemonClientRequest(
  req: DaemonRequestFrame,
  client: ClientState,
  deps: {
    readonly handlers: ReadonlyMap<DaemonRequestName, DaemonRequestHandler>
    readonly bus: DaemonEventBus
    readonly stores: DaemonStores
    readonly runtime: DaemonRuntimeAdapter
    readonly lifetime: DaemonLifetime
    readonly clients: Set<ClientState>
    readonly handlerContext: (clientId: number) => DaemonHandlerContext
  },
): Promise<void> {
  try {
    let payload: unknown
    if (req.name === "subscribe") {
      const hadSubscribers = deps.lifetime.hasSubscribers()
      payload = handleSubscribe(client, objectPayload(req.payload), {
        bus: deps.bus,
        activity: deps.stores.activity,
        lifetime: deps.lifetime,
        clientCount: () => deps.clients.size,
        writeEvent: (target, name, data) => writeFrame(target as ClientState, { type: "event", name, payload: data }),
      })
      if (!hadSubscribers && deps.lifetime.hasSubscribers()) {
        void deps.stores.quotaUsage.refreshOverlay()
        for (const vendor of deps.runtime.vendorsWithQuotaProbe()) void deps.stores.quotaUsage.refreshIfDue(vendor)
      }
    } else {
      const ctx = { ...deps.handlerContext(client.id), gone: client.gone.signal }
      const from = req.from === undefined ? {} : { from: String(req.from) }
      payload = await dispatchDaemonRequest(deps.handlers, req.name, req.payload, { ...ctx, ...from })
    }
    writeFrame(client, { type: "response", id: req.id, name: req.name, payload })
  } catch (err) {
    writeFrame(client, { type: "response", id: req.id, name: req.name, error: shapeDaemonError(err) })
  }
}

export interface DaemonCoreBundle {
  readonly orch: DaemonOrchestrator
  readonly runtime: DaemonRuntimeAdapter
  readonly bus: DaemonEventBus
  readonly stores: DaemonStores
  readonly rowStatus: RowStatusStore
  readonly lifetime: DaemonLifetime
  readonly clients: Set<ClientState>
  readonly socketPath: string
  readonly hookSpool: HookSpool
}

function wireTaskSnapshotAndCollectors(deps: {
  readonly core: DaemonCoreBundle
  readonly options: DaemonServerOptions
  readonly resources: DaemonResources
  readonly deliveryDeps: DeliveryDeps
  readonly ownerOf: PtyOwnerResolver
  readonly modRuntime: ModRuntime | null
  readonly getSelfLink: () => DaemonHandlerContext["selfLink"]
  readonly promptQueue: () => PromptQueue
}): void {
  const { orch, runtime, bus, stores, rowStatus, lifetime, clients, socketPath } = deps.core
  const { activity, deletions, automations, deliveries, quotaUsage, inbox, gates } = stores
  const runnability = createDispatchRunnability(
    { orch, activity, gates, deliveries },
    quotaUsage,
    runtime.defaultTaskVendor,
  )
  const sweeper = createPtySessionSweeper({ orch, lifetime, homeDir: deps.options.homeDir })
  deps.resources.defer("session sweep", () => sweeper.drain())
  const taskDeltas = new TaskDeltaTracker()
  deps.resources.defer(
    "task feed",
    orch.subscribeTasks((snapshot) => {
      const { state: snap, delta } = taskDeltas.next(snapshot.map(serializeTask))
      bus.publish("task.snapshot", snap)
      broadcastTaskDelta(clients, delta, snap)
      sweeper.scheduleSweep()
    }),
  )
  deletions.resume(orch.listTasks())
  bus.publish("active-task", { taskId: orch.activeTaskSignal?.()?.() ?? null })

  const recordLaunch = launchSessionRecorder(orch, runtime, stores.tabs)
  const restoreClaim = claimRestorer(inbox, activity)
  deps.resources.defer(
    "collectors",
    startDaemonCollectors(
      orch,
      runtime,
      bus,
      (channel) => lifetime.hasSubscribersFor(channel),
      {
        ...deps.options,
        ownerOf: deps.ownerOf,
        turns: stores.openTurns,
        tabsOf: (taskId) => stores.tabs.get(taskId).state,
        onPrSettled: prSettledInto(stores.outcomes),
        onLooked: (tabs) => deps.promptQueue().look(tabs),
        onPromptClosed: (taskId, tabId, at) => rowStatus.setAnswered(taskId, tabId, at),
        onLiveEngine(taskId, tabId, vendor) {
          rowStatus.setEngine(taskId, tabId, vendor)
          if (!vendor) return
          recordLaunch(taskId, tabId, vendor)
          restoreClaim(taskId, tabId)
        },
      },
      quotaUsage,
      {
        store: automations,
        deliveryDeps: deps.deliveryDeps,
        link: () => deps.getSelfLink(),
        mods: () => deps.modRuntime,
        inbox,
        gates,
        runnability,
        dispatches: stores.dispatches,
        pendingStarts: stores.pendingStarts,
        socketPath,
        stopping: lifetime.stopSignal,
      },
      activity,
      inbox,
    ),
    COLLECTORS_STOP_MS,
  )
}

export function wireDaemonWatchers(deps: {
  readonly core: DaemonCoreBundle
  readonly options: DaemonServerOptions
  readonly resources: DaemonResources
  readonly stopSoon: (reason?: DaemonStopReason) => Promise<void>
  readonly getSelfLink: () => DaemonHandlerContext["selfLink"]
  readonly handlerContext: (clientId: number) => DaemonHandlerContext
  readonly promptQueue: () => PromptQueue
}): { readonly modRuntime: ModRuntime | null; readonly sessionFallback: SessionFallback } {
  const { orch, runtime, bus, stores, socketPath } = deps.core
  const { activity, deletions, automations, deliveries, inbox } = stores
  const deliveryDeps: DeliveryDeps = {
    deliveries,
    inbox,
    orch,
    automations,
    stopEngineTab: (taskId, tabId) => runtime.stopTaskEngineTab(taskId, tabId, ptyScopeFor(orch.listTasks(), taskId)),
    retireTask: taskRetirer(orch, deletions),
  }
  const ownerOf: PtyOwnerResolver = (taskId, tabId, at) => stores.aliases.ownerOf(taskId, tabId, at)
  const modRuntime = maybeStartModRuntime(bus, deps.options, socketPath, (line) => logDaemonInfo("mod-runtime", line))
  deps.resources.defer("mods", () => modRuntime?.stop(), SHUTDOWN_GRACE_MS + 500)
  wireTaskSnapshotAndCollectors({
    core: deps.core,
    options: deps.options,
    resources: deps.resources,
    deliveryDeps,
    ownerOf,
    modRuntime,
    getSelfLink: deps.getSelfLink,
    promptQueue: deps.promptQueue,
  })
  wireSandboxWatch({ homeDir: deps.options.homeDir, stopSoon: deps.stopSoon, resources: deps.resources })
  const sessionFallback = new SessionFallback()
  deps.resources.defer(
    "pty exits",
    startPtyExitWatch({
      ...(deps.options.homeDir ? { homeDir: deps.options.homeDir } : {}),
      mods: () => modRuntime,
      activity,
      inbox,
      turns: stores.openTurns,
      deliveries: deliveryDeps,
      ownerOf,
      onStartupFailure: (taskId, tabId) => {
        const prior = activity.stateOf(taskId, tabId)
        if (prior === undefined || prior === "idle") {
          void sessionFallback.continue(deps.handlerContext(0), taskId, tabId, "startup")
        }
      },
      log: (line) => logDaemonInfo("mod-runtime", line),
    }),
  )
  return { modRuntime, sessionFallback }
}

export async function bindAndArmDaemonSocket(deps: {
  readonly server: Server
  readonly socketPath: string
  readonly pidPath: string
  readonly socketWatchMs: number | undefined
  readonly resident: boolean
  readonly residentMarker: string
  readonly clients: Set<ClientState>
  readonly currentVersion: string
  readonly getStopReason: () => DaemonStopReason
  readonly stopSoon: (reason?: DaemonStopReason) => Promise<void>
  readonly resources: DaemonResources
}): Promise<void> {
  const { server, socketPath, pidPath, clients, resources } = deps
  const sockGuard = createSocketOwnershipGuard({
    socketPath,
    pidPath,
    ...(deps.socketWatchMs !== undefined ? { watchMs: deps.socketWatchMs } : {}),
    onLost: () => {
      logDaemonInfo("sock", "socket path was taken over or removed — stopping so clients reconnect to the new owner")
      void deps.stopSoon("socket-lost").catch((err) => logDaemonError("daemon-socket-lost-shutdown", err))
    },
  })
  resources.defer("socket", async () => {
    const payload: DaemonStoppingPayload = { reason: deps.getStopReason(), roveVersion: deps.currentVersion }
    broadcast(clients, { type: "event", name: "daemon.stopping", payload })
    for (const client of clients) client.socket.destroy()
    await sockGuard.release(server)
  })
  await listenOnUnixSocket(server, socketPath)
  await sockGuard.arm(server)
  await writeTextAtomic(pidPath, `${process.pid}\n`)
  await writeTextAtomic(endpointPathFor(pidPath), `${socketPath}\n`)
  if (deps.resident) {
    writeResidentMarker(deps.residentMarker)
    resources.defer("resident marker", () => {
      if (deps.getStopReason() === "stop") clearResidentMarker(deps.residentMarker)
    })
  }
}

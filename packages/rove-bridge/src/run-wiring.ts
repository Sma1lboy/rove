import { join } from "node:path"
import { executeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { REMOTE_CALLER } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { MachineFeed } from "@sma1lboy/rove-client/machines/feed.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { holdsTask } from "@sma1lboy/rove-core/machines/ask-machine.ts"
import {
  forwardVerb,
  invokeRouted,
  machineDaemonSocket,
  machineRequest,
  requireMachine,
} from "@sma1lboy/rove-core/machines/forward.ts"
import { dedupeMachines, listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import { localPtySocketPath } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { ensureDaemonReachable } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { ensurePtyHostReachable } from "@sma1lboy/rove-daemon/client/pty-process.ts"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/automations/file-watch-trigger.ts"
import { defaultDaemonSocketPath, defaultPtyHostSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { defaultUiPrefsStatePath } from "@sma1lboy/rove-daemon/daemon/infra/product-paths.ts"
import { stillAdmitted } from "./auth/admit.ts"
import { addDevice, deviceOf, listDevices, relayLink } from "./auth/auth.ts"
import { createAccessVerifier } from "./auth/cf-access.ts"
import { CredentialSockets } from "./auth/credential-sockets.ts"
import { guestDeps } from "./auth/guest.ts"
import { LOCAL_CREDENTIAL, plainLocalRun } from "./auth/local-access.ts"
import { type PairCodeSession, openPairCode, whereIs } from "./auth/pair-code.ts"
import { createPairingGate } from "./auth/pairing-gate.ts"
import { participantDeps } from "./auth/participants.ts"
import { createSignIn } from "./auth/sign-in.ts"
import { SpaceLinks } from "./auth/spaces/space-links.ts"
import { createWebLogin, loginDeviceName } from "./auth/web-login.ts"
import { type BridgeArgs, DEFAULT_RELAY_SERVER } from "./cli-args.ts"
import { computerName } from "./computer-name.ts"
import { botTails, fileLineStore, withBotSaid } from "./feeds/bot-lines.ts"
import { DispatchFeed } from "./feeds/dispatch-feed.ts"
import { EngineEventFeed } from "./feeds/engine-events.ts"
import { codeHome } from "./feeds/far/code.ts"
import { farStatus } from "./feeds/far/status.ts"
import { TaskFeed } from "./feeds/feed.ts"
import { NoticeFeed } from "./feeds/notices.ts"
import { PanelFeed } from "./feeds/panels.ts"
import { PromptFeed } from "./feeds/prompts.ts"
import { type FarStatus, RowStatusFeed } from "./feeds/row-status.ts"
import type { SpacePresence } from "./feeds/spaces/space-presence.ts"
import { SPACE_CHANNELS, wireSpaces } from "./feeds/spaces/space-wiring.ts"
import { createStateReader } from "./feeds/state-reader.ts"
import { TabFeed } from "./feeds/tab-feed.ts"
import { createBridgeTranscriptFeed } from "./feeds/transcript-feed.ts"
import { usageStore } from "./feeds/usage-store.ts"
import { withInboxBotRows } from "./inbox-agent.ts"
import { createBridgeApi } from "./ops/api.ts"
import { machineStore } from "./ops/machines/machines.ts"
import { alertPrefs } from "./ops/settings/alert-prefs.ts"
import type { SpaceFeed } from "./ops/spaces/space-feed.ts"
import type { BridgeApi } from "./ops/types.ts"
import { type RoveOps, createRoveOps } from "./rove-ops.ts"
import { watchThemePick } from "./theme/theme-watch.ts"
import { LocalPortProxy, proxyFiles } from "./transport/local-proxy.ts"
import { BridgeError, pushEvent } from "./transport/protocol.ts"
import { PushHub } from "./transport/push.ts"
import {
  PHONE_PAIR_WINDOW_MS,
  type RelayRef,
  claimRelay,
  pairedPhones,
  phoneDeviceName,
  relayHeld,
  relayHolder,
  saveRelayServer,
  startRelay,
} from "./transport/relay.ts"
import type { BridgeDeps } from "./transport/server.ts"
import type { WebRoot } from "./transport/web-static.ts"
import { WidgetGrants } from "./widgets/grants.ts"
import { WidgetHub } from "./widgets/hub.ts"

const TICK_MS = 15_000
const TABS_DEBOUNCE_MS = 200
const STATUS_RECONNECT_MS = 1_000
const STATUS_RECONNECT_MAX_MS = 30_000

export interface BridgeRuntime {
  readonly verbClient: RoveDaemonClient
  readonly api: BridgeApi
  readonly ops: RoveOps
  readonly feed: TaskFeed
  readonly notices: NoticeFeed
  readonly prompts: PromptFeed
  readonly panels: PanelFeed
  readonly engineEvents: EngineEventFeed
  readonly mods: NonNullable<BridgeDeps["mods"]>
  readonly tabs: TabFeed
  readonly transcripts: NonNullable<BridgeDeps["transcripts"]>
  readonly rowStatus: RowStatusFeed
  readonly connectorHealth: ReturnType<RemoteOrchestrator["rawChannelSignal"]>
  readonly onParticipants: (listener: () => void) => () => void
  readonly onEngineState: (listener: (taskId: string) => void) => () => void
  readonly dispatches: DispatchFeed
  readonly spaces: SpacePresence
  readonly spaceFeed: SpaceFeed
  readonly statePath: string
  readonly readState: () => Record<string, unknown>
}

async function connectStatusClient(daemonSocket: string, far: FarStatus) {
  const statusClient = new RoveDaemonClient(daemonSocket)
  const rowStatus = new RowStatusFeed(statusClient, far)
  const dispatches = new DispatchFeed(statusClient)
  const panels = new PanelFeed()
  statusClient.onChannel("panel.show", (panel) => panels.push(panel))
  const engineEvents = new EngineEventFeed()
  statusClient.onChannel("engine.event", (event) => engineEvents.push(event))
  const participantListeners = new Set<() => void>()
  const fireParticipants = () => {
    for (const listener of participantListeners) listener()
  }
  statusClient.onChannel("participants", fireParticipants)
  const onParticipants = (listener: () => void) => {
    participantListeners.add(listener)
    return () => participantListeners.delete(listener)
  }
  const engineStateListeners = new Set<(taskId: string) => void>()
  statusClient.onChannel("engine-state", (ev) => {
    for (const listener of engineStateListeners) listener(ev.taskId)
  })
  const onEngineState = (listener: (taskId: string) => void) => {
    engineStateListeners.add(listener)
    return () => engineStateListeners.delete(listener)
  }
  const { spaces, spaceFeed, resync: resyncSpaces } = wireSpaces(statusClient)
  let statusRetryMs = STATUS_RECONNECT_MS
  const syncStatus = async (): Promise<void> => {
    try {
      await statusClient.subscribe({
        channels: [
          "row.status",
          "dispatch.snapshot",
          "panel.show",
          "tabs.changed",
          "engine-state",
          "engine.lifecycle",
          "engine.event",
          "participants",
          ...SPACE_CHANNELS,
        ],
        role: "pane",
      })
      await Promise.all([rowStatus.resync(), dispatches.resync(), resyncSpaces()])
      fireParticipants()
      statusRetryMs = STATUS_RECONNECT_MS
    } catch {
      statusClient.forceDisconnect()
      setTimeout(() => void syncStatus(), statusRetryMs)
      statusRetryMs = Math.min(statusRetryMs * 2, STATUS_RECONNECT_MAX_MS)
    }
  }
  statusClient.onLifecycle("close", () => {
    setTimeout(() => void syncStatus(), STATUS_RECONNECT_MS)
  })
  await syncStatus()
  return { statusClient, rowStatus, dispatches, panels, engineEvents, onParticipants, onEngineState, spaces, spaceFeed }
}

function wireOrchestratorFeeds(
  orchestrator: RemoteOrchestrator,
  hub: MachineFeed,
  rowStatus: RowStatusFeed,
  ops: RoveOps,
  verbClient: RoveDaemonClient,
  bridgeDir: string,
  api: BridgeApi,
) {
  const { readTail, engineTabOf } = botTails(api, ops)
  const feed: TaskFeed = new TaskFeed(
    withBotSaid(
      withInboxBotRows(ops, verbClient, bridgeDir, () => feed.poke()),
      readTail,
      engineTabOf,
      () => feed.poke(),
      { store: fileLineStore(join(bridgeDir, "bot-lines.json")) },
    ),
  )
  for (const signal of [
    orchestrator.tasksSignal(),
    rowStatus,
    orchestrator.attentionInboxSignal(),
    orchestrator.worktreeChangesSignal(),
    orchestrator.rowTokensSignal(),
    orchestrator.gatesSignal(),
    hub.tasksSignal(),
    hub.liveSignal(),
  ]) {
    signal.subscribe(() => feed.poke())
  }
  const usage = orchestrator.usageSnapshotSignal()
  usageStore.set(usage())
  usage.subscribe(() => usageStore.set(usage()))
  const context = orchestrator.contextUsageSignal()
  usageStore.setContext(context())
  context.subscribe(() => usageStore.setContext(context()))
  setInterval(() => feed.poke(), TICK_MS)
  const notices = new NoticeFeed()
  const noticeStore = orchestrator.noticeStore()
  noticeStore.subscribe(() => notices.push(noticeStore.get()))
  const prompts = new PromptFeed()
  const promptStore = orchestrator.uiPromptStore()
  promptStore.subscribe(() => prompts.push(promptStore.get()))
  const modPanes = orchestrator.modPanesSignal()
  const mods: NonNullable<BridgeDeps["mods"]> = {
    current: () => modPanes.get(),
    subscribe: (listener) => modPanes.subscribe(() => listener(modPanes.get())),
  }
  return { feed, notices, prompts, mods }
}

export async function connectBridgeRuntime(bridgeDir: string): Promise<BridgeRuntime> {
  const [daemonSocket] = await Promise.all([ensureDaemonReachable(undefined, "autospawn"), ensurePtyHostReachable()])
  const orchestrator = new RemoteOrchestrator(new RoveDaemonClient(daemonSocket), {
    role: "gui",
    graphicsOut: () => {},
  })
  await orchestrator.init()
  const hub = new MachineFeed(orchestrator)
  const machines = hub.machinesSignal()
  machineStore.set(machines.get())
  machines.subscribe(() => machineStore.set(machines.get()))
  const verbClient = new RoveDaemonClient(daemonSocket)
  const machineOf = (taskId: string): string | undefined => {
    const task = hub
      .tasksSignal()
      .get()
      .find((row) => String(row.id) === taskId)
    const alias = task?.origin?.machineId
    return alias && alias !== "local" ? alias : undefined
  }
  const statePath = defaultUiPrefsStatePath()
  const readState = createStateReader(statePath)
  const {
    statusClient,
    rowStatus,
    dispatches,
    panels,
    engineEvents,
    onParticipants,
    onEngineState,
    spaces,
    spaceFeed,
  } = await connectStatusClient(daemonSocket, farStatus(hub, machineOf))
  const localTasks = () => orchestrator.serializedTasks()
  const api = createBridgeApi(verbClient, {
    machineOf,
    forward: (alias, verb, params, opts) => forwardVerb(requireMachine(alias), verb, params, undefined, opts),
    request: (alias, name, payload) => machineRequest(requireMachine(alias), name, payload),
    localTasks,
    anyMachine: () => machines.get().length > 0,
    unheard: () => {
      const heard = new Set<string | undefined>()
      for (const task of hub.tasksSignal().get()) heard.add(task.origin?.machineId)
      for (const { alias, state } of machines.get()) if (state === "online") heard.add(alias)
      return dedupeMachines(listMachines()).filter(({ alias }) => !heard.has(alias))
    },
    codeOf: (taskId) => codeHome(localTasks().find((task) => task.id === taskId)),
  })
  const transcripts = createBridgeTranscriptFeed({ api, machineOf })
  statusClient.onChannel("engine-state", (ev) => transcripts.poke(ev.taskId))
  statusClient.onChannel("engine.lifecycle", (ev) => transcripts.poke(ev.taskId))
  const ops = createRoveOps(
    verbClient,
    {
      changes: () => orchestrator.worktreeChangesSignal()(),
      tokens: () => orchestrator.rowTokensSignal()(),
      gates: () => orchestrator.gatesSignal()(),
      attention: () => orchestrator.attentionInboxSignal()(),
      remote: () =>
        hub
          .tasksSignal()
          .get()
          .filter((task) => task.origin && task.origin.machineId !== "local")
          .map((task) => ({ ...task, kind: task.kind ?? "task", pinned: task.pinned ?? false })),
      remoteLive: () => hub.liveSignal().get(),
      rowStatus: () => rowStatus.current(),
      local: localTasks,
      readState,
    },
    api,
  )
  const { feed, notices, prompts, mods } = wireOrchestratorFeeds(
    orchestrator,
    hub,
    rowStatus,
    ops,
    verbClient,
    bridgeDir,
    api,
  )
  const tabs = new TabFeed(readState)
  tabs.followRemote(hub.liveSignal())
  statusClient.onChannel("tabs.changed", (ev) => {
    transcripts.poke(ev.taskId)
    tabs.check()
    feed.poke()
  })
  startFileWatchTrigger({
    filePath: statePath,
    debounceMs: TABS_DEBOUNCE_MS,
    onTrigger: () => {
      tabs.check()
      feed.poke()
    },
    onError: () => {},
  })
  return {
    verbClient,
    api,
    ops,
    feed,
    notices,
    prompts,
    panels,
    engineEvents,
    mods,
    tabs,
    transcripts,
    rowStatus,
    connectorHealth: orchestrator.rawChannelSignal("connectors"),
    onParticipants,
    onEngineState,
    dispatches,
    spaces,
    spaceFeed,
    statePath,
    readState,
  }
}

export interface BuildBridgeDepsInput {
  readonly args: BridgeArgs
  readonly web?: WebRoot
  readonly modBinPath: string
  readonly bridgeDir: string
  readonly devicesPath: string
  readonly sharedToken: string
  readonly runtime: BridgeRuntime
  readonly relayRef: RelayRef
}

function createAuthAndProxy(input: BuildBridgeDepsInput, sockets: CredentialSockets) {
  const { args, web, bridgeDir, devicesPath, sharedToken, runtime, relayRef } = input
  const credentialValid = (credential: string) =>
    stillAdmitted(credential, {
      token: sharedToken,
      localOpen: signIn?.mode() === "open",
      devices: listDevices(devicesPath).map((d) => d.name),
    })
  const push = web
    ? new PushHub({
        path: join(bridgeDir, "push.json"),
        feed: runtime.feed,
        notices: runtime.notices,
        ...alertPrefs(runtime.readState),
        credentialValid,
        log: (line) => console.error(line),
      })
    : null
  watchThemePick(runtime.statePath, runtime.readState, () => sockets.broadcast(pushEvent("prefs", {})))
  const health = runtime.connectorHealth
  health.subscribe(() => health.get() && sockets.broadcast(pushEvent("connectors", {})))
  const signIn = web
    ? createSignIn({
        bridgeDir,
        configPath: join(bridgeDir, "config.json"),
        plain: plainLocalRun(args),
        leaveOpen: () => {
          localProxy.revokeCredential(LOCAL_CREDENTIAL)
          setTimeout(() => sockets.closeCredential(LOCAL_CREDENTIAL), 1000)
          return addDevice(devicesPath, loginDeviceName(devicesPath, new Date()))
        },
      })
    : null
  const localProxy = new LocalPortProxy({
    ...proxyFiles(bridgeDir, args, () => relayRef.current?.server),
    credentialValid,
    log: (line) => console.error(line),
  })
  return { push, signIn, localProxy }
}

function createPairPhoneHandler(
  input: BuildBridgeDepsInput,
  pairingGate: ReturnType<typeof createPairingGate>,
  getDeps: () => BridgeDeps,
) {
  let pairCode: PairCodeSession | null = null
  const { web, bridgeDir, devicesPath, relayRef, runtime } = input
  return () => {
    if (!web) throw new BridgeError("UNSUPPORTED", "phone pairing is for the browser client: run `rove --web`")
    if (!relayRef.current) {
      if (!claimRelay(bridgeDir)) throw relayHeld(bridgeDir)
      relayRef.current = startRelay(getDeps(), DEFAULT_RELAY_SERVER, bridgeDir, false)
      saveRelayServer(join(bridgeDir, "config.json"), DEFAULT_RELAY_SERVER)
      void runtime.spaces.tell().catch((err) => console.error(`[rove-bridge] spaces: ${errorMessage(err)}`))
    }
    const relay = relayRef.current
    const device = phoneDeviceName(devicesPath, new Date())
    const link = relayLink({
      server: relay.server,
      code: relay.code,
      token: addDevice(devicesPath, device, new Date(), PHONE_PAIR_WINDOW_MS),
    })
    pairCode?.stop()
    pairCode = openPairCode({
      gate: pairingGate,
      grant: { server: relay.server, code: relay.code, name: computerName() },
      windowMs: PHONE_PAIR_WINDOW_MS,
    })
    return { link, device, server: relay.server, code: pairCode.code, expiresAt: pairCode.expiresAt }
  }
}

function createBridgeLogin(
  input: BuildBridgeDepsInput,
  signIn: ReturnType<typeof createSignIn> | null,
  localProxy: LocalPortProxy,
  sockets: CredentialSockets,
) {
  const { args, bridgeDir, devicesPath } = input
  return createWebLogin({
    enabled: () => signIn?.mode() === "password",
    bridgeDir,
    devicesPath,
    publicHost: args.publicHost,
    trustForwardedIp: args.preset === "cf" || (args.preset === "none" && args.publicHost !== null),
    log: (line) => console.error(line),
    onRevoked: (device) => {
      localProxy.revokeCredential(device)
      const closed = sockets.closeCredential(device)
      if (closed > 0) console.error(`[rove-bridge] closed ${closed} socket(s) of signed-out device ${device}`)
    },
  })
}

export function buildBridgeDeps(input: BuildBridgeDepsInput) {
  const { args, web, bridgeDir, devicesPath, sharedToken, runtime, relayRef } = input
  const ptySocket = defaultPtyHostSocketPath()
  const sockets = new CredentialSockets()
  const { push, signIn, localProxy } = createAuthAndProxy(input, sockets)
  const pairingGate = createPairingGate({
    devicesPath,
    pairWithinMs: PHONE_PAIR_WINDOW_MS,
    newDeviceName: () => phoneDeviceName(devicesPath, new Date()),
    interactive: process.stdin.isTTY === true && process.stdout.isTTY === true,
    log: (line) => console.log(line),
    onChange: () => sockets.broadcast(pushEvent("pairing", {})),
  })
  const { participants } = participantDeps({
    web,
    api: runtime.api,
    transcripts: runtime.transcripts,
    relay: () => relayRef.current?.server,
  })
  if (participants) {
    void participants.sync()
    runtime.onParticipants(() => {
      void participants.sync()
      participants.notifyAll()
      sockets.broadcast(pushEvent("participants", {}))
    })
    runtime.onEngineState((taskId) => participants.notifyTask(taskId))
    runtime.rowStatus.subscribe(() => participants.notifyAll())
  }
  const deps: BridgeDeps = {
    token: sharedToken,
    sockets,
    localProxy,
    ops: runtime.ops,
    feed: runtime.feed,
    notices: runtime.notices,
    prompts: runtime.prompts,
    panels: runtime.panels,
    engineEvents: runtime.engineEvents,
    mods: runtime.mods,
    tabs: runtime.tabs,
    transcripts: runtime.transcripts,
    rowStatus: runtime.rowStatus,
    dispatches: runtime.dispatches,
    spaces: runtime.spaceFeed,
    deviceOf: (presented) => deviceOf(devicesPath, presented),
    pairingGate,
    relayPeer: async () => (relayRef.current ? whereIs(relayRef.current) : {}),
    ...(web ? { relayOrigin: () => relayRef.current?.server ?? DEFAULT_RELAY_SERVER } : {}),
    relayHolder: relayHolder(bridgeDir, sharedToken, () => !web || relayRef.current !== null),
    pairPhone: createPairPhoneHandler(input, pairingGate, () => deps),
    phones: pairedPhones(devicesPath, sockets, (device) => localProxy.revokeCredential(device)),
    openPty: () => new RoveDaemonClient(ptySocket),
    openMachinePty: async (alias) => {
      const entry = requireMachine(alias)
      if (!(await machineDaemonSocket(entry))) {
        throw new BridgeError("MACHINE_UNREACHABLE", `machine "${alias}" did not answer`, { machine: alias })
      }
      return new RoveDaemonClient(localPtySocketPath(alias, undefined, requireMachine(alias)))
    },
    roveVersion: CURRENT_VERSION,
    api: runtime.api,
    invoke: (verb, params, machine) =>
      invokeRouted({
        verb,
        params,
        machine,
        isLocalTask: (id) =>
          runtime.api.localTask?.(id) !== undefined ? Promise.resolve(true) : holdsTask(runtime.verbClient)(id),
        runHere: (p) => executeVerb(verb, { params: p }, { client: runtime.verbClient, caller: REMOTE_CALLER }),
      }),
    ...(args.cloudflare ? { access: createAccessVerifier(args.cloudflare) } : {}),
    ...(web ? { web } : {}),
    frameAncestors: args.frameAncestors,
    ...guestDeps({
      dir: bridgeDir,
      web,
      api: runtime.api,
      transcripts: runtime.transcripts,
      relay: () => relayRef.current?.server,
    }),
    ...(participants ? { participants } : {}),
    ...(signIn ? { signIn } : {}),
    ...(web ? { login: createBridgeLogin(input, signIn, localProxy, sockets) } : {}),
    publicHost: args.publicHost,
    ...(push ? { push } : {}),
    widgets: new WidgetHub(new WidgetGrants(join(bridgeDir, "widgets.json"), () => listDevices(devicesPath)), {
      socketPath: defaultDaemonSocketPath(),
      binPath: input.modBinPath,
    }),
  }
  if (web && claimRelay(bridgeDir))
    runtime.spaces.serve(
      new SpaceLinks({
        path: join(bridgeDir, "space-links.json"),
        server: () => relayRef.current?.server ?? DEFAULT_RELAY_SERVER,
        web,
        roveVersion: CURRENT_VERSION,
        daemon: runtime.spaces.client,
        tell: () => runtime.spaces.tell(),
      }),
    )
  return { deps, signIn }
}

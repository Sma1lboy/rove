import { spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { executeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { REMOTE_CALLER } from "@sma1lboy/rove-api/cli/api/types.ts"
import { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { MachineFeed } from "@sma1lboy/rove-client/machines/feed.ts"
import { ensurePluginEnginesLoaded } from "@sma1lboy/rove-core/engine/plugin-engines.ts"
import { forwardVerb, invokeRouted, machineDaemonSocket, requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import { localPtySocketPath } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client"
import { ensureDaemonReachable } from "@sma1lboy/rove-daemon/client/daemon-process"
import { ensurePtyHostReachable } from "@sma1lboy/rove-daemon/client/pty-process"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/file-watch-trigger"
import { defaultPtyHostSocketPath } from "@sma1lboy/rove-daemon/daemon/paths"
import { defaultUiPrefsStatePath, resolveProductHomeDir } from "@sma1lboy/rove-daemon/daemon/product-paths"
import { addDevice, deviceOf, listDevices, relayLink, revokeDevice, startupCredentials } from "./auth.ts"
import { printBanner } from "./banner.ts"
import { createAccessVerifier } from "./cf-access.ts"
import {
  type BridgeArgs,
  type BridgeConfig,
  DEFAULT_RELAY_SERVER,
  type TailscaleInfo,
  parseBridgeArgs,
  relayOriginOf,
} from "./cli-args.ts"
import { computerName, warmComputerName } from "./computer-name.ts"
import { CredentialSockets } from "./credential-sockets.ts"
import { DispatchFeed } from "./dispatch-feed.ts"
import { EngineEventFeed } from "./engine-events.ts"
import { TaskFeed } from "./feed.ts"
import { startInboxAgent } from "./inbox-agent.ts"
import { LOCAL_CREDENTIAL, plainLocalRun } from "./local-access.ts"
import { LocalPortProxy } from "./local-proxy.ts"
import { NoticeFeed } from "./notices.ts"
import { createBridgeApi } from "./ops/api.ts"
import { machineStore } from "./ops/machines.ts"
import { PREF_DEFS } from "./ops/prefs-defs.ts"
import { type PairCodeSession, openPairCode, whereIs } from "./pair-code.ts"
import { createPairingGate } from "./pairing-gate.ts"
import { PanelFeed } from "./panels.ts"
import { runPasswordAction } from "./password-cmd.ts"
import { PromptFeed } from "./prompts.ts"
import { BridgeError, pushEvent } from "./protocol.ts"
import { PushHub, sharedCredential } from "./push.ts"
import {
  PHONE_PAIR_WINDOW_MS,
  claimRelay,
  pairedPhones,
  phoneDeviceName,
  saveRelayServer,
  startRelay,
} from "./relay.ts"
import { createRoveOps } from "./rove-ops.ts"
import { RowStatusFeed } from "./row-status.ts"
import { type BridgeDeps, startBridgeServer } from "./server.ts"
import { printSetup } from "./setup.ts"
import { createSignIn } from "./sign-in.ts"
import { TabFeed } from "./tab-feed.ts"
import { watchThemePick } from "./theme-watch.ts"
import { createBridgeTranscriptFeed } from "./transcript-feed.ts"
import { usageStore } from "./usage-store.ts"
import { createWebLogin, loginDeviceName } from "./web-login.ts"
import { type WebRoot, prewarmWebFiles } from "./web-static.ts"

const TICK_MS = 15_000
const TABS_DEBOUNCE_MS = 200

const STATUS_RECONNECT_MS = 1_000
const STATUS_RECONNECT_MAX_MS = 30_000

const TAILSCALE_BINARIES = ["tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"]

function tailscaleInfo(): TailscaleInfo {
  for (const bin of TAILSCALE_BINARIES) {
    const ip = spawnSync(bin, ["ip", "-4"], { encoding: "utf8", timeout: 5000 })
    const ipv4 = ip.status === 0 ? (ip.stdout.split("\n")[0]?.trim() ?? "") : ""
    if (!ipv4) continue
    const status = spawnSync(bin, ["status", "--json"], { encoding: "utf8", timeout: 5000 })
    let dnsName: string | null = null
    try {
      const self: unknown = JSON.parse(status.stdout).Self
      if (self && typeof self === "object" && "DNSName" in self && typeof self.DNSName === "string") {
        dnsName = self.DNSName.replace(/\.$/, "") || null
      }
    } catch {}
    return { ipv4, dnsName }
  }
  return { ipv4: null, dnsName: null }
}

function readConfig(path: string): BridgeConfig {
  if (!existsSync(path)) return {}
  const raw: unknown = JSON.parse(readFileSync(path, "utf8"))
  if (!raw || typeof raw !== "object") throw new Error(`${path} must hold a JSON object`)
  const fields = new Map<string, unknown>(Object.entries(raw))
  const pick = (k: string): string | undefined => {
    const v = fields.get(k)
    return typeof v === "string" && v.trim() ? v.trim() : undefined
  }
  return {
    cfTeam: pick("cfTeam"),
    cfAud: pick("cfAud"),
    publicHost: pick("publicHost"),
    relayServer: pick("relayServer"),
  }
}

export interface RunBridgeOptions {
  readonly name: string
  readonly web?: WebRoot
}

export async function runBridge(argv: readonly string[], opts: RunBridgeOptions): Promise<void> {
  const home = resolveProductHomeDir()
  const bridgeDir = join(home, ".rove", "bridge")
  let args: BridgeArgs
  let config: BridgeConfig = {}
  try {
    config = readConfig(join(bridgeDir, "config.json"))
    args = parseBridgeArgs(argv, {
      config,
      tailscale: tailscaleInfo,
    })
  } catch (err) {
    console.error(`${opts.name}: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(2)
  }

  Reflect.deleteProperty(process.env, "ROVE_TASK_ID")
  Reflect.deleteProperty(process.env, "ROVE_TAB_ID")
  ensurePluginEnginesLoaded()

  const devicesPath = join(bridgeDir, "devices.json")
  if (args.action === "list-devices") {
    const devices = listDevices(devicesPath)
    console.log(devices.length ? devices.map((d) => `${d.name}  since ${d.createdAt}`).join("\n") : "no device tokens")
    return
  }
  if (args.action === "revoke-device") {
    const name = args.device ?? ""
    console.log(revokeDevice(devicesPath, name) ? `revoked ${name}` : `no device named ${name}`)
    return
  }
  if (args.action === "setup") {
    printSetup(args.port)
    return
  }
  if ((args.action === "relay-shell" || args.preset === "relay") && !opts.web) {
    console.error(`${opts.name}: the relay is for the browser client; run it as \`rove --web\``)
    process.exit(2)
  }
  if (args.action === "relay-shell" && opts.web) {
    const shell = join(opts.web.root, "relay", "index.html")
    if (!existsSync(shell)) {
      console.error(`${opts.name}: ${shell} is missing; build the web client first`)
      process.exit(1)
    }
    const dir = args.relayShellDir ?? "."
    mkdirSync(dir, { recursive: true })
    copyFileSync(shell, join(dir, "index.html"))
    console.log(`wrote ${join(dir, "index.html")}`)
    const sw = join(opts.web.root, "relay", "sw.js")
    if (existsSync(sw)) {
      copyFileSync(sw, join(dir, "sw.js"))
      console.log(`wrote ${join(dir, "sw.js")}`)
    }
    return
  }
  if (args.action === "set-password" || args.action === "clear-password" || args.action === "unlock") {
    try {
      process.exitCode = await runPasswordAction(args.action, bridgeDir)
    } catch (err) {
      console.error(`${opts.name}: ${err instanceof Error ? err.message : String(err)}`)
      process.exitCode = 1
    }
    return
  }
  const { sharedToken, token, revoked } = startupCredentials({
    tokenPath: join(bridgeDir, "token"),
    devicesPath,
    rotate: args.rotateToken,
    device: args.device,
  })
  if (revoked > 0) console.log(`${opts.name}: --rotate-token signed out ${revoked} device token(s)`)

  void warmComputerName()
  const daemonSocket = await ensureDaemonReachable(undefined, "autospawn")
  await ensurePtyHostReachable()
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
  const statusClient = new RoveDaemonClient(daemonSocket)
  const rowStatus = new RowStatusFeed(statusClient)
  const dispatches = new DispatchFeed(statusClient)
  const panels = new PanelFeed()
  statusClient.onChannel("panel.show", (panel) => panels.push(panel))
  const engineEvents = new EngineEventFeed()
  statusClient.onChannel("engine.event", (event) => engineEvents.push(event))
  const activeTaskListeners = new Set<(event: { taskId: string | null }) => void>()
  statusClient.onChannel("active-task", (event) => {
    for (const listener of activeTaskListeners) listener({ taskId: event?.taskId ?? null })
  })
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
          "active-task",
        ],
        role: "pane",
      })
      await rowStatus.resync()
      await dispatches.resync()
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
  const api = createBridgeApi(verbClient, {
    machineOf,
    forward: (alias, verb, params) => forwardVerb(requireMachine(alias), verb, params),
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
      remote: () =>
        hub
          .tasksSignal()
          .get()
          .filter((task) => task.origin && task.origin.machineId !== "local")
          .map((task) => ({ ...task, kind: task.kind ?? "task", pinned: task.pinned ?? false })),
      remoteLive: () => hub.liveSignal().get(),
      rowStatus: () => rowStatus.current(),
      local: () => orchestrator.serializedTasks(),
    },
    api,
  )
  const feed = new TaskFeed(() => ops.tasks())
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
  const mods: BridgeDeps["mods"] = {
    current: () => modPanes.get(),
    subscribe: (listener) => modPanes.subscribe(() => listener(modPanes.get())),
  }
  const statePath = defaultUiPrefsStatePath()
  let stateCache: { mtimeMs: number; size: number; ctimeMs: number; value: Record<string, unknown> } | null = null
  const readState = (): Record<string, unknown> => {
    try {
      const info = statSync(statePath, { throwIfNoEntry: false })
      if (!info) return {}
      if (
        stateCache &&
        stateCache.mtimeMs === info.mtimeMs &&
        stateCache.size === info.size &&
        stateCache.ctimeMs === info.ctimeMs
      ) {
        return stateCache.value
      }
      const raw: unknown = JSON.parse(readFileSync(statePath, "utf8"))
      const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
      stateCache = { mtimeMs: info.mtimeMs, size: info.size, ctimeMs: info.ctimeMs, value }
      return value
    } catch {
      return {}
    }
  }
  const tabs = new TabFeed(readState)
  statusClient.onChannel("tabs.changed", () => {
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

  const ptySocket = defaultPtyHostSocketPath()
  const push = opts.web
    ? new PushHub({
        path: join(bridgeDir, "push.json"),
        feed,
        crossTask: () => PREF_DEFS.crossTask.read(readState()) === true,
        credentialValid: (credential) =>
          credential === sharedCredential(token) || listDevices(devicesPath).some((d) => d.name === credential),
        log: (line) => console.error(line),
      })
    : null
  const sockets = new CredentialSockets()
  watchThemePick(statePath, readState, () => sockets.broadcast(pushEvent("prefs", {})))
  const signIn = opts.web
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
    cookieJarPath: join(bridgeDir, "local-proxy-cookies.json"),
    credentialValid: (credential) =>
      credential === sharedCredential(sharedToken) ||
      (credential === LOCAL_CREDENTIAL && signIn?.mode() === "open") ||
      listDevices(devicesPath).some((d) => d.name === credential),
    log: (line) => console.error(line),
  })
  let relay: { code: string; server: string } | null = null
  let pairCode: PairCodeSession | null = null
  const pairingGate = createPairingGate({
    devicesPath,
    pairWithinMs: PHONE_PAIR_WINDOW_MS,
    newDeviceName: () => phoneDeviceName(devicesPath, new Date()),
    interactive: process.stdin.isTTY === true && process.stdout.isTTY === true,
    log: (line) => console.log(line),
  })
  const deps: BridgeDeps = {
    token: sharedToken,
    sockets,
    localProxy,
    ops,
    feed,
    notices,
    prompts,
    panels,
    engineEvents,
    activeTask: {
      subscribe(listener: (event: { taskId: string | null }) => void) {
        activeTaskListeners.add(listener)
        return () => activeTaskListeners.delete(listener)
      },
    },
    mods,
    tabs,
    transcripts,
    rowStatus,
    dispatches,
    deviceOf: (presented) => deviceOf(devicesPath, presented),
    pairingGate,
    relayPeer: async () => (relay ? whereIs(relay) : {}),
    ...(opts.web ? { relayOrigin: () => relay?.server ?? DEFAULT_RELAY_SERVER } : {}),
    pairPhone: () => {
      if (!opts.web) throw new BridgeError("UNSUPPORTED", "phone pairing is for the browser client: run `rove --web`")
      if (!relay) {
        if (!claimRelay(bridgeDir))
          throw new BridgeError("RELAY_HELD", "another rove --web on this computer holds the relay: pair from that one")
        relay = startRelay(deps, DEFAULT_RELAY_SERVER, bridgeDir, false)
        saveRelayServer(join(bridgeDir, "config.json"), DEFAULT_RELAY_SERVER)
      }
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
    },
    phones: pairedPhones(devicesPath, sockets, (device) => localProxy.revokeCredential(device)),
    openPty: () => new RoveDaemonClient(ptySocket),
    openMachinePty: async (alias) => {
      const entry = requireMachine(alias)
      if (!(await machineDaemonSocket(entry))) {
        throw new BridgeError("MACHINE_UNREACHABLE", `machine "${alias}" did not answer`)
      }
      return new RoveDaemonClient(localPtySocketPath(alias))
    },
    roveVersion: CURRENT_VERSION,
    api,
    invoke: (verb, params, machine) =>
      invokeRouted({
        verb,
        params,
        machine,
        isLocalTask: (id) =>
          verbClient.request("task.get", { taskId: id }).then(
            () => true,
            () => false,
          ),
        runHere: (p) => executeVerb(verb, { params: p }, { client: verbClient, caller: REMOTE_CALLER }),
      }),
    ...(args.cloudflare ? { access: createAccessVerifier(args.cloudflare) } : {}),
    ...(opts.web ? { web: opts.web } : {}),
    ...(signIn ? { signIn } : {}),
    ...(opts.web
      ? {
          login: createWebLogin({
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
          }),
        }
      : {}),
    publicHost: args.publicHost,
    ...(push ? { push } : {}),
  }
  const servers = args.hosts.map((hostname) => {
    try {
      return startBridgeServer(deps, { hostname, port: args.port })
    } catch (err) {
      if (!(err && typeof err === "object" && "code" in err && err.code === "EADDRINUSE")) throw err
      console.error(
        `${opts.name}: ${hostname}:${args.port} is already in use (another rove-bridge?). Stop it or pass --port <n>.`,
      )
      process.exit(2)
    }
  })
  void feed.refresh().catch(() => {})
  if (opts.web) void prewarmWebFiles(opts.web).catch(() => {})
  const relayServer = args.relayServer ?? (opts.web && config.relayServer ? relayOriginOf(config.relayServer) : null)
  if (relayServer && !claimRelay(bridgeDir))
    console.error(`${opts.name}: another bridge in ${home} holds the relay; this one is not the relay agent`)
  else if (relayServer) relay = startRelay(deps, relayServer, bridgeDir, args.rotateRelay)
  if (claimRelay(bridgeDir)) startInboxAgent(api, (line) => console.error(line))

  printBanner({
    name: opts.name,
    web: opts.web !== undefined,
    home,
    bridgeDir,
    args,
    token,
    servers,
    signIn: signIn?.mode() ?? null,
    relay,
  })
}

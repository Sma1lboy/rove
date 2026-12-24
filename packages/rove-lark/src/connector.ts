import { type ChildProcess, spawn } from "node:child_process"
import { type FSWatcher, existsSync, mkdirSync, watch } from "node:fs"
import { dirname } from "node:path"
import { createInterface } from "node:readline"
import { setTimeout as delay } from "node:timers/promises"
import { adoptLegacyConnector } from "@sma1lboy/rove-core/connectors/bot-entry.ts"
import type { ChatConnector, ChatConnectorContext } from "@sma1lboy/rove-core/connectors/chat-connector.ts"
import {
  type ConnectorFault,
  type ConnectorHealthTracker,
  NO_HEALTH_TRACKER,
  trackConnectorHealth,
} from "@sma1lboy/rove-core/connectors/health.ts"
import { recordInbound } from "@sma1lboy/rove-core/connectors/inbound-log.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { WATCH_SETTLE_MS } from "@sma1lboy/rove-daemon/daemon/automations/watch-target.ts"
import { exponentialBackoff } from "@sma1lboy/rove-daemon/daemon/runtime/poll-scheduling.ts"
import { exitFault, linkState } from "./fault.ts"
import { LarkStore } from "./store.ts"

const RECHECK_MS = 5_000
const RESTART_MAX_MS = 5 * 60_000
const HEALTHY_RUN_MS = 60_000
const FAULT_GRACE_MS = 15_000
const SAID_CAP = 4_000

interface ActiveBridge {
  onLine(line: string): Promise<void>
}

export interface LarkConnectorDeps {
  readonly store?: LarkStore
  readonly connectClient?: (socketPath: string) => Promise<RoveDaemonClient>
  readonly spawnConsumer?: () => ChildProcess
  readonly watchDir?: typeof watch
  readonly faultGraceMs?: number
}

interface ConnectorState {
  readonly store: LarkStore
  readonly connectClient: (socketPath: string) => Promise<RoveDaemonClient>
  readonly spawnConsumer: () => Promise<ChildProcess>
  readonly watchDir: typeof watch
  ctxRef: ChatConnectorContext | null
  health: ConnectorHealthTracker
  client: RoveDaemonClient | null
  bridge: ActiveBridge | null
  child: ChildProcess | null
  timer: ReturnType<typeof setInterval> | null
  parentWatcher: FSWatcher | null
  dirWatcher: FSWatcher | null
  bound: boolean
  restartAt: number
  quickExits: number
  activating: Promise<void> | null
  stopped: boolean
}

async function defaultConnectClient(socketPath: string): Promise<RoveDaemonClient> {
  const { RoveDaemonClient } = await import("@sma1lboy/rove-daemon/client/index.ts")
  const client = new RoveDaemonClient(socketPath)
  await client.connect()
  return client
}

async function defaultSpawnConsumer(): Promise<ChildProcess> {
  const { LARK_CLI } = await import("./lark-cli.ts")
  return spawn(LARK_CLI, ["event", "consume", "im.message.receive_v1", "--as", "bot"], {
    stdio: ["pipe", "pipe", "pipe"],
  })
}

function closeWatcher(watcher: FSWatcher | null): null {
  if (watcher) {
    try {
      watcher.close()
    } catch {}
  }
  return null
}

function stopTimer(s: ConnectorState): void {
  if (s.timer) {
    clearInterval(s.timer)
    s.timer = null
  }
}

function deactivate(s: ConnectorState): void {
  stopTimer(s)
  s.health.clear()
  if (s.child) {
    s.child.kill("SIGTERM")
    s.child = null
  }
  if (s.client) {
    s.client.close()
    s.client = null
  }
  s.bridge = null
}

function setBound(s: ConnectorState, next: boolean): void {
  if (next === s.bound) return
  s.bound = next
  s.ctxRef?.keepAliveChanged()
}

async function consumeEvents(s: ConnectorState, ctx: ChatConnectorContext, activeBridge: ActiveBridge): Promise<void> {
  const log = (message: string) => ctx.log("lark", message)
  mkdirSync(s.store.dir, { recursive: true, mode: 0o700 })
  const p = await s.spawnConsumer()
  if (s.stopped || !s.bound) {
    p.kill("SIGTERM")
    return
  }
  s.child = p
  s.health.starting()
  const startedAt = Date.now()
  let said = ""
  let spawnFault: ConnectorFault | null = null
  let ended = false
  if (p.stdout) {
    createInterface({ input: p.stdout }).on("line", (line) => {
      if (s.child === p) s.health.receiving()
      void activeBridge.onLine(line)
    })
  }
  if (p.stderr) {
    createInterface({ input: p.stderr }).on("line", (line) => {
      if (!line.trim()) return
      log(line.slice(0, 300))
      said = `${said}${line}\n`.slice(-SAID_CAP)
      if (s.child !== p) return
      const link = linkState(line)
      if (link === "up") s.health.receiving()
      else if (link === "lost") s.health.failed("network")
    })
  }
  const end = (code: number | null): void => {
    if (s.child === p) {
      s.child = null
      ended = true
      retryLater(code)
    }
    if (ended && !s.child && s.bound) s.health.failed(spawnFault ?? exitFault(said, code))
  }
  const retryLater = (code: number | null): void => {
    const now = Date.now()
    if (now - startedAt >= HEALTHY_RUN_MS) s.quickExits = 0
    const waitMs = exponentialBackoff(RECHECK_MS, s.quickExits++, RESTART_MAX_MS)
    s.restartAt = now + waitMs
    log(`consume exited (${code}), next try in ${waitMs / 1000}s`)
  }
  p.on("error", (err: NodeJS.ErrnoException) => {
    log(`lark-cli did not start: ${err.message}`)
    spawnFault = err.code === "ENOENT" ? "missing" : "stopping"
  })
  p.on("exit", end)
  p.on("close", end)
  log("listening")
}

async function ensureActive(s: ConnectorState): Promise<void> {
  if (s.stopped || !s.ctxRef || s.bridge) return
  if (s.activating) return s.activating
  const ctx = s.ctxRef
  s.activating = (async () => {
    let connected: RoveDaemonClient
    try {
      connected = await s.connectClient(ctx.socketPath)
    } catch (err) {
      ctx.log("lark", `could not reach the daemon socket: ${err instanceof Error ? err.message : String(err)}`)
      return
    }
    if (s.stopped || s.store.readConfig() === null) {
      connected.close()
      return
    }
    const config = s.store.readConfig()
    if (config && config.bot === undefined) {
      const bot = await adoptLegacyConnector(connected, "lark")
      s.store.writeConfig({ ...config, bot })
      ctx.log("lark", bot ? `messages now go to the bot "${bot}"` : "no bot to hand messages to")
    }
    const [{ createLarkBridge }, { createLarkOps }, { react, reply }] = await Promise.all([
      import("./bridge.ts"),
      import("./ops.ts"),
      import("./lark-cli.ts"),
    ])
    if (s.stopped || s.store.readConfig() === null) {
      connected.close()
      return
    }
    s.client = connected
    const log = (message: string) => ctx.log("lark", message)
    s.bridge = createLarkBridge({
      ops: createLarkOps(connected),
      store: s.store,
      react: (id, emoji) =>
        react(id, emoji).then((res) => !res.ok && log(`${emoji} reaction failed: ${res.stderr.split("\n")[0]}`)),
      reply: (id, text) => reply(id, text).then((res) => !res.ok && log(`reply failed: ${res.stderr.split("\n")[0]}`)),
      log,
      sleep: (ms) => delay(ms, undefined, { ref: false }),
      now: Date.now,
      record: recordInbound,
    })
    if (!s.child && Date.now() >= s.restartAt) await consumeEvents(s, ctx, s.bridge)
    if (!s.timer && !s.stopped && s.bound) {
      s.timer = setInterval(() => tick(s), RECHECK_MS)
      s.timer.unref()
    }
  })().finally(() => {
    s.activating = null
  })
  return s.activating
}

function tick(s: ConnectorState): void {
  if (s.stopped) return
  const now = s.store.readConfig() !== null
  setBound(s, now)
  if (!now) {
    deactivate(s)
    return
  }
  if (!s.bridge) {
    void ensureActive(s)
    return
  }
  if (s.ctxRef && !s.child && Date.now() >= s.restartAt) void consumeEvents(s, s.ctxRef, s.bridge)
}

function syncWatchers(s: ConnectorState): boolean {
  if (s.stopped) return false
  const parent = dirname(s.store.dir)
  if (!s.parentWatcher && existsSync(parent)) {
    try {
      s.parentWatcher = s.watchDir(parent, { persistent: false }, (_event, filename) => {
        const name = filename ? String(filename) : ""
        if (name && name !== "lark" && !name.startsWith("lark/") && !name.startsWith("lark\\")) return
        syncWatchers(s)
        if (s.bound || existsSync(s.store.dir)) tick(s)
      })
      s.parentWatcher.on("error", () => {
        s.parentWatcher = closeWatcher(s.parentWatcher)
      })
    } catch {
      s.parentWatcher = null
    }
  }
  if (existsSync(s.store.dir)) {
    if (!s.dirWatcher) {
      try {
        s.dirWatcher = s.watchDir(s.store.dir, { persistent: false }, (_event, filename) => {
          if (!filename || String(filename).startsWith("config.json")) {
            s.quickExits = 0
            s.restartAt = 0
            setTimeout(() => tick(s), WATCH_SETTLE_MS)
          }
          tick(s)
        })
        s.dirWatcher.on("error", () => {
          s.dirWatcher = closeWatcher(s.dirWatcher)
        })
      } catch {
        s.dirWatcher = null
      }
    }
  } else if (s.dirWatcher) {
    s.dirWatcher = closeWatcher(s.dirWatcher)
  }
  return s.parentWatcher !== null || s.dirWatcher !== null
}

export function createLarkConnector(deps: LarkConnectorDeps = {}): ChatConnector {
  const store = deps.store ?? new LarkStore()
  const s: ConnectorState = {
    store,
    connectClient: deps.connectClient ?? defaultConnectClient,
    spawnConsumer: deps.spawnConsumer ? async () => deps.spawnConsumer!() : defaultSpawnConsumer,
    watchDir: deps.watchDir ?? watch,
    ctxRef: null,
    health: NO_HEALTH_TRACKER,
    client: null,
    bridge: null,
    child: null,
    timer: null,
    parentWatcher: null,
    dirWatcher: null,
    bound: store.readConfig() !== null,
    restartAt: 0,
    quickExits: 0,
    activating: null,
    stopped: false,
  }

  return {
    async start(ctx: ChatConnectorContext) {
      s.ctxRef = ctx
      s.health = trackConnectorHealth((health) => ctx.health?.(health), deps.faultGraceMs ?? FAULT_GRACE_MS)
      s.stopped = false
      const watching = syncWatchers(s)
      const now = store.readConfig() !== null
      setBound(s, now)
      if (now) {
        await ensureActive(s)
      } else if (!watching && !s.timer) {
        s.timer = setInterval(() => tick(s), RECHECK_MS)
        s.timer.unref()
      }
    },
    stop() {
      s.stopped = true
      s.parentWatcher = closeWatcher(s.parentWatcher)
      s.dirWatcher = closeWatcher(s.dirWatcher)
      deactivate(s)
    },
    keepAlive: () => s.bound,
  }
}

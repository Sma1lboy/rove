import { type ChildProcess, spawn } from "node:child_process"
import { type FSWatcher, existsSync, mkdirSync, watch } from "node:fs"
import { dirname } from "node:path"
import { createInterface } from "node:readline"
import { setTimeout as delay } from "node:timers/promises"
import { adoptLegacyConnector } from "@sma1lboy/rove-core/connectors/bot-entry.ts"
import type { ChatConnector, ChatConnectorContext } from "@sma1lboy/rove-core/connectors/chat-connector.ts"
import { recordInbound } from "@sma1lboy/rove-core/connectors/inbound-log.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client"
import { LarkStore } from "./store.ts"

const RECHECK_MS = 5_000

interface ActiveBridge {
  onLine(line: string): Promise<void>
}

export interface LarkConnectorDeps {
  readonly store?: LarkStore
  readonly connectClient?: (socketPath: string) => Promise<RoveDaemonClient>
  readonly spawnConsumer?: () => ChildProcess
  readonly watchDir?: typeof watch
}

async function defaultConnectClient(socketPath: string): Promise<RoveDaemonClient> {
  const { RoveDaemonClient } = await import("@sma1lboy/rove-daemon/client")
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

export function createLarkConnector(deps: LarkConnectorDeps = {}): ChatConnector {
  const store = deps.store ?? new LarkStore()
  const connectClient = deps.connectClient ?? defaultConnectClient
  const spawnConsumer = deps.spawnConsumer ? async () => deps.spawnConsumer!() : defaultSpawnConsumer
  const watchDir = deps.watchDir ?? watch

  let ctxRef: ChatConnectorContext | null = null
  let client: RoveDaemonClient | null = null
  let bridge: ActiveBridge | null = null
  let child: ChildProcess | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let parentWatcher: FSWatcher | null = null
  let dirWatcher: FSWatcher | null = null
  let bound = store.readConfig() !== null
  let restartAt = 0
  let activating: Promise<void> | null = null
  let stopped = false

  const closeWatcher = (watcher: FSWatcher | null): null => {
    if (watcher) {
      try {
        watcher.close()
      } catch {}
    }
    return null
  }

  const stopTimer = (): void => {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }

  const deactivate = (): void => {
    stopTimer()
    if (child) {
      child.kill("SIGTERM")
      child = null
    }
    if (client) {
      client.close()
      client = null
    }
    bridge = null
  }

  const setBound = (next: boolean): void => {
    if (next === bound) return
    bound = next
    ctxRef?.keepAliveChanged()
  }

  const consume = async (ctx: ChatConnectorContext, activeBridge: ActiveBridge): Promise<void> => {
    const log = (message: string) => ctx.log("lark", message)
    mkdirSync(store.dir, { recursive: true, mode: 0o700 })
    const p = await spawnConsumer()
    if (stopped || !bound) {
      p.kill("SIGTERM")
      return
    }
    child = p
    if (p.stdout) createInterface({ input: p.stdout }).on("line", (line) => void activeBridge.onLine(line))
    if (p.stderr) createInterface({ input: p.stderr }).on("line", (line) => line.trim() && log(line.slice(0, 300)))
    p.on("error", (err) => log(`lark-cli did not start: ${err.message}`))
    p.on("exit", (code) => {
      if (child === p) child = null
      restartAt = Date.now() + RECHECK_MS
      log(`consume exited (${code})`)
    })
    log("listening")
  }

  const ensureActive = async (): Promise<void> => {
    if (stopped || !ctxRef || bridge) return
    if (activating) return activating
    const ctx = ctxRef
    activating = (async () => {
      let connected: RoveDaemonClient
      try {
        connected = await connectClient(ctx.socketPath)
      } catch (err) {
        ctx.log("lark", `could not reach the daemon socket: ${err instanceof Error ? err.message : String(err)}`)
        return
      }
      if (stopped || store.readConfig() === null) {
        connected.close()
        return
      }
      const config = store.readConfig()
      if (config && config.bot === undefined) {
        const bot = await adoptLegacyConnector(connected, "lark")
        store.writeConfig({ ...config, bot })
        ctx.log("lark", bot ? `messages now go to the bot "${bot}"` : "no bot to hand messages to")
      }
      const [{ createLarkBridge }, { createLarkOps }, { react, reply }] = await Promise.all([
        import("./bridge.ts"),
        import("./ops.ts"),
        import("./lark-cli.ts"),
      ])
      if (stopped || store.readConfig() === null) {
        connected.close()
        return
      }
      client = connected
      const log = (message: string) => ctx.log("lark", message)
      bridge = createLarkBridge({
        ops: createLarkOps(connected),
        store,
        react: (id, emoji) =>
          react(id, emoji).then((res) => !res.ok && log(`${emoji} reaction failed: ${res.stderr.split("\n")[0]}`)),
        reply: (id, text) =>
          reply(id, text).then((res) => !res.ok && log(`reply failed: ${res.stderr.split("\n")[0]}`)),
        log,
        sleep: (ms) => delay(ms, undefined, { ref: false }),
        now: Date.now,
        record: recordInbound,
      })
      if (!child && Date.now() >= restartAt) await consume(ctx, bridge)
      if (!timer && !stopped && bound) {
        timer = setInterval(tick, RECHECK_MS)
        timer.unref()
      }
    })().finally(() => {
      activating = null
    })
    return activating
  }

  const tick = (): void => {
    if (stopped) return
    const now = store.readConfig() !== null
    setBound(now)
    if (!now) {
      deactivate()
      return
    }
    if (!bridge) {
      void ensureActive()
      return
    }
    if (ctxRef && !child && Date.now() >= restartAt) void consume(ctxRef, bridge)
  }

  const syncWatchers = (): boolean => {
    if (stopped) return false
    const parent = dirname(store.dir)
    if (!parentWatcher && existsSync(parent)) {
      try {
        parentWatcher = watchDir(parent, { persistent: false }, (_event, filename) => {
          const name = filename ? String(filename) : ""
          if (name && name !== "lark" && !name.startsWith("lark/") && !name.startsWith("lark\\")) return
          syncWatchers()
          if (bound || existsSync(store.dir)) tick()
        })
        parentWatcher.on("error", () => {
          parentWatcher = closeWatcher(parentWatcher)
        })
      } catch {
        parentWatcher = null
      }
    }
    if (existsSync(store.dir)) {
      if (!dirWatcher) {
        try {
          dirWatcher = watchDir(store.dir, { persistent: false }, () => tick())
          dirWatcher.on("error", () => {
            dirWatcher = closeWatcher(dirWatcher)
          })
        } catch {
          dirWatcher = null
        }
      }
    } else if (dirWatcher) {
      dirWatcher = closeWatcher(dirWatcher)
    }
    return parentWatcher !== null || dirWatcher !== null
  }

  return {
    async start(ctx: ChatConnectorContext) {
      ctxRef = ctx
      stopped = false
      const watching = syncWatchers()
      const now = store.readConfig() !== null
      setBound(now)
      if (now) {
        await ensureActive()
      } else if (!watching && !timer) {
        timer = setInterval(tick, RECHECK_MS)
        timer.unref()
      }
    },
    stop() {
      stopped = true
      parentWatcher = closeWatcher(parentWatcher)
      dirWatcher = closeWatcher(dirWatcher)
      deactivate()
    },
    keepAlive: () => bound,
  }
}

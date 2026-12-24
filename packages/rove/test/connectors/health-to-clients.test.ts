import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { ChatConnectorContext, ChatConnectorModule } from "@sma1lboy/rove-core/connectors/chat-connector.ts"
import { registerChatConnector, startChatConnectors } from "@sma1lboy/rove-core/connectors/registry.ts"
import type { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { type DaemonServer, startDaemonServer } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"

const orchestrator = {
  subscribeTasks: (listener: (snapshot: unknown[]) => void) => {
    listener([])
    return () => {}
  },
  listTasks: () => [],
  getTask: () => undefined,
  settleProjectRows: async () => {},
} as unknown as Orchestrator

let dir: string
let server: DaemonServer | null = null
const savedHome = process.env.ROVE_HOME_DIR

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rove-conn-"))
  process.env.ROVE_HOME_DIR = dir
})

afterEach(async () => {
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
  await server?.close().catch(() => {})
  rmSync(dir, { recursive: true, force: true })
})

it("a chat connector's fault and its recovery reach an open client and daemon.status without a refresh", async () => {
  server = await startDaemonServer(() => orchestrator, {
    runtime: daemonRuntime,
    socketPath: join(dir, "daemon.sock"),
    pidPath: join(dir, "daemon.pid"),
    homeDir: dir,
    updatePollMs: 0,
    autoTitlePollMs: 0,
  })
  const running = server
  let context: ChatConnectorContext | null = null
  const connector = {
    start: async (ctx: ChatConnectorContext) => {
      context = ctx
    },
    stop: () => {},
    keepAlive: () => false,
  }
  registerChatConnector("lark", async () => ({ createConnector: () => connector }) as unknown as ChatConnectorModule)
  await startChatConnectors({ socketPath: running.socketPath, log: () => {}, keepAliveChanged: () => {} }, (health) =>
    running.publish("connectors", { health }),
  )
  const report = (health: Parameters<NonNullable<ChatConnectorContext["health"]>>[0]) => context?.health?.(health)
  report({ state: "down", fault: "keychain" })

  const client = new RoveDaemonClient(running.socketPath)
  const remote = new RemoteOrchestrator(client, { role: "pane" })
  await remote.init()
  const seen = remote.rawChannelSignal("connectors")
  await vi.waitFor(() => expect(seen.get()).toEqual({ health: { lark: { state: "down", fault: "keychain" } } }))
  expect(await client.request("daemon.status")).toMatchObject({
    connectors: { lark: { state: "down", fault: "keychain" } },
  })

  report({ state: "receiving" })
  await vi.waitFor(() => expect(seen.get()).toEqual({ health: { lark: { state: "receiving" } } }))
  report(null)
  await vi.waitFor(() => expect(seen.get()).toEqual({ health: {} }))
  remote.dispose?.()
  client.close()
})

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { type DaemonServer, startDaemonServer } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"

function fakeOrchestrator(): Orchestrator {
  return {
    subscribeTasks: (listener: (snapshot: unknown[]) => void) => {
      listener([])
      return () => {}
    },
    listTasks: () => [],
    getTask: () => undefined,
    settleProjectRows: async () => {},
  } as unknown as Orchestrator
}

async function waitFor(cond: () => boolean): Promise<void> {
  const deadline = Date.now() + 2000
  while (!cond() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 20))
  }
  expect(cond()).toBe(true)
}

describe("keybindings channel (daemon → client round-trip)", () => {
  let dir: string
  let socketPath: string
  let pidPath: string
  let kbFile: string
  let server: DaemonServer | null
  let savedHome: string | undefined

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rove-kb-chan-"))
    socketPath = join(dir, "daemon.sock")
    pidPath = join(dir, "daemon.pid")
    const settingsDir = join(dir, ".rove", "settings")
    kbFile = join(settingsDir, "keybindings.yaml")
    mkdirSync(settingsDir, { recursive: true })
    savedHome = process.env.ROVE_HOME_DIR
    process.env.ROVE_HOME_DIR = dir
    server = null
  })

  afterEach(async () => {
    if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = savedHome
    await server?.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  })

  it("delivers an initial rev, then bumps it when keybindings.yaml changes", async () => {
    server = await startDaemonServer(() => fakeOrchestrator(), {
      runtime: daemonRuntime,
      socketPath,
      pidPath,
      homeDir: dir,
      updatePollMs: 0,
      autoTitlePollMs: 0,
      uiPrefsDebounceMs: 0,
      keybindingsDebounceMs: 25,
    })

    const client = new RoveDaemonClient(socketPath)
    const revs: number[] = []
    client.onChannel("keybindings", (payload) => revs.push(payload.rev))
    await client.subscribe()

    await waitFor(() => revs.length >= 1)
    expect(revs[0]).toBe(0)

    writeFileSync(kbFile, "bindings:\n  sidebar.rename: ctrl+r\n", "utf8")
    await waitFor(() => revs.length >= 2)
    expect(revs.at(-1)).toBe(1)

    client.close()
  })
})

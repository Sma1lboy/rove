import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test"
import type { ChildProcess } from "node:child_process"
import { EventEmitter } from "node:events"
import { type FSWatcher, mkdirSync, mkdtempSync, rmSync, type watch } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PassThrough } from "node:stream"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { createLarkConnector } from "../src/connector.ts"
import { LarkStore } from "../src/store.ts"

function fakeChild(): { proc: ChildProcess; killed: () => boolean } {
  const ee = new EventEmitter() as ChildProcess & { killedFlag: boolean }
  ee.stdout = new PassThrough()
  ee.stderr = new PassThrough()
  ee.killedFlag = false
  ee.kill = (() => {
    ee.killedFlag = true
    return true
  }) as ChildProcess["kill"]
  return { proc: ee, killed: () => ee.killedFlag }
}

type WatchListener = (event: string, filename: string | null) => void

function fakeWatcherHub() {
  const listeners = new Map<string, WatchListener>()
  const closed = new Set<string>()
  const watchDir = ((dir: string, _opts: unknown, cb: WatchListener) => {
    const key = String(dir)
    listeners.set(key, cb)
    const watcher = new EventEmitter() as FSWatcher
    watcher.close = () => {
      closed.add(key)
      listeners.delete(key)
    }
    return watcher
  }) as unknown as typeof watch
  return {
    watchDir,
    emit(dir: string, event: string, filename: string | null) {
      listeners.get(dir)?.(event, filename)
    },
    isWatching(dir: string) {
      return listeners.has(dir)
    },
    wasClosed(dir: string) {
      return closed.has(dir)
    },
  }
}

async function flushAsync(pred: () => boolean): Promise<void> {
  const end = Date.now() + 2_000
  while (Date.now() < end) {
    if (pred()) return
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error("timed out waiting for async activation")
}

let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-lark-conn-"))
  mkdirSync(join(home, ".rove"), { recursive: true })
})

afterEach(() => {
  rmSync(home, { recursive: true, force: true })
})

describe("createLarkConnector idle and activation", () => {
  test("stays idle with zero daemon connections or child spawns when unconfigured", async () => {
    const store = new LarkStore(home)
    let connects = 0
    let spawns = 0
    const connector = createLarkConnector({
      store,
      connectClient: async () => {
        connects += 1
        return { close() {}, request: async () => ({}) } as unknown as RoveDaemonClient
      },
      spawnConsumer: () => {
        spawns += 1
        return fakeChild().proc
      },
    })
    let keepAliveChanges = 0
    await connector.start({
      socketPath: join(home, ".rove", "daemon.sock"),
      log: () => {},
      keepAliveChanged: () => {
        keepAliveChanges += 1
      },
    })

    expect(connector.keepAlive()).toBe(false)
    expect(connects).toBe(0)
    expect(spawns).toBe(0)
    expect(keepAliveChanges).toBe(0)
    connector.stop()
  })

  test("ignores unrelated .rove writes, activates on config write, and deactivates on clear", async () => {
    const store = new LarkStore(home)
    const hub = fakeWatcherHub()
    const parentDir = join(home, ".rove")
    let connects = 0
    let closes = 0
    let spawns = 0
    let lastKilled = () => false
    const connector = createLarkConnector({
      store,
      watchDir: hub.watchDir,
      connectClient: async () => {
        connects += 1
        return {
          close() {
            closes += 1
          },
          request: async () => ({}),
        } as unknown as RoveDaemonClient
      },
      spawnConsumer: () => {
        spawns += 1
        const c = fakeChild()
        lastKilled = c.killed
        return c.proc
      },
    })
    let keepAliveChanges = 0
    await connector.start({
      socketPath: join(parentDir, "daemon.sock"),
      log: () => {},
      keepAliveChanged: () => {
        keepAliveChanges += 1
      },
    })

    expect(hub.isWatching(parentDir)).toBe(true)
    expect(hub.isWatching(store.dir)).toBe(false)

    hub.emit(parentDir, "change", "daemon.log")
    expect(connects).toBe(0)
    expect(spawns).toBe(0)

    store.writeConfig({
      botOpenId: "ou_bot",
      botName: "Rove",
      allow: [],
      tone: "direct",
      savedAt: new Date().toISOString(),
    })
    hub.emit(parentDir, "rename", "lark")
    await flushAsync(() => spawns === 1)
    expect(hub.isWatching(store.dir)).toBe(true)
    expect(connector.keepAlive()).toBe(true)
    expect(connects).toBe(1)
    expect(keepAliveChanges).toBe(1)

    store.clearConfig()
    hub.emit(store.dir, "rename", "config.json")
    expect(connector.keepAlive()).toBe(false)
    expect(lastKilled()).toBe(true)
    expect(closes).toBe(1)
    expect(keepAliveChanges).toBe(2)

    connector.stop()
    expect(hub.wasClosed(parentDir)).toBe(true)
    expect(hub.wasClosed(store.dir)).toBe(true)
  })

  test("a consumer that keeps failing at once is restarted 10 times in 30 minutes, and at once after a config write", async () => {
    const store = new LarkStore(home)
    const config = {
      botOpenId: "ou_bot",
      botName: "Rove",
      allow: [],
      tone: "direct",
      bot: null,
      savedAt: "2026-01-01T00:00:00.000Z",
    }
    store.writeConfig(config)
    const hub = fakeWatcherHub()
    let spawns = 0
    let current = fakeChild().proc
    const connector = createLarkConnector({
      store,
      watchDir: hub.watchDir,
      connectClient: async () => ({ close() {}, request: async () => ({}) }) as unknown as RoveDaemonClient,
      spawnConsumer: () => {
        spawns += 1
        current = fakeChild().proc
        return current
      },
    })
    const settle = () => new Promise((r) => setImmediate(r))
    let now = Date.parse("2026-01-01T00:00:00.000Z")
    setSystemTime(now)
    try {
      await connector.start({
        socketPath: join(home, ".rove", "daemon.sock"),
        log: () => {},
        keepAliveChanged: () => {},
      })
      expect(spawns).toBe(1)
      current.emit("exit", 5)
      for (let s = 0; s < 30 * 60; s += 5) {
        now += 5_000
        setSystemTime(now)
        const before = spawns
        hub.emit(store.dir, "change", "state.json")
        await settle()
        if (spawns > before) current.emit("exit", 5)
      }
      expect(spawns).toBe(11)

      hub.emit(store.dir, "rename", "config.json")
      await settle()
      expect(spawns).toBe(12)

      now += 60_000
      setSystemTime(now)
      current.emit("exit", 1)
      now += 5_000
      setSystemTime(now)
      hub.emit(store.dir, "change", "state.json")
      await settle()
      expect(spawns).toBe(13)
    } finally {
      setSystemTime()
      connector.stop()
    }
  })
})

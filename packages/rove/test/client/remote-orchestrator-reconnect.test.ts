import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { runReconnectLoop } from "@sma1lboy/rove-client/client/remote-orchestrator-connect.ts"
import {
  RECONNECT_LOG_ATTEMPT_CEILING,
  shouldLogReconnectAttempt,
} from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client"
import { flushClientLog } from "@sma1lboy/rove-daemon/client/client-log"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

describe("shouldLogReconnectAttempt", () => {
  it("logs attempt 1", () => {
    expect(shouldLogReconnectAttempt(1)).toBe(true)
  })

  it("logs every 10th attempt", () => {
    expect(shouldLogReconnectAttempt(10)).toBe(true)
    expect(shouldLogReconnectAttempt(20)).toBe(true)
    expect(shouldLogReconnectAttempt(100)).toBe(true)
  })

  it("goes silent for every attempt past the ceiling, even a would-be 10th", () => {
    expect(shouldLogReconnectAttempt(RECONNECT_LOG_ATTEMPT_CEILING)).toBe(true)
    expect(shouldLogReconnectAttempt(RECONNECT_LOG_ATTEMPT_CEILING + 1)).toBe(false)
    expect(shouldLogReconnectAttempt(RECONNECT_LOG_ATTEMPT_CEILING + 10)).toBe(false)
    expect(shouldLogReconnectAttempt(100_000)).toBe(false)
  })
})

interface Harness {
  client: RoveDaemonClient
  triggerClose: () => void
  helloCount: () => number
  setDisposed: (v: boolean) => void
}

function fakeClient(): Harness {
  let closeHandler: (() => void) | undefined
  let disposed = false
  let hellos = 0
  const client = {
    on: () => () => {},
    onLifecycle: (name: string, handler: () => void) => {
      if (name === "close") closeHandler = handler
      return () => {}
    },
    get isDisposed() {
      return disposed
    },
    request: (name: string) => {
      if (name === "hello") {
        hellos++
        return Promise.resolve({ protocolVersion: 2, minProtocolVersion: 2, tasks: [] })
      }
      return Promise.resolve({})
    },
    subscribe: () => Promise.resolve({}),
  } as unknown as RoveDaemonClient
  return {
    client,
    triggerClose: () => closeHandler?.(),
    helloCount: () => hellos,
    setDisposed: (v) => {
      disposed = v
    },
  }
}

describe("RemoteOrchestrator auto-reconnect", () => {
  let home: string
  const prev = process.env.ROVE_HOME_DIR

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "rove-orch-reconnect-"))
    process.env.ROVE_HOME_DIR = home
    vi.useFakeTimers({ toFake: ["setTimeout"] })
  })

  afterEach(async () => {
    vi.useRealTimers()
    await flushClientLog()
    // biome-ignore lint/performance/noDelete: env must fully unset when it was unset pre-test (assigning undefined leaves the string "undefined").
    if (prev === undefined) delete process.env.ROVE_HOME_DIR
    else process.env.ROVE_HOME_DIR = prev
    await rm(home, { recursive: true, force: true })
  })

  it("a pane re-inits after the socket closes, without spawning a daemon", async () => {
    const h = fakeClient()
    const ensureReachable = vi.fn(async () => {})
    const orch = new RemoteOrchestrator(h.client, { role: "pane", ensureReachable })
    expect(orch.connectionStateSignal()()).toBe("online")

    h.triggerClose()
    expect(orch.connectionStateSignal()()).toBe("disconnected")

    await vi.advanceTimersByTimeAsync(500)
    await vi.waitFor(() => expect(orch.connectionStateSignal()()).toBe("online"))
    expect(h.helloCount()).toBe(1)
    expect(ensureReachable).not.toHaveBeenCalled()
  })

  it("a gui silently ensures the daemon and re-subscribes after close", async () => {
    const h = fakeClient()
    const ensureReachable = vi.fn(async () => {})
    const orch = new RemoteOrchestrator(h.client, { role: "gui", ensureReachable })
    h.triggerClose()
    expect(orch.connectionStateSignal()()).toBe("disconnected")
    await vi.advanceTimersByTimeAsync(400)
    await vi.waitFor(() => expect(orch.connectionStateSignal()()).toBe("online"))
    expect(ensureReachable).toHaveBeenCalledTimes(1)
    expect(h.helloCount()).toBe(1)
  })

  it("stops retrying once the client is disposed", async () => {
    const h = fakeClient()
    h.setDisposed(true)
    new RemoteOrchestrator(h.client, { role: "pane" })
    h.triggerClose()
    await vi.advanceTimersByTimeAsync(3000)
    expect(h.helloCount()).toBe(0)
  })
})

describe("RemoteOrchestrator on a stale install", () => {
  let home: string
  const prev = process.env.ROVE_HOME_DIR

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "rove-orch-stale-"))
    process.env.ROVE_HOME_DIR = home
    vi.useFakeTimers({ toFake: ["setTimeout"] })
  })

  afterEach(async () => {
    vi.useRealTimers()
    await flushClientLog()
    // biome-ignore lint/performance/noDelete: env must fully unset when it was unset pre-test (assigning undefined leaves the string "undefined").
    if (prev === undefined) delete process.env.ROVE_HOME_DIR
    else process.env.ROVE_HOME_DIR = prev
    await rm(home, { recursive: true, force: true })
  })

  function staleInstallError(): Error {
    const err = new Error("rove: this process is running from an install that no longer exists on disk")
    err.name = "StaleInstallError"
    return err
  }

  it("stops retrying, and says so, instead of failing forever", async () => {
    const h = fakeClient()
    const ensureReachable = vi.fn(async () => {
      throw staleInstallError()
    })
    const orch = new RemoteOrchestrator(h.client, { role: "gui", ensureReachable })
    expect(orch.staleInstallSignal()()).toBe(null)

    h.triggerClose()
    await vi.advanceTimersByTimeAsync(4000)

    expect(ensureReachable).toHaveBeenCalledTimes(1)
    expect(h.helloCount()).toBe(0)
    expect(orch.staleInstallSignal()()).toContain("no longer exists on disk")
  })

  it("still retries an ordinary spawn failure — the two must not be conflated", async () => {
    const h = fakeClient()
    const ensureReachable = vi
      .fn(async () => {})
      .mockRejectedValueOnce(new Error("daemon did not start (or stayed wedged)"))
    const orch = new RemoteOrchestrator(h.client, { role: "gui", ensureReachable })
    h.triggerClose()
    await vi.advanceTimersByTimeAsync(1200)
    await vi.waitFor(() => expect(orch.connectionStateSignal()()).toBe("online"))
    expect(ensureReachable).toHaveBeenCalledTimes(2)
    expect(h.helloCount()).toBe(1)
    expect(orch.staleInstallSignal()()).toBe(null)
  })
})

describe("runReconnectLoop against a live daemon that stops answering", () => {
  it("raises the unresponsive banner while it keeps retrying, and clears it once the daemon answers", async () => {
    const shown: (string | null)[] = []
    let attempts = 0
    await runReconnectLoop({
      isDisposed: () => false,
      spawnDaemon: true,
      ensureReachable: async () => {
        attempts += 1
        if (attempts < 3) {
          throw Object.assign(new Error("not replacing a live daemon — run `rove daemon restart`"), {
            name: "UnresponsiveDaemonError",
          })
        }
      },
      init: async () => {},
      shouldLogAttempt: () => false,
      onUnresponsive: (message) => shown.push(message),
    })
    expect(attempts).toBe(3)
    expect(shown.at(0)).toContain("rove daemon restart")
    expect(shown.at(-1)).toBeNull()
  }, 15_000)
})

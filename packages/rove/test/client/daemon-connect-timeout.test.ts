import { probeDaemonSocket } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { ConnectTimeoutError, RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("node:net", async (importActual) => {
  const actual = await importActual<typeof import("node:net")>()
  const { EventEmitter } = await import("node:events")
  return {
    ...actual,
    connect: () => {
      const socket = Object.assign(new EventEmitter(), {
        destroyed: false,
        destroy() {
          this.destroyed = true
        },
        end() {
          this.destroyed = true
        },
        write: () => true,
      })
      return socket
    },
  }
})

const PIPE = "\\\\.\\pipe\\rove-test-busy"
const clients: RoveDaemonClient[] = []

const open = (path = PIPE): RoveDaemonClient => {
  const client = new RoveDaemonClient(path)
  clients.push(client)
  return client
}

beforeEach(() => {
  process.env.ROVE_CONNECT_TIMEOUT_MS = "120"
})

afterEach(() => {
  vi.useRealTimers()
  process.env.ROVE_CONNECT_TIMEOUT_MS = ""
  for (const client of clients.splice(0)) client.close()
})

describe("connect deadline", () => {
  it("rejects with the address and the budget instead of waiting forever", async () => {
    const started = Date.now()
    const err = await open()
      .connect()
      .then(
        () => null,
        (thrown: unknown) => thrown as Error,
      )

    expect(err).toBeInstanceOf(ConnectTimeoutError)
    expect(err?.name).toBe("ConnectTimeoutError")
    expect(err?.message).toContain(PIPE)
    expect(err?.message).toContain("120ms")
    expect(Date.now() - started).toBeLessThan(3_000)
  })

  it("reports the unreachable host as absent, so the caller stops and spawns one", async () => {
    expect(await probeDaemonSocket(PIPE, 500)).toBe("absent")
  })

  it("keeps a client that gave up reusable — the next connect is not poisoned", async () => {
    const client = open()
    await client.connect().catch(() => {})
    await expect(client.connect()).rejects.toBeInstanceOf(ConnectTimeoutError)
  })

  it("can be disabled, for an operator who wants the old unbounded wait", async () => {
    process.env.ROVE_CONNECT_TIMEOUT_MS = "0"
    vi.useFakeTimers()
    let settled = false
    const markSettled = () => {
      settled = true
    }
    open().connect().then(markSettled, markSettled)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(settled).toBe(false)
  })
})

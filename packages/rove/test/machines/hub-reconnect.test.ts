import { mkdtempSync, rmSync } from "node:fs"
import { type Server, type Socket, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const discover = vi.hoisted(() => vi.fn())
const tunnel = vi.hoisted(() => ({
  path: "",
  state: "connecting",
  listeners: new Set<(state: string) => void>(),
  to(state: string) {
    this.state = state
    for (const listener of [...this.listeners]) listener(state)
  },
}))
vi.mock("@sma1lboy/rove-core/machines/discover.ts", () => ({ discoverMachine: discover, learnedFrom: () => ({}) }))
vi.mock("@sma1lboy/rove-core/machines/tunnel.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startTunnel: () => ({
    alias: "box",
    daemonSocketPath: tunnel.path,
    ptySocketPath: "",
    state: () => tunnel.state,
    onState: (listener: (state: string) => void) => {
      tunnel.listeners.add(listener)
      return () => tunnel.listeners.delete(listener)
    },
    stop: () => {},
  }),
}))
const logged = vi.hoisted(() => [] as string[])
vi.mock("@sma1lboy/rove-daemon/client/client-log.ts", () => ({
  logClient: (_src: string, line: string) => logged.push(line),
  logClientError: (_src: string, err: unknown) => logged.push(String(err)),
}))

import { MachineHub } from "@sma1lboy/rove-client/machines/hub.ts"
import { OFFLINE_RETRY_MAX_MS } from "@sma1lboy/rove-core/machines/tunnel.ts"

const box = { alias: "box", host: "box", auth: { kind: "key" as const } }
const conns = new Set<Socket>()
let dir: string
let server: Server
let hellos = 0
let answering = true
let asks: object[] = []
let hub: MachineHub
const state = () => hub.machinesSignal().get()[0]?.state

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "rove-hub-"))
  tunnel.path = join(dir, "d.sock")
  tunnel.state = "connecting"
  tunnel.listeners.clear()
  hellos = 0
  answering = true
  asks = []
  logged.length = 0
  discover.mockReset()
  server = createServer((conn) => {
    conns.add(conn)
    conn.on("error", () => {})
    conn.on("data", (chunk) => {
      for (const line of String(chunk).split("\n").filter(Boolean)) {
        const frame = JSON.parse(line)
        if (frame.name === "hello") hellos++
        if (!answering) return void conn.destroy()
        if (frame.name === "hello")
          conn.write(`${JSON.stringify({ type: "event", name: "attention.inbox", payload: { items: asks } })}\n`)
        const payload = { tasks: [], gates: [{ id: "g-1" }] }
        conn.write(`${JSON.stringify({ type: "response", id: frame.id, payload })}\n`)
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(tunnel.path, () => resolve()))
  hub = new MachineHub()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  hub.dispose()
  for (const conn of conns) conn.destroy()
  conns.clear()
  server.close()
  rmSync(dir, { recursive: true, force: true })
})

it("leaves a lost machine alone until its tunnel is back, then picks it up again", async () => {
  discover.mockResolvedValue({ ok: true, status: { socketPath: "/r/d", ptySocketPath: "/r/p" } })
  hub.sync([box])
  await vi.waitFor(() => expect(tunnel.listeners.size).toBeGreaterThan(0))
  tunnel.to("online")
  await vi.waitFor(() => expect(state()).toBe("online"))

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  tunnel.to("offline")
  const before = hellos
  for (const conn of conns) conn.destroy()
  await vi.waitFor(() => expect(logged.filter((line) => line.includes("reconnect loop"))).toHaveLength(1))
  await vi.advanceTimersByTimeAsync(10 * 60_000)
  expect(hellos).toBe(before)
  expect(logged.filter((line) => line.includes("reconnect loop"))).toHaveLength(1)
  vi.useRealTimers()

  tunnel.to("online")
  await vi.waitFor(() => expect(state()).toBe("online"))
  expect(hellos).toBe(before + 1)
})

it("backs off from a machine whose daemon hangs up, and reports the loss once", async () => {
  discover.mockResolvedValue({ ok: true, status: { socketPath: "/r/d", ptySocketPath: "/r/p" } })
  hub.sync([box])
  await vi.waitFor(() => expect(tunnel.listeners.size).toBeGreaterThan(0))
  tunnel.to("online")
  await vi.waitFor(() => expect(state()).toBe("online"))

  vi.stubEnv("ROVE_CONNECT_TIMEOUT_MS", "0")
  vi.stubEnv("ROVE_RPC_TIMEOUT_MS", "0")
  vi.spyOn(Math, "random").mockReturnValue(0.0025)
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] })
  const waitingToRetry = async () => {
    while (vi.getTimerCount() === 0) await new Promise((resolve) => setImmediate(resolve))
  }
  answering = false
  hellos = 0
  for (const conn of conns) conn.destroy()
  const waits: number[] = []
  for (let attempt = 0; attempt < 9; attempt++) {
    await waitingToRetry()
    expect(hellos).toBe(attempt)
    const from = Date.now()
    vi.advanceTimersToNextTimer()
    waits.push(Date.now() - from)
  }
  expect(waits).toEqual([1, 500, 1_000, 2_000, 4_000, 8_000, 16_000, OFFLINE_RETRY_MAX_MS, OFFLINE_RETRY_MAX_MS])
  expect(logged.filter((line) => line.includes("reconnect loop"))).toHaveLength(1)
})

it("shows a machine whose first handshake failed once it answers", async () => {
  discover.mockResolvedValue({ ok: true, status: { socketPath: "/r/d", ptySocketPath: "/r/p" } })
  answering = false
  hub.sync([box])
  await vi.waitFor(() => expect(tunnel.listeners.size).toBeGreaterThan(0))
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  tunnel.to("online")
  await vi.waitFor(() => expect(state()).toBe("offline"))
  answering = true
  await vi.advanceTimersByTimeAsync(OFFLINE_RETRY_MAX_MS)
  vi.useRealTimers()
  await vi.waitFor(() => expect(state()).toBe("online"))
})

it("looks again for a machine that could not be found the first time", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  discover.mockResolvedValueOnce({ ok: false, code: "SSH_FAILED", ssh: "timeout", message: "timed out" })
  discover.mockResolvedValue({ ok: true, status: { socketPath: "/r/d", ptySocketPath: "/r/p" } })
  hub.sync([box])
  await vi.advanceTimersByTimeAsync(0)
  expect(state()).toBe("offline")
  await vi.advanceTimersByTimeAsync(OFFLINE_RETRY_MAX_MS)
  expect(discover).toHaveBeenCalledTimes(2)
  tunnel.to("online")
  vi.useRealTimers()
  await vi.waitFor(() => expect(state()).toBe("online"))
})

it("a machine is online only once its open questions are known, first time and after a drop", async () => {
  discover.mockResolvedValue({ ok: true, status: { socketPath: "/r/d", ptySocketPath: "/r/p" } })
  const ask = { episodeKey: "e", taskId: "t", tabId: "tab-1", state: "decision_needed", at: 1, gateId: "g-1" }
  asks = [ask]
  const seen: number[] = []
  let was: string | undefined
  hub.machinesSignal().subscribe(() => {
    if (state() === "online" && was !== "online")
      seen.push(hub.liveSignal().get().asks.get("box")?.attention.length ?? 0)
    was = state()
  })
  hub.sync([box])
  await vi.waitFor(() => expect(tunnel.listeners.size).toBeGreaterThan(0))
  tunnel.to("online")
  await vi.waitFor(() => expect(seen).toEqual([1]))
  expect(hub.liveSignal().get().asks.get("box")?.gates).toMatchObject([{ id: "g-1" }])
  asks = [ask, { ...ask, episodeKey: "e2", taskId: "t2" }]
  tunnel.to("offline")
  for (const conn of conns) conn.destroy()
  await vi.waitFor(() => expect(state()).toBe("offline"))
  tunnel.to("online")
  await vi.waitFor(() => expect(seen.at(-1)).toBe(2))
  expect(seen).not.toContain(0)
})

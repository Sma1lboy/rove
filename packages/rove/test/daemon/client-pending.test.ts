import { mkdtempSync, rmSync } from "node:fs"
import { type Server, type Socket, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient, RpcTimeoutError } from "@sma1lboy/rove-daemon/client/index.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

function silentServer(socketPath: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = createServer((socket) => {
      socket.on("error", () => {})
      socket.on("data", () => {})
    })
    server.once("error", reject)
    server.listen(socketPath, () => resolve(server))
  })
}

function pushServer(socketPath: string): Promise<{ server: Server; nextSocket: () => Promise<Socket> }> {
  let resolveSock: ((s: Socket) => void) | null = null
  const socketPromise = new Promise<Socket>((r) => {
    resolveSock = r
  })
  return new Promise((resolve, reject) => {
    const server = createServer((socket) => {
      socket.on("error", () => {})
      resolveSock?.(socket)
    })
    server.once("error", reject)
    server.listen(socketPath, () => resolve({ server, nextSocket: () => socketPromise }))
  })
}

describe("RoveDaemonClient pending-request cleanup", () => {
  let dir: string
  let socketPath: string
  let server: Server | null

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "rove-clientpend-"))
    socketPath = join(dir, "daemon.sock")
    server = await silentServer(socketPath)
  })

  afterEach(async () => {
    await new Promise<void>((resolve) => {
      if (!server) return resolve()
      server.close(() => resolve())
    })
    server = null
    rmSync(dir, { recursive: true, force: true })
  })

  it("close rejects in-flight requests on a disposed client", async () => {
    const client = new RoveDaemonClient(socketPath)
    await client.connect()
    const inflight = client.request("daemon.status")
    await settle()
    client.close()
    await expect(inflight).rejects.toThrow("daemon connection closed")
    await expect(client.request("daemon.status")).rejects.toThrow("daemon client disposed")
  })

  it("forceDisconnect keeps the client revivable: a fresh connect + request works", async () => {
    const client = new RoveDaemonClient(socketPath)
    await client.connect()
    const stale = client.request("daemon.status")
    await settle()
    client.forceDisconnect()
    await expect(stale).rejects.toThrow("daemon connection closed")
    await client.connect()
    const fresh = client.request("daemon.status")
    await settle()
    client.forceDisconnect()
    await expect(fresh).rejects.toThrow("daemon connection closed")
    client.close()
  })
})

describe("RoveDaemonClient wedged-daemon deadline", () => {
  let dir: string
  let socketPath: string
  let server: Server | null
  const prev = process.env.ROVE_RPC_TIMEOUT_MS

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "rove-clientwedge-"))
    socketPath = join(dir, "daemon.sock")
    server = await silentServer(socketPath)
    process.env.ROVE_RPC_TIMEOUT_MS = "40"
  })

  afterEach(async () => {
    vi.useRealTimers()
    // biome-ignore lint/performance/noDelete: env must fully unset when it was unset pre-test (assigning undefined leaves the string "undefined").
    if (prev === undefined) delete process.env.ROVE_RPC_TIMEOUT_MS
    else process.env.ROVE_RPC_TIMEOUT_MS = prev
    await new Promise<void>((resolve) => {
      if (!server) return resolve()
      server.close(() => resolve())
    })
    server = null
    rmSync(dir, { recursive: true, force: true })
  })

  it("rejects with RpcTimeoutError and emits close so the host can reconnect", async () => {
    const client = new RoveDaemonClient(socketPath)
    await client.connect()
    let closed = false
    client.onLifecycle("close", () => {
      closed = true
    })
    await expect(client.request("task.status")).rejects.toBeInstanceOf(RpcTimeoutError)
    expect(closed).toBe(true)
    client.close()
  })

  it("exempts minute-scale RPCs (worktree.list) from the deadline", async () => {
    const client = new RoveDaemonClient(socketPath)
    await client.connect()
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    let settled = false
    const exempt = client.request("worktree.list")
    const markSettled = (): void => {
      settled = true
    }
    exempt.then(markSettled, markSettled)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(settled).toBe(false)
    vi.useRealTimers()
    client.close()
    await expect(exempt).rejects.toThrow("daemon connection closed")
  })
})

describe("RoveDaemonClient emit isolates a throwing handler", () => {
  let dir: string
  let socketPath: string
  let server: Server | null

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rove-clientemit-"))
    socketPath = join(dir, "daemon.sock")
  })

  afterEach(async () => {
    await new Promise<void>((resolve) => {
      if (!server) return resolve()
      server.close(() => resolve())
    })
    server = null
    rmSync(dir, { recursive: true, force: true })
  })

  it("a throwing channel handler doesn't skip the other handlers or the '*' handler", async () => {
    const { server: srv, nextSocket } = await pushServer(socketPath)
    server = srv
    const client = new RoveDaemonClient(socketPath)
    await client.connect()
    const sock = await nextSocket()

    let good = 0
    let star = 0
    client.on("active-task", () => {
      throw new Error("bad listener")
    })
    client.on("active-task", () => {
      good++
    })
    client.on("*", () => {
      star++
    })

    const frame = JSON.stringify({ type: "event", name: "active-task", payload: { taskId: "t1" } })
    sock.write(`${frame}\n${frame}\n`)

    await vi.waitFor(() => expect(star).toBe(2))
    expect(good).toBe(2)
    client.close()
  })
})

describe("RoveDaemonClient error data", () => {
  it("hands the wire error's structured data to the rejected request", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-clientdata-"))
    const socketPath = join(dir, "daemon.sock")
    const server = createServer((socket) => {
      socket.on("error", () => {})
      socket.on("data", (chunk) => {
        const req = JSON.parse(chunk.toString().split("\n")[0] ?? "{}") as { id: number; name: string }
        const error = { message: "LAND_CONFLICT: x", name: "LandStoppedError", data: { repos: [{ name: "api" }] } }
        socket.write(`${JSON.stringify({ type: "response", id: req.id, name: req.name, error })}\n`)
      })
    })
    await new Promise<void>((resolve) => server.listen(socketPath, resolve))
    const client = new RoveDaemonClient(socketPath)
    try {
      await client.connect()
      const failure = await client.request("task.land", { taskId: "t1" }).catch((err: unknown) => err)
      expect(failure).toMatchObject({
        message: "LAND_CONFLICT: x",
        name: "LandStoppedError",
        data: { repos: [{ name: "api" }] },
      })
    } finally {
      client.close()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("RoveDaemonClient task.list coalescing", () => {
  let dir: string
  let server: Server

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    rmSync(dir, { recursive: true, force: true })
  })

  it("a burst of task.list sends one request; a request in between starts a fresh read", async () => {
    dir = mkdtempSync(join(tmpdir(), "rove-clientlist-"))
    const socketPath = join(dir, "daemon.sock")
    const seen: string[] = []
    server = createServer((socket) => {
      let buf = ""
      socket.on("data", (chunk) => {
        buf += chunk
        const lines = buf.split("\n")
        buf = lines.pop() ?? ""
        for (const line of lines) {
          const req = JSON.parse(line) as { id: string; name: string }
          seen.push(req.name)
          socket.write(`${JSON.stringify({ type: "response", id: req.id, payload: { n: seen.length } })}\n`)
        }
      })
    })
    await new Promise<void>((resolve) => server.listen(socketPath, () => resolve()))
    const client = new RoveDaemonClient(socketPath)

    const burst = await Promise.all(Array.from({ length: 100 }, () => client.request<{ n: number }>("task.list")))
    expect(seen).toEqual(["task.list"])
    expect(new Set(burst.map((r) => r.n))).toEqual(new Set([1]))

    const before = client.request("task.list")
    const write = client.request("daemon.status")
    const after = client.request<{ n: number }>("task.list")
    await Promise.all([before, write])
    expect((await after).n).toBe(4)
    client.close()
  })
})

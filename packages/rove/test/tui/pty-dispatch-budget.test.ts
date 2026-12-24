import { mkdtempSync, rmSync } from "node:fs"
import { type Server, type Socket, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type DaemonFrame, frameToLine } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { HostedTaskPty } from "../../src/tui/panes/terminal/pty-hosted"

class FakePtyHost {
  private readonly server: Server
  private readonly sockets = new Set<Socket>()

  private constructor(server: Server) {
    this.server = server
    server.on("connection", (socket) => {
      this.sockets.add(socket)
      socket.on("error", () => {})
      socket.on("close", () => this.sockets.delete(socket))
      let buf = ""
      socket.on("data", (chunk) => {
        buf += chunk.toString("utf8")
        let nl = buf.indexOf("\n")
        while (nl !== -1) {
          const line = buf.slice(0, nl)
          buf = buf.slice(nl + 1)
          if (line.trim()) this.onRequest(socket, JSON.parse(line) as DaemonFrame)
          nl = buf.indexOf("\n")
        }
      })
    })
  }

  static start(socketPath: string): Promise<FakePtyHost> {
    return new Promise((resolve, reject) => {
      const server = createServer()
      server.once("error", reject)
      server.listen(socketPath, () => resolve(new FakePtyHost(server)))
    })
  }

  private onRequest(socket: Socket, frame: DaemonFrame): void {
    if (frame.type !== "request") return
    const payload = frame.name === "pty.open" ? { replay: "", alive: true } : {}
    socket.write(frameToLine({ type: "response", id: frame.id, payload }))
  }

  push(frame: Extract<DaemonFrame, { type: "event" }>): void {
    const line = frameToLine(frame)
    for (const socket of this.sockets) socket.write(line)
  }

  async close(): Promise<void> {
    for (const socket of this.sockets) socket.destroy()
    this.sockets.clear()
    await new Promise<void>((resolve) => this.server.close(() => resolve()))
  }
}

function dataFrame(key: string): Extract<DaemonFrame, { type: "event" }> {
  return { type: "event", name: "pty.data", payload: { key, data: Buffer.from("x").toString("base64") } }
}

async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error("timeout")
    await new Promise((r) => setTimeout(r, 15))
  }
}

const N = 8
const OPTS = { cwd: "/", command: ["/bin/cat"], cols: 40, rows: 10 }

describe("hosted pty inbound dispatch budget", () => {
  let dir: string
  let host: FakePtyHost

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "rove-pty-dispatch-"))
    process.env.ROVE_PTY_SOCKET_PATH = join(dir, "pty.sock")
    process.env.ROVE_PTY_PID_PATH = join(dir, "pty.pid")
    host = await FakePtyHost.start(process.env.ROVE_PTY_SOCKET_PATH)
  })

  afterAll(async () => {
    await host.close()
    Reflect.deleteProperty(process.env, "ROVE_PTY_SOCKET_PATH")
    Reflect.deleteProperty(process.env, "ROVE_PTY_PID_PATH")
    rmSync(dir, { recursive: true, force: true })
  })

  afterEach(() => vi.restoreAllMocks())

  it("one pushed frame hits exactly one handle's dispatch body, whatever N", async () => {
    const feed = vi.spyOn(HostedTaskPty.prototype, "feedFrame")

    const ptys = Array.from({ length: N }, (_, i) => new HostedTaskPty({ taskId: `t${i}::tab`, ...OPTS }))
    await until(() => ptys.every((p) => (p as unknown as { opened: boolean }).opened))
    feed.mockClear()

    host.push(dataFrame("nobody::tab"))
    host.push(dataFrame("t3::tab"))
    await until(() => feed.mock.calls.length > 0)
    expect(feed).toHaveBeenCalledTimes(1)
    expect(feed.mock.instances[0]).toBe(ptys[3])

    for (const p of ptys) p.detach()
  })

  it("detach removes the map entry — a later frame reaches no handle (no leak)", async () => {
    const feed = vi.spyOn(HostedTaskPty.prototype, "feedFrame")
    const pty = new HostedTaskPty({ taskId: "solo::tab", ...OPTS })
    const sentinel = new HostedTaskPty({ taskId: "sentinel::tab", ...OPTS })
    await until(() => [pty, sentinel].every((p) => (p as unknown as { opened: boolean }).opened))

    feed.mockClear()
    pty.detach()
    host.push(dataFrame("solo::tab"))
    host.push(dataFrame("sentinel::tab"))
    await until(() => feed.mock.calls.length > 0)
    expect(feed).toHaveBeenCalledTimes(1)
    expect(feed.mock.instances[0]).toBe(sentinel)
    sentinel.detach()
  })
})

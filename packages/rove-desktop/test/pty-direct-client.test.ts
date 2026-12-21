import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { type Server, type Socket, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { streamKeyOf } from "../src/ghostty/ghostty-types"
import { PtyDirectClient, resolvePtyHostSocketPath } from "../src/ghostty/pty-direct-client"

const dirs: string[] = []
const servers: Server[] = []
const clients: PtyDirectClient[] = []

afterEach(async () => {
  while (clients.length) clients.pop()!.dispose()
  while (servers.length) {
    const s = servers.pop()!
    await new Promise<void>((r) => s.close(() => r()))
  }
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe("pty-direct-client", () => {
  test("resolves socket path from ROVE_PTY_SOCKET_PATH and ROVE_HOME_DIR", () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-pty-path-"))
    dirs.push(dir)
    const explicit = join(dir, "custom.sock")
    expect(resolvePtyHostSocketPath({ ROVE_PTY_SOCKET_PATH: explicit })).toBe(explicit)
    expect(resolvePtyHostSocketPath({ ROVE_HOME_DIR: dir })).toBe(join(dir, ".rove", "pty.sock"))

    const epTarget = join(dir, "endpoint.sock")
    const pidFile = join(dir, "pty.pid")
    writeFileSync(pidFile, `${process.pid}\n`)
    writeFileSync(join(dir, "pty.endpoint"), `${epTarget}\n`)
    expect(resolvePtyHostSocketPath({ ROVE_PTY_PID_PATH: pidFile })).toBe(epTarget)
  })

  test("formats streamKeyOf consistently with rove-web", () => {
    expect(streamKeyOf("t1", "tab-1")).toBe("t1::tab-1")
    expect(streamKeyOf("t1", "tab-1", "leaf-1")).toBe("t1::tab-1")
    expect(streamKeyOf("t1", "tab-1", "leaf-2")).toBe("t1::tab-1::leaf-2")
  })

  test("separates control writes/resizes from per-surface stream sockets", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-pty-direct-"))
    dirs.push(dir)
    const sockPath = join(dir, "pty.sock")

    const sockets = new Set<Socket>()
    const seenBySocket = new Map<Socket, string[]>()
    const receivedWrites: Array<{ key: string; data: string }> = []
    const receivedResizes: Array<{ key: string; cols: number; rows: number }> = []
    let streamSocket: Socket | null = null

    const server = createServer((sock) => {
      sockets.add(sock)
      seenBySocket.set(sock, [])
      let buf = ""
      sock.setEncoding("utf8")
      sock.on("data", (chunk: string) => {
        buf += chunk
        for (;;) {
          const nl = buf.indexOf("\n")
          if (nl === -1) break
          const line = buf.slice(0, nl)
          buf = buf.slice(nl + 1)
          const msg = JSON.parse(line) as { id: string; name: string; payload?: Record<string, unknown> }
          seenBySocket.get(sock)!.push(msg.name)
          if (msg.name === "pty.list") {
            sock.write(
              `${JSON.stringify({
                type: "response",
                id: msg.id,
                ok: true,
                payload: { sessions: [{ key: "task1::tab-1", alive: true, cwd: dir }] },
              })}\n`,
            )
          } else if (msg.name === "pty.open") {
            streamSocket = sock
            sock.write(
              `${JSON.stringify({
                type: "response",
                id: msg.id,
                ok: true,
                payload: {
                  key: "task1::tab-1",
                  alive: true,
                  created: false,
                  cols: 80,
                  rows: 24,
                  replay: Buffer.from("REPLAY>").toString("base64"),
                },
              })}\n`,
            )
          } else if (msg.name === "pty.write") {
            receivedWrites.push({
              key: String(msg.payload?.key ?? ""),
              data: String(msg.payload?.data ?? ""),
            })
            sock.write(`${JSON.stringify({ type: "response", id: msg.id, ok: true, payload: {} })}\n`)
          } else if (msg.name === "pty.resize") {
            receivedResizes.push({
              key: String(msg.payload?.key ?? ""),
              cols: Number(msg.payload?.cols ?? 0),
              rows: Number(msg.payload?.rows ?? 0),
            })
            sock.write(`${JSON.stringify({ type: "response", id: msg.id, ok: true, payload: {} })}\n`)
          } else if (msg.name === "pty.detach") {
            sock.write(`${JSON.stringify({ type: "response", id: msg.id, ok: true, payload: {} })}\n`)
          }
        }
      })
    })
    await new Promise<void>((r) => server.listen(sockPath, r))
    servers.push(server)

    const prev = process.env.ROVE_PTY_SOCKET_PATH
    process.env.ROVE_PTY_SOCKET_PATH = sockPath
    try {
      const client = new PtyDirectClient()
      clients.push(client)

      const found = await client.findLiveSession("task1::tab-1")
      expect(found).toEqual({ key: "task1::tab-1", alive: true, cwd: dir })

      const chunks: string[] = []
      let exitCode: number | null | undefined
      const handle = await client.openStream("task1::tab-1", dir, 80, 24, {
        onData: (b64) => chunks.push(Buffer.from(b64, "base64").toString("utf8")),
        onExit: (code) => {
          exitCode = code
        },
        onClose: () => {},
      })
      expect(handle).not.toBeNull()
      expect(Buffer.from(handle!.openResult.replay, "base64").toString("utf8")).toBe("REPLAY>")

      client.write("task1::tab-1", "ls\r")
      client.resize("task1::tab-1", 120, 40)

      streamSocket!.write(
        `${JSON.stringify({
          type: "event",
          name: "pty.data",
          payload: { key: "task1::tab-1", data: Buffer.from("hello\n").toString("base64") },
        })}\n`,
      )
      streamSocket!.write(
        `${JSON.stringify({
          type: "event",
          name: "pty.exit",
          payload: { key: "task1::tab-1", code: 0 },
        })}\n`,
      )

      await new Promise((r) => setTimeout(r, 50))
      expect(chunks).toEqual(["hello\n"])
      expect(exitCode).toBe(0)
      expect(receivedWrites).toEqual([{ key: "task1::tab-1", data: "ls\r" }])
      expect(receivedResizes).toEqual([{ key: "task1::tab-1", cols: 120, rows: 40 }])

      expect(sockets.size).toBe(2)
      const streamOps = seenBySocket.get(streamSocket!) ?? []
      expect(streamOps).toContain("pty.open")
      expect(streamOps).not.toContain("pty.write")
      expect(streamOps).not.toContain("pty.resize")
      handle!.close()
    } finally {
      if (prev === undefined) Reflect.deleteProperty(process.env, "ROVE_PTY_SOCKET_PATH")
      else process.env.ROVE_PTY_SOCKET_PATH = prev
    }
  })

  test("delivers multi-line bursts cleanly via cursor framing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-pty-burst-"))
    dirs.push(dir)
    const sockPath = join(dir, "pty.sock")
    let streamSocket: Socket | null = null

    const server = createServer((sock) => {
      let buf = ""
      sock.setEncoding("utf8")
      sock.on("data", (chunk: string) => {
        buf += chunk
        for (;;) {
          const nl = buf.indexOf("\n")
          if (nl === -1) break
          const line = buf.slice(0, nl)
          buf = buf.slice(nl + 1)
          const msg = JSON.parse(line) as { id: string; name: string }
          if (msg.name === "pty.open") {
            streamSocket = sock
            sock.write(
              `${JSON.stringify({
                type: "response",
                id: msg.id,
                ok: true,
                payload: { key: "t::1", alive: true, created: false, cols: 80, rows: 24, replay: "" },
              })}\n`,
            )
          } else if (msg.name === "pty.detach") {
            sock.write(`${JSON.stringify({ type: "response", id: msg.id, ok: true, payload: {} })}\n`)
          }
        }
      })
    })
    await new Promise<void>((r) => server.listen(sockPath, r))
    servers.push(server)

    const prev = process.env.ROVE_PTY_SOCKET_PATH
    process.env.ROVE_PTY_SOCKET_PATH = sockPath
    try {
      const client = new PtyDirectClient()
      clients.push(client)
      const received: string[] = []
      const handle = await client.openStream("t::1", dir, 80, 24, {
        onData: (b64) => received.push(Buffer.from(b64, "base64").toString("utf8")),
        onExit: () => {},
        onClose: () => {},
      })
      expect(handle).not.toBeNull()
      const burst = Array.from(
        { length: 200 },
        (_, i) =>
          `${JSON.stringify({
            type: "event",
            name: "pty.data",
            payload: { key: "t::1", data: Buffer.from(`line-${i}\n`).toString("base64") },
          })}\n`,
      ).join("")
      streamSocket!.write(burst.slice(0, Math.floor(burst.length / 2)))
      streamSocket!.write(burst.slice(Math.floor(burst.length / 2)))
      await new Promise((r) => setTimeout(r, 50))
      expect(received).toHaveLength(200)
      expect(received[0]).toBe("line-0\n")
      expect(received[199]).toBe("line-199\n")
      handle!.close()
    } finally {
      if (prev === undefined) Reflect.deleteProperty(process.env, "ROVE_PTY_SOCKET_PATH")
      else process.env.ROVE_PTY_SOCKET_PATH = prev
    }
  })
})

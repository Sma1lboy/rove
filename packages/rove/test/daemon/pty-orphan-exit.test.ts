import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { type Socket, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { PTY_STOP_REFUSED } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { PtyChild, PtyDriver, PtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { type PtyHostServer, startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty/pty-server.ts"
import { isProcessAlive, stopDaemonProcess } from "@sma1lboy/rove-daemon/daemon/runtime/lifecycle.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

let dir: string
let socketPath: string
let pidPath: string
let freezeDir: string
let savedHome: string | undefined
const servers: PtyHostServer[] = []
const clients: RoveDaemonClient[] = []

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rove-pty-orphan-"))
  socketPath = join(dir, "pty.sock")
  pidPath = join(dir, "pty.pid")
  freezeDir = join(dir, "pty-sessions")
  savedHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = dir
})

afterEach(async () => {
  for (const client of clients.splice(0)) client.close()
  for (const server of servers.splice(0)) await server.close().catch(() => {})
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
  rmSync(dir, { recursive: true, force: true })
})

class IdleChild {
  static nextPid = -4000
  readonly pid = IdleChild.nextPid++
  private settle!: (exit: PtyExit) => void
  readonly exited = new Promise<PtyExit>((resolve) => {
    this.settle = resolve
  })
  write(): void {}
  resize(): void {}
  close(): void {}
  kill(signal: NodeJS.Signals): void {
    this.settle({ code: null, signal })
  }
}

const idleDriver: PtyDriver = () => new IdleChild() as unknown as PtyChild

async function bootHost(): Promise<PtyHostServer> {
  const server = await startPtyHostServer({
    socketPath,
    pidPath,
    freezeDir,
    driver: idleDriver,
    idleExitMs: 60_000,
    orphanCheckMs: 50,
    maxLifetimeMs: null,
  })
  servers.push(server)
  return server
}

async function connect(): Promise<RoveDaemonClient> {
  const client = new RoveDaemonClient(socketPath)
  await client.connect()
  clients.push(client)
  return client
}

async function stoppedWithin(ms: number): Promise<boolean> {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    const probe = new RoveDaemonClient(socketPath)
    try {
      await probe.connect()
      await probe.request("hello")
      probe.close()
    } catch {
      probe.close()
      return true
    }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return false
}

describe("pty host self-termination when its owner is gone", () => {
  it("exits when its pidfile is deleted, even holding live sessions", async () => {
    await bootHost()
    const client = await connect()
    await client.request("pty.open", { key: "fixture::tab-1", cwd: dir, command: ["/bin/zsh"] })
    const listed = await client.request<{ sessions: Array<{ alive: boolean }> }>("pty.list", {})
    expect(listed.sessions.filter((s) => s.alive)).toHaveLength(1)

    rmSync(pidPath, { force: true })

    expect(await stoppedWithin(3000)).toBe(true)
  })

  it("exits when a second host takes over its pidfile", async () => {
    await bootHost()
    const client = await connect()
    await client.request("pty.open", { key: "fixture::tab-1", cwd: dir, command: ["/bin/zsh"] })

    writeFileSync(pidPath, `${process.pid + 1}\n`, "utf8")

    expect(await stoppedWithin(3000)).toBe(true)
  })

  it("a close() during the host's own shutdown waits for that shutdown to finish", async () => {
    const server = await bootHost()
    const first = server.close()
    await server.close()
    expect(existsSync(socketPath)).toBe(false)
    expect(existsSync(pidPath)).toBe(false)
    await first
  })

  it("STAYS UP for an attached sandbox: pidfile still ours, sessions live", async () => {
    await bootHost()
    const client = await connect()
    await client.request("pty.open", { key: "sandbox::tab-1", cwd: dir, command: ["/bin/zsh"] })

    expect(await stoppedWithin(600)).toBe(false)
    const alive = await client.request<{ sessions: Array<{ alive: boolean }> }>("pty.list", {})
    expect(alive.sessions.filter((s) => s.alive)).toHaveLength(1)
  })

  it("honours a fixture lifetime ceiling, which production leaves unset", async () => {
    const server = await startPtyHostServer({
      socketPath,
      pidPath,
      freezeDir,
      driver: idleDriver,
      idleExitMs: 60_000,
      orphanCheckMs: 25,
      maxLifetimeMs: 1,
    })
    servers.push(server)
    const client = await connect()
    await client.request("pty.open", { key: "fixture::tab-1", cwd: dir, command: ["/bin/zsh"] })

    expect(await stoppedWithin(3000)).toBe(true)
  })
})

describe("stopDaemonProcess never erases a live host's address", () => {
  it("keeps the pidfile a live process claimed while the stop was in flight", async () => {
    const stallSocket = join(dir, "stall.sock")
    const accepted: Socket[] = []
    const { promise: firstAccept, resolve: onAccept } = Promise.withResolvers<void>()
    const stalled = createServer((socket) => {
      accepted.push(socket)
      onAccept()
    })
    await new Promise<void>((resolve) => stalled.listen(stallSocket, () => resolve()))
    writeFileSync(pidPath, "999999\n", "utf8")

    const claimant = spawn("sleep", ["30"], { stdio: "ignore" })
    try {
      const stopping = stopDaemonProcess(stallSocket, pidPath)
      await firstAccept
      writeFileSync(pidPath, `${claimant.pid}\n`, "utf8")
      const result = await stopping

      expect(result.method).toBe("absent")
      expect(existsSync(pidPath)).toBe(true)
      expect(readFileSync(pidPath, "utf8").trim()).toBe(String(claimant.pid))
    } finally {
      claimant.kill("SIGKILL")
      for (const socket of accepted) socket.destroy()
      await new Promise<void>((resolve) => stalled.close(() => resolve()))
    }
  }, 15_000)

  it("still clears a pidfile whose process is genuinely dead", async () => {
    writeFileSync(pidPath, "999999\n", "utf8")
    await stopDaemonProcess(join(dir, "absent.sock"), pidPath)
    expect(existsSync(pidPath)).toBe(false)
  })

  it("leaves a host that refuses the stop alone: no signal, address kept", async () => {
    const hostSocket = join(dir, "refusing.sock")
    const accepted: Socket[] = []
    const refusing = createServer((socket) => {
      accepted.push(socket)
      socket.on("data", (chunk) => {
        for (const line of chunk.toString().split("\n").filter(Boolean)) {
          const frame = JSON.parse(line) as { id: string }
          const error = { message: "pty host holds 2 live session(s)", name: PTY_STOP_REFUSED }
          socket.write(`${JSON.stringify({ type: "response", id: frame.id, name: "daemon.stop", error })}\n`)
        }
      })
    })
    const { promise: listening, resolve: onListening } = Promise.withResolvers<void>()
    refusing.listen(hostSocket, () => onListening())
    await listening
    const host = spawn("sleep", ["30"], { stdio: "ignore" })
    writeFileSync(pidPath, `${host.pid}\n`, "utf8")
    try {
      const result = await stopDaemonProcess(hostSocket, pidPath)

      expect(result).toEqual({ pid: host.pid, method: "refused" })
      expect(isProcessAlive(host.pid as number)).toBe(true)
      expect(existsSync(pidPath)).toBe(true)
      expect(existsSync(hostSocket)).toBe(true)
    } finally {
      host.kill("SIGKILL")
      for (const socket of accepted) socket.destroy()
      await new Promise<void>((resolve) => refusing.close(() => resolve()))
    }
  })
})

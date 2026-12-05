import { type ChildProcess, spawn } from "node:child_process"
import { once } from "node:events"
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { type Server, type Socket, connect, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client"
import { stopDaemonProcess } from "@sma1lboy/rove-daemon/daemon/lifecycle"
import { type PtyHostServer, startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty-server"
import {
  createSocketOwnershipGuard,
  listenOnUnixSocket,
  probeUnixSocket,
} from "@sma1lboy/rove-daemon/daemon/socket-guard"
import { afterEach, describe, expect, it } from "vitest"

const dirs: string[] = []
const rawServers: Server[] = []
const openSockets = new Set<Socket>()
const ptyServers: PtyHostServer[] = []
const clients: RoveDaemonClient[] = []
const children: ChildProcess[] = []
const packageRoot = fileURLToPath(new URL("../../", import.meta.url))

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

function makeReplyServer(reply: string): Server {
  const server = createServer((socket) => {
    openSockets.add(socket)
    socket.on("close", () => openSockets.delete(socket))
    socket.on("error", () => {})
    socket.end(reply)
  })
  rawServers.push(server)
  return server
}

function readSocketReply(socketPath: string, request?: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const socket = connect(socketPath)
    if (request !== undefined) socket.write(request)
    let data = ""
    socket.on("data", (chunk) => {
      data += chunk.toString("utf8")
    })
    socket.once("end", () => resolve(data))
    socket.once("error", (err) => {
      socket.destroy()
      reject(err)
    })
  })
}

function closeRawServer(server: Server): Promise<void> {
  return new Promise<void>((resolve) => {
    try {
      server.close(() => resolve())
    } catch {
      resolve()
    }
  })
}

afterEach(async () => {
  await Promise.all(
    children.splice(0).map(async (child) => {
      if (child.exitCode !== null || child.signalCode !== null) return
      const exited = once(child, "exit")
      child.kill("SIGKILL")
      await exited
    }),
  )
  for (const client of clients.splice(0)) client.close()
  for (const host of ptyServers.splice(0)) await host.close().catch(() => {})
  for (const socket of openSockets) socket.destroy()
  openSockets.clear()
  for (const server of rawServers.splice(0)) await closeRawServer(server)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe.skipIf(process.platform === "win32")("atomic unix socket takeover", () => {
  it("binds privately with 0o600, exposes atomically, leaves no temp files, and cleans up on release", async () => {
    const dir = makeTempDir("rove-atomic-normal-")
    const socketPath = join(dir, "daemon.sock")
    const pidPath = join(dir, "daemon.pid")
    const server = makeReplyServer("owner-1")
    const guard = createSocketOwnershipGuard({ socketPath, pidPath, watchMs: 0, onLost: () => {} })

    await listenOnUnixSocket(server, socketPath)
    await guard.arm(server)
    writeFileSync(pidPath, `${process.pid}\n`)

    expect(statSync(socketPath).mode & 0o777).toBe(0o600)
    expect(await readSocketReply(socketPath)).toBe("owner-1")
    expect(readdirSync(dir).sort()).toEqual(["daemon.pid", "daemon.sock"])

    await guard.release(server)
    expect(existsSync(socketPath)).toBe(false)
    expect(existsSync(pidPath)).toBe(false)
    expect(readdirSync(dir)).toEqual([])
  })

  it("atomically replaces a stale dead unix socket without leaving temp or lock files", async () => {
    const dir = makeTempDir("rove-atomic-stale-")
    const socketPath = join(dir, "daemon.sock")
    const dead = makeReplyServer("dead")
    await listenOnUnixSocket(dead, socketPath)
    await closeRawServer(dead)

    expect(existsSync(socketPath)).toBe(true)
    expect(await probeUnixSocket(socketPath)).toEqual({ state: "stale", code: "ECONNREFUSED" })
    const staleIno = statSync(socketPath).ino

    const replacement = makeReplyServer("live-replacement")
    await listenOnUnixSocket(replacement, socketPath)

    expect(statSync(socketPath).ino).not.toBe(staleIno)
    expect(statSync(socketPath).mode & 0o777).toBe(0o600)
    expect(await readSocketReply(socketPath)).toBe("live-replacement")
    expect(readdirSync(dir)).toEqual(["daemon.sock"])
  })

  it("refuses to overwrite a live holder, keeps the incumbent serving, and removes its own temp socket", async () => {
    const dir = makeTempDir("rove-atomic-live-")
    const socketPath = join(dir, "daemon.sock")
    const incumbent = makeReplyServer("incumbent")
    await listenOnUnixSocket(incumbent, socketPath)
    const incumbentIno = statSync(socketPath).ino

    const challenger = makeReplyServer("challenger")
    await expect(listenOnUnixSocket(challenger, socketPath)).rejects.toMatchObject({ code: "EADDRINUSE" })

    expect(statSync(socketPath).ino).toBe(incumbentIno)
    expect(await readSocketReply(socketPath)).toBe("incumbent")
    expect(readdirSync(dir)).toEqual(["daemon.sock"])
  })

  it.skipIf(process.getuid?.() === 0)(
    "refuses to replace an unreadable socket that fails probe with EACCES",
    async () => {
      const dir = makeTempDir("rove-atomic-eperm-")
      const socketPath = join(dir, "daemon.sock")
      const dead = makeReplyServer("dead")
      await listenOnUnixSocket(dead, socketPath)
      await closeRawServer(dead)
      chmodSync(socketPath, 0o000)

      try {
        const probed = await probeUnixSocket(socketPath)
        expect(probed.state).toBe("busy")
        const challenger = makeReplyServer("challenger")
        await expect(listenOnUnixSocket(challenger, socketPath)).rejects.toMatchObject({ code: "EADDRINUSE" })
        expect(readdirSync(dir)).toEqual(["daemon.sock"])
      } finally {
        chmodSync(socketPath, 0o600)
      }
    },
  )

  it("preserves a new owner's socket and pidfile when ownership changes mid-release", async () => {
    const dir = makeTempDir("rove-atomic-handover-")
    const socketPath = join(dir, "daemon.sock")
    const pidPath = join(dir, "daemon.pid")

    const oldServer = makeReplyServer("old-owner")
    const oldGuard = createSocketOwnershipGuard({ socketPath, pidPath, watchMs: 0, onLost: () => {} })
    await listenOnUnixSocket(oldServer, socketPath)
    await oldGuard.arm(oldServer)
    writeFileSync(pidPath, `${process.pid}\n`)

    const newServer = makeReplyServer("new-owner")
    const originalClose = oldServer.close.bind(oldServer)
    oldServer.close = ((cb?: (err?: Error) => void) => {
      oldServer.close = originalClose
      return originalClose(() => {
        void listenOnUnixSocket(newServer, socketPath).then(() => {
          writeFileSync(pidPath, "987654\n")
          cb?.()
        })
      })
    }) as Server["close"]

    await oldGuard.release(oldServer)

    expect(existsSync(socketPath)).toBe(true)
    expect(readFileSync(pidPath, "utf8").trim()).toBe("987654")
    expect(await readSocketReply(socketPath)).toBe("new-owner")
    expect(readdirSync(dir).sort()).toEqual(["daemon.pid", "daemon.sock"])
  })

  it("admits strictly one winner when two starters race on an absent socket", async () => {
    const dir = makeTempDir("rove-atomic-race-new-")
    const socketPath = join(dir, "daemon.sock")
    const s1 = makeReplyServer("winner-1")
    const s2 = makeReplyServer("winner-2")

    const results = await Promise.allSettled([listenOnUnixSocket(s1, socketPath), listenOnUnixSocket(s2, socketPath)])
    const fulfilled = results.filter((r) => r.status === "fulfilled")
    const rejected = results.filter((r) => r.status === "rejected")

    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: "EADDRINUSE" })
    const expectedReply = results[0]?.status === "fulfilled" ? "winner-1" : "winner-2"
    expect(await readSocketReply(socketPath)).toBe(expectedReply)
    expect(readdirSync(dir)).toEqual(["daemon.sock"])
  })

  it("admits strictly one winner when two starters race to replace a stale dead socket", async () => {
    const dir = makeTempDir("rove-atomic-race-stale-")
    const socketPath = join(dir, "daemon.sock")
    const dead = makeReplyServer("dead")
    await listenOnUnixSocket(dead, socketPath)
    await closeRawServer(dead)

    const s1 = makeReplyServer("winner-1")
    const s2 = makeReplyServer("winner-2")
    const results = await Promise.allSettled([listenOnUnixSocket(s1, socketPath), listenOnUnixSocket(s2, socketPath)])
    const fulfilled = results.filter((r) => r.status === "fulfilled")
    const rejected = results.filter((r) => r.status === "rejected")

    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: "EADDRINUSE" })
    const expectedReply = results[0]?.status === "fulfilled" ? "winner-1" : "winner-2"
    expect(await readSocketReply(socketPath)).toBe(expectedReply)
    expect(readdirSync(dir)).toEqual(["daemon.sock"])
  })

  it("admits strictly one winner when two separate processes race to replace a stale socket", async () => {
    const dir = makeTempDir("rove-atomic-proc-race-")
    const socketPath = join(dir, "daemon.sock")
    const dead = makeReplyServer("dead")
    await listenOnUnixSocket(dead, socketPath)
    await closeRawServer(dead)

    const script = [
      'import { createServer } from "node:net"',
      'import { listenOnUnixSocket } from "@sma1lboy/rove-daemon/daemon/socket-guard"',
      "const label = process.argv[1]",
      "const socketPath = process.argv[2]",
      'const server = createServer((s) => s.once("data", () => s.end(label)))',
      "try {",
      "  await listenOnUnixSocket(server, socketPath)",
      '  console.log("won:" + label)',
      "  await new Promise(() => {})",
      "} catch (err) {",
      '  console.log("lost:" + (err?.code ?? "ERR"))',
      "  process.exit(0)",
      "}",
    ].join("\n")

    const launch = (label: string) => {
      const child = spawn(process.env.ROVE_TEST_BUN ?? "bun", ["-e", script, label, socketPath], {
        cwd: packageRoot,
        stdio: ["ignore", "pipe", "pipe"],
      })
      children.push(child)
      return new Promise<string>((resolve, reject) => {
        let out = ""
        child.stdout?.on("data", (chunk) => {
          out += chunk.toString("utf8")
          if (out.includes("\n")) resolve(out.trim())
        })
        child.once("error", reject)
        child.once("exit", () => {
          if (!out.includes("\n")) reject(new Error(`child ${label} exited early: ${out}`))
        })
      })
    }

    const verdicts = await Promise.all([launch("proc-1"), launch("proc-2")])
    const winners = verdicts.filter((v) => v.startsWith("won:"))
    const losers = verdicts.filter((v) => v === "lost:EADDRINUSE")

    expect(winners).toHaveLength(1)
    expect(losers).toHaveLength(1)
    expect(await readSocketReply(socketPath, "who\n")).toBe(winners[0]?.slice(4))
    expect(readdirSync(dir)).toEqual(["daemon.sock"])
  }, 15_000)

  it("protects PTY host sockets against stale leftovers, concurrent starts, and superseded close", async () => {
    const dir = makeTempDir("rove-atomic-pty-")
    const savedHome = process.env.ROVE_HOME_DIR
    process.env.ROVE_HOME_DIR = dir
    const socketPath = join(dir, "pty.sock")
    const pidPath = join(dir, "pty.pid")
    const freezeDir = join(dir, "freeze")

    try {
      const stale = makeReplyServer("stale")
      await listenOnUnixSocket(stale, socketPath)
      await closeRawServer(stale)

      const race = await Promise.allSettled([
        startPtyHostServer({
          socketPath,
          pidPath,
          freezeDir,
          idleExitMs: 60_000,
          orphanCheckMs: 60_000,
          socketWatchMs: 0,
        }),
        startPtyHostServer({
          socketPath,
          pidPath,
          freezeDir,
          idleExitMs: 60_000,
          orphanCheckMs: 60_000,
          socketWatchMs: 0,
        }),
      ])
      const winners = race.filter((r): r is PromiseFulfilledResult<PtyHostServer> => r.status === "fulfilled")
      const losers = race.filter((r): r is PromiseRejectedResult => r.status === "rejected")
      expect(winners).toHaveLength(1)
      expect(losers).toHaveLength(1)
      expect(losers[0]?.reason).toMatchObject({ code: "EADDRINUSE" })

      const host = winners[0]?.value as PtyHostServer
      ptyServers.push(host)
      const client = new RoveDaemonClient(socketPath)
      clients.push(client)
      await expect(client.request<{ sessions: unknown[] }>("pty.list")).resolves.toMatchObject({ sessions: [] })

      const replacement = makeReplyServer("new-pty")
      const tempTakeover = join(dir, "takeover.sock")
      await listenOnUnixSocket(replacement, tempTakeover)
      const { renameSync } = await import("node:fs")
      renameSync(tempTakeover, socketPath)
      writeFileSync(pidPath, "777777\n")

      await host.close()
      expect(existsSync(socketPath)).toBe(true)
      expect(readFileSync(pidPath, "utf8").trim()).toBe("777777")
      expect(await readSocketReply(socketPath)).toBe("new-pty")
    } finally {
      if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
      else process.env.ROVE_HOME_DIR = savedHome
    }
  })

  it("stopDaemonProcess leaves a live socket untouched when no pidfile exists", async () => {
    const dir = makeTempDir("rove-atomic-stop-")
    const socketPath = join(dir, "daemon.sock")
    const pidPath = join(dir, "daemon.pid")
    const live = makeReplyServer("still-live")
    await listenOnUnixSocket(live, socketPath)

    await stopDaemonProcess(socketPath, pidPath)

    expect(existsSync(socketPath)).toBe(true)
    expect(await readSocketReply(socketPath)).toBe("still-live")
  })
})

function makeFakeServer(): { readonly server: Server; readonly listened: string[]; closed: () => number } {
  const listened: string[] = []
  let closedCount = 0
  const server = {
    once: () => server,
    removeListener: () => server,
    listen: (path: string, cb: () => void) => {
      listened.push(path)
      cb()
    },
    close: (cb: () => void) => {
      closedCount += 1
      cb()
    },
    unref: () => {},
  } as unknown as Server
  return { server, listened, closed: () => closedCount }
}

async function withPlatform<T>(platform: NodeJS.Platform, fn: () => Promise<T>): Promise<T> {
  const realPlatform = Object.getOwnPropertyDescriptor(process, "platform") as PropertyDescriptor
  Object.defineProperty(process, "platform", { ...realPlatform, value: platform })
  try {
    return await fn()
  } finally {
    Object.defineProperty(process, "platform", realPlatform)
  }
}

describe("windows direct bind branch", () => {
  it("listens directly on a named pipe path without POSIX atomic staging", async () => {
    const pipePath = "\\\\.\\pipe\\rove-atomic-unit-test"
    const fake = makeFakeServer()

    await listenOnUnixSocket(fake.server, pipePath)
    expect(fake.listened).toEqual([pipePath])

    const dir = makeTempDir("rove-win-pipe-")
    const pidPath = join(dir, "pty.pid")
    writeFileSync(pidPath, `${process.pid}\n`)
    const guard = createSocketOwnershipGuard({ socketPath: pipePath, pidPath, watchMs: 0, onLost: () => {} })
    await guard.arm(fake.server)
    await guard.release(fake.server)

    expect(fake.closed()).toBe(1)
    expect(existsSync(pidPath)).toBe(false)
  })

  it("listens directly at a filesystem socket path on win32 without temp staging or stat", async () => {
    const dir = makeTempDir("rove-win-sock-")
    const socketPath = join(dir, "daemon.sock")
    const fake = makeFakeServer()

    await withPlatform("win32", () => listenOnUnixSocket(fake.server, socketPath))

    expect(fake.listened).toEqual([socketPath])
    expect(fake.closed()).toBe(0)
    expect(readdirSync(dir)).toEqual([])
  })

  it("unlinks a stale socket and rejects a live listener on win32 without temp staging or stat", async () => {
    const dir = makeTempDir("rove-win-stale-")
    const socketPath = join(dir, "daemon.sock")

    writeFileSync(socketPath, "")
    const fake = makeFakeServer()
    await withPlatform("win32", () => listenOnUnixSocket(fake.server, socketPath))

    expect(fake.listened).toEqual([socketPath])
    expect(fake.closed()).toBe(0)
    expect(existsSync(socketPath)).toBe(false)
    expect(readdirSync(dir)).toEqual([])

    const dead = makeReplyServer("dead")
    await listenOnUnixSocket(dead, socketPath)
    await closeRawServer(dead)
    expect(readdirSync(dir)).toEqual(["daemon.sock"])

    const rebound = makeReplyServer("win-rebound")
    const challenger = makeReplyServer("win-challenger")
    await withPlatform("win32", async () => {
      await listenOnUnixSocket(rebound, socketPath)
      await expect(listenOnUnixSocket(challenger, socketPath)).rejects.toMatchObject({ code: "EADDRINUSE" })
    })

    expect(await readSocketReply(socketPath)).toBe("win-rebound")
    expect(readdirSync(dir)).toEqual(["daemon.sock"])
  })

  it.runIf(process.platform === "win32")(
    "binds a real AF_UNIX socket file, replaces a stale socket, and rejects a live listener on Windows",
    async () => {
      const dir = makeTempDir("rove-win-afunix-")
      const socketPath = join(dir, "daemon.sock")
      const first = makeReplyServer("win-first")

      await listenOnUnixSocket(first, socketPath)
      expect(await readSocketReply(socketPath)).toBe("win-first")
      expect(readdirSync(dir)).toEqual(["daemon.sock"])

      const challenger = makeReplyServer("win-challenger")
      await expect(listenOnUnixSocket(challenger, socketPath)).rejects.toMatchObject({ code: "EADDRINUSE" })
      expect(await readSocketReply(socketPath)).toBe("win-first")

      await closeRawServer(first)
      const second = makeReplyServer("win-second")
      await listenOnUnixSocket(second, socketPath)

      expect(await readSocketReply(socketPath)).toBe("win-second")
      expect(readdirSync(dir)).toEqual(["daemon.sock"])
    },
  )
})

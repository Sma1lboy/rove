import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, rmSync, unlinkSync, utimesSync, writeFileSync } from "node:fs"
import { type Server, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  ensureDaemonReachable,
  isStaleInstallError,
  isUnresponsiveDaemonError,
  probeDaemonSocket,
  resolveRoveSpawn,
  testDaemonResponds,
  tryAcquireSpawnLock,
} from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { isProcessAlive, stopDaemonProcess } from "@sma1lboy/rove-daemon/daemon/runtime/lifecycle.ts"
import { afterEach, describe, expect, it } from "vitest"

const SOCK_DIR = process.platform === "darwin" ? "/tmp" : tmpdir()
const SHORT_WAITS = { helloMs: 500, busyGraceMs: 2_000, lockWaitMs: 2_000 }
const servers: Server[] = []
const openSockets = new Set<import("node:net").Socket>()
type EventedServer = Server & { once(event: "error", listener: (err: Error) => void): void }

describe("resolveRoveSpawn", () => {
  it("re-enters through the active public wrapper in source mode", () => {
    expect(resolveRoveSpawn(["daemon", "start"], { ROVE_INVOKED_AS: "rove" })).toEqual([
      process.execPath,
      expect.stringMatching(/\/cli\/rove\.ts$/),
      "daemon",
      "start",
    ])
  })

  it("throws an identifiable StaleInstallError when its own install is gone", () => {
    const gone = "/opt/homebrew/lib/node_modules/@sma1lboy/rove/dist/client/daemon-process.js"
    let thrown: unknown
    try {
      resolveRoveSpawn(["daemon", "start"], { ROVE_INVOKED_AS: "rove" }, gone)
    } catch (err) {
      thrown = err
    }
    expect(isStaleInstallError(thrown)).toBe(true)
    expect((thrown as Error).message).toContain("npm install -g @sma1lboy/rove")
  })

  it("does not mistake an intact install for a stale one", () => {
    expect(isStaleInstallError(new Error("daemon did not start"))).toBe(false)
    expect(isStaleInstallError(undefined)).toBe(false)
  })
})

function listenAt(path: string, handler?: (sock: import("node:net").Socket) => void): Promise<string> {
  try {
    unlinkSync(path)
  } catch {}
  const server = createServer((sock) => {
    openSockets.add(sock)
    sock.on("close", () => openSockets.delete(sock))
    handler?.(sock)
  })
  servers.push(server)
  return new Promise((resolve, reject) => {
    ;(server as EventedServer).once("error", reject)
    server.listen(path, () => resolve(path))
  })
}

function listen(handler?: (sock: import("node:net").Socket) => void): Promise<string> {
  return listenAt(join(SOCK_DIR, `rove-dpr-${process.pid}-${servers.length}.sock`), handler)
}

function helloResponder(
  sock: import("node:net").Socket,
  reply: Record<string, unknown> = { payload: { protocolVersion: 2 } },
  afterReply?: () => void,
): void {
  sock.on("data", (chunk) => {
    for (const line of chunk.toString().split("\n").filter(Boolean)) {
      const frame = JSON.parse(line) as { id: string; name: string }
      if (frame.name === "hello") {
        sock.write(`${JSON.stringify({ type: "response", id: frame.id, ...reply })}\n`, afterReply)
      }
    }
  })
}

afterEach(async () => {
  for (const sock of openSockets) sock.destroy()
  openSockets.clear()
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((r) => s.close(() => r()))))
})

describe("testDaemonResponds", () => {
  it("is true when the daemon answers hello", async () => {
    const path = await listen(helloResponder)
    expect(await testDaemonResponds(path, 1000)).toBe(true)
  })

  it("is false for a wedged daemon — accepts the socket but never replies", async () => {
    const path = await listen(() => {})
    expect(await testDaemonResponds(path, 300)).toBe(false)
  })

  it("reports a connection dropped mid-hello as absent, not alive", async () => {
    const path = await listen((sock) => {
      sock.once("data", () => sock.destroy())
    })
    expect(await probeDaemonSocket(path, 1000)).toBe("absent")
  })

  it("reports a daemon that broadcasts daemon.stopping then drops as absent", async () => {
    const path = await listen((sock) => {
      sock.on("data", () => {
        sock.write(`${JSON.stringify({ type: "event", name: "daemon.stopping", payload: {} })}\n`, () => sock.destroy())
      })
    })
    expect(await probeDaemonSocket(path, 1000)).toBe("absent")
  })

  it("still counts a version-mismatch error reply as alive", async () => {
    const path = await listen((sock) =>
      helloResponder(sock, {
        error: { name: "Error", message: "daemon is protocol v9; this client is v2. Upgrade Rove." },
      }),
    )
    expect(await probeDaemonSocket(path, 1000)).toBe("alive")
  })

  it("counts a reply followed by a drop as alive", async () => {
    const path = await listen((sock) => helloResponder(sock, undefined, () => sock.destroy()))
    expect(await probeDaemonSocket(path, 1000)).toBe("alive")
  })

  it("is false when no daemon is listening", async () => {
    expect(await testDaemonResponds(join(SOCK_DIR, `rove-dpr-absent-${process.pid}.sock`), 300)).toBe(false)
  })
})

describe("tryAcquireSpawnLock", () => {
  it("acquires on a fresh home whose .rove dir does not exist yet", () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-spawn-lock-"))
    try {
      const lock = join(dir, "does-not-exist-yet", ".rove", "daemon.pid.spawn-lock")
      expect(tryAcquireSpawnLock(lock)).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("second acquire loses while the lock is fresh", () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-spawn-lock-"))
    try {
      const lock = join(dir, "daemon.pid.spawn-lock")
      expect(tryAcquireSpawnLock(lock)).toBe(true)
      expect(tryAcquireSpawnLock(lock)).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("reclaims a stale lock left by a crashed spawner", () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-spawn-lock-"))
    try {
      const lock = join(dir, "daemon.pid.spawn-lock")
      expect(tryAcquireSpawnLock(lock)).toBe(true)
      const past = new Date(Date.now() - 60_000)
      utimesSync(lock, past, past)
      expect(tryAcquireSpawnLock(lock)).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

function overrideRoveEnv(vars: Record<string, string | undefined>): () => void {
  const saved: [string, string | undefined][] = []
  for (const [suffix, value] of Object.entries(vars)) {
    const name = `ROVE_${suffix}`
    saved.push([name, process.env[name]])
    if (value === undefined) Reflect.deleteProperty(process.env, name)
    else process.env[name] = value
  }
  return () => {
    for (const [name, value] of saved) {
      if (value === undefined) Reflect.deleteProperty(process.env, name)
      else process.env[name] = value
    }
  }
}

describe("ensureDaemonReachable under a held spawn lock", () => {
  it("waits for the winner's daemon instead of stacking a second stop+spawn", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-spawn-wait-"))
    const socketPath = join(SOCK_DIR, `rove-dpr-wait-${process.pid}.sock`)
    const restoreEnv = overrideRoveEnv({
      DAEMON_SOCKET_PATH: socketPath,
      DAEMON_PID_PATH: join(dir, "daemon.pid"),
      HOME_DIR: dir,
    })
    const lock = join(dir, "daemon.pid.spawn-lock")
    writeFileSync(lock, "")
    try {
      const timer = setTimeout(() => {
        void listenAt(socketPath, helloResponder)
      }, 300)
      const resolved = await ensureDaemonReachable()
      clearTimeout(timer)
      expect(resolved).toBe(socketPath)
      expect(existsSync(lock)).toBe(true)
    } finally {
      restoreEnv()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("reports a live daemon that never answers as unresponsive, like the lock holder does", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-spawn-wait-mute-"))
    const socketPath = join(SOCK_DIR, `rove-dpr-wait-mute-${process.pid}.sock`)
    const pidPath = join(dir, "daemon.pid")
    const restoreEnv = overrideRoveEnv({ DAEMON_SOCKET_PATH: socketPath, DAEMON_PID_PATH: pidPath, HOME_DIR: dir })
    const daemon = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", "daemon", "start"], {
      stdio: "ignore",
    })
    await listenAt(socketPath)
    writeFileSync(pidPath, String(daemon.pid))
    writeFileSync(join(dir, "daemon.pid.spawn-lock"), "")
    try {
      const err = await ensureDaemonReachable(() => ["true"], "autospawn", SHORT_WAITS).then(
        () => undefined,
        (e: unknown) => e,
      )
      expect(isUnresponsiveDaemonError(err)).toBe(true)
    } finally {
      daemon.kill("SIGKILL")
      restoreEnv()
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})

function busyThenHealthy(silentConnections: number, seen: string[]) {
  let connections = 0
  return (sock: import("node:net").Socket): void => {
    connections += 1
    const answering = connections > silentConnections
    sock.on("data", (chunk) => {
      for (const line of chunk.toString().split("\n").filter(Boolean)) {
        const frame = JSON.parse(line) as { id: string; name: string }
        seen.push(frame.name)
        if (answering && frame.name === "hello") {
          sock.write(`${JSON.stringify({ type: "response", id: frame.id, payload: { protocolVersion: 2 } })}\n`)
        }
      }
    })
  }
}

describe("ensureDaemonReachable when the daemon is busy, not dead", () => {
  it("waits out a live-but-slow daemon instead of stopping it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-busy-daemon-"))
    const socketPath = join(SOCK_DIR, `rove-dpr-busy-${process.pid}.sock`)
    const pidPath = join(dir, "daemon.pid")
    const restoreEnv = overrideRoveEnv({
      DAEMON_SOCKET_PATH: socketPath,
      DAEMON_PID_PATH: pidPath,
      HOME_DIR: dir,
      TASK_ID: undefined,
      TAB_ID: undefined,
    })

    const busyDaemon = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", "daemon", "start"], {
      stdio: "ignore",
    })
    const busyPid = busyDaemon.pid

    const seen: string[] = []
    await listenAt(socketPath, busyThenHealthy(2, seen))

    try {
      expect(busyPid).toBeGreaterThan(0)
      writeFileSync(pidPath, String(busyPid))

      const outcome = await ensureDaemonReachable(undefined, "autospawn", { helloMs: SHORT_WAITS.helloMs }).then(
        (value) => ({ value, error: undefined }),
        (error: unknown) => ({ value: undefined, error }),
      )

      expect(seen).not.toContain("daemon.stop")
      expect(isProcessAlive(busyPid as number)).toBe(true)
      expect(existsSync(pidPath)).toBe(true)

      expect(outcome.error).toBeUndefined()
      expect(outcome.value).toBe(socketPath)
    } finally {
      busyDaemon.kill("SIGKILL")
      restoreEnv()
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30_000)
})

describe("ensureDaemonReachable inside an engine session", () => {
  async function reach(name: string, handler: (sock: import("node:net").Socket) => void, busyGraceMs: number) {
    const dir = mkdtempSync(join(tmpdir(), `rove-session-${name}-`))
    const socketPath = join(SOCK_DIR, `rove-dpr-${name}-${process.pid}.sock`)
    const spawned = join(dir, "spawned")
    const restoreEnv = overrideRoveEnv({
      DAEMON_SOCKET_PATH: socketPath,
      DAEMON_PID_PATH: join(dir, "daemon.pid"),
      HOME_DIR: dir,
      TASK_ID: "01SESSION",
      TAB_ID: "tab-1",
    })
    await listenAt(socketPath, handler)
    try {
      const outcome = await ensureDaemonReachable(() => ["/bin/sh", "-c", `echo x > ${spawned}`], "autospawn", {
        helloMs: 200,
        busyGraceMs,
      }).then(
        (value) => (value === socketPath ? "reached" : value),
        (err: unknown) => String(err),
      )
      return { outcome, spawned: existsSync(spawned) }
    } finally {
      restoreEnv()
      rmSync(dir, { recursive: true, force: true })
    }
  }

  it("waits for a daemon that is slow for a moment, asking nothing but hello", async () => {
    const seen: string[] = []
    expect(await reach("slow", busyThenHealthy(3, seen), 10_000)).toEqual({ outcome: "reached", spawned: false })
    expect(new Set(seen)).toEqual(new Set(["hello"]))
  })

  it("waits through a daemon that stops answering, goes away and comes back", async () => {
    let connections = 0
    const restarting = (sock: import("node:net").Socket): void => {
      connections += 1
      if (connections === 2) sock.once("data", () => sock.destroy())
      else if (connections > 2) helloResponder(sock)
    }
    expect(await reach("restart", restarting, 10_000)).toEqual({ outcome: "reached", spawned: false })
  })

  it("gives up on one that never answers and leaves it alone", async () => {
    const seen: string[] = []
    const { outcome, spawned } = await reach("mute", busyThenHealthy(Number.POSITIVE_INFINITY, seen), 500)
    expect(outcome).toContain("not restarting it from inside an engine session")
    expect(spawned).toBe(false)
    expect(seen.length).toBeGreaterThan(1)
    expect(new Set(seen)).toEqual(new Set(["hello"]))
  })
})

describe("ensureDaemonReachable when a live daemon never answers", () => {
  it("leaves it running when two installs' clients take turns, instead of each replacing it with its own", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-mute-daemon-"))
    const socketPath = join(SOCK_DIR, `rove-dpr-mute-${process.pid}.sock`)
    const pidPath = join(dir, "daemon.pid")
    const restoreEnv = overrideRoveEnv({
      DAEMON_SOCKET_PATH: socketPath,
      DAEMON_PID_PATH: pidPath,
      HOME_DIR: dir,
      TASK_ID: undefined,
      TAB_ID: undefined,
    })
    const daemon = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", "daemon", "start"], {
      stdio: "ignore",
    })
    const daemonPid = daemon.pid as number
    const seen: string[] = []
    await listenAt(socketPath, busyThenHealthy(Number.POSITIVE_INFINITY, seen))
    try {
      writeFileSync(pidPath, String(daemonPid))
      const spawnedBy = join(dir, "spawned-by")
      for (const install of ["global", "source"]) {
        const err = await ensureDaemonReachable(
          () => ["/bin/sh", "-c", `echo ${install} >> ${spawnedBy}`],
          "autospawn",
          SHORT_WAITS,
        ).then(
          () => undefined,
          (e: unknown) => e,
        )
        expect(String(err)).toContain("not replacing a live daemon")
      }
      expect(existsSync(spawnedBy)).toBe(false)
      expect(seen).not.toContain("daemon.stop")
      expect(isProcessAlive(daemonPid)).toBe(true)
      expect(existsSync(`${pidPath}.spawn-lock`)).toBe(false)
    } finally {
      daemon.kill("SIGKILL")
      restoreEnv()
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})

describe("ensureDaemonReachable on a stale install", () => {
  it("destroys nothing — it cannot replace what it would kill", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-stale-install-"))
    const socketPath = join(SOCK_DIR, `rove-dpr-stale-${process.pid}.sock`)
    const pidPath = join(dir, "daemon.pid")
    const restoreEnv = overrideRoveEnv({
      DAEMON_SOCKET_PATH: socketPath,
      DAEMON_PID_PATH: pidPath,
      HOME_DIR: dir,
      TASK_ID: undefined,
      TAB_ID: undefined,
    })

    const daemon = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", "daemon", "start"], {
      stdio: "ignore",
    })
    const daemonPid = daemon.pid as number
    const seen: string[] = []
    await listenAt(socketPath, busyThenHealthy(Number.POSITIVE_INFINITY, seen))

    const staleDir = join(dir, "gone", "node_modules", "@sma1lboy", "rove", "dist", "client")
    const resolveSpawn = (): string[] => {
      resolveRoveSpawn([], { ROVE_INVOKED_AS: "rove" }, join(staleDir, "daemon-process.js"))
      throw new Error("unreachable: the resolver was supposed to reject a missing install")
    }

    try {
      writeFileSync(pidPath, String(daemonPid))
      const err = await ensureDaemonReachable(resolveSpawn, "autospawn", SHORT_WAITS).then(
        () => undefined,
        (e: unknown) => e,
      )

      expect(isStaleInstallError(err)).toBe(true)
      expect(seen).not.toContain("daemon.stop")
      expect(isProcessAlive(daemonPid)).toBe(true)
      expect(existsSync(pidPath)).toBe(true)
      expect(existsSync(`${pidPath}.spawn-lock`)).toBe(false)
    } finally {
      daemon.kill("SIGKILL")
      restoreEnv()
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30_000)
})

describe("stopDaemonProcess with ROVE_HOME_DIR set and an inherited socket path", () => {
  it.each([
    ["another home", "/Users/someone-else", ["hello"]],
    ["its own home", null, ["hello", "daemon.stop"]],
  ])("asks the daemon at the socket for %s and stops it only if it serves this home", async (_, served, expected) => {
    const dir = mkdtempSync(join(tmpdir(), "rove-foreign-home-"))
    const socketPath = join(SOCK_DIR, `rove-dpr-foreign-${process.pid}.sock`)
    const restoreEnv = overrideRoveEnv({ DAEMON_SOCKET_PATH: socketPath, HOME_DIR: dir })
    const seen: string[] = []
    await listenAt(socketPath, (sock) => {
      sock.on("data", (chunk) => {
        for (const line of chunk.toString().split("\n").filter(Boolean)) {
          const frame = JSON.parse(line) as { id: string; name: string }
          seen.push(frame.name)
          const payload = frame.name === "hello" ? { protocolVersion: 2, homeDir: served ?? dir } : {}
          sock.write(`${JSON.stringify({ type: "response", id: frame.id, payload })}\n`)
        }
      })
    })
    try {
      const result = await stopDaemonProcess(socketPath, join(dir, "daemon.pid"))
      expect(seen).toEqual(expected)
      expect(result.method).toBe(served ? "refused" : "absent")
      expect(existsSync(socketPath)).toBe(true)
    } finally {
      restoreEnv()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

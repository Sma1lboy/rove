import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ensureDaemonReachable, tryAcquireSpawnLock } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { restartDaemon, systemdUnitOf } from "@sma1lboy/rove-daemon/client/daemon-restart.ts"
import { afterEach, describe, expect, it, vi } from "vitest"

describe("a listener with no verifiable process", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("does not start a replacement when stop was acknowledged but the old listener remains", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-stop-"))
    const path = process.platform === "win32" ? `\\\\.\\pipe\\rove-stop-${process.pid}` : join(dir, "d.sock")
    const lockPath = join(dir, "daemon.pid.spawn-lock")
    vi.stubEnv("ROVE_HOME_DIR", dir)
    vi.stubEnv("ROVE_DAEMON_SOCKET_PATH", path)
    vi.stubEnv("ROVE_DAEMON_PID_PATH", join(dir, "daemon.pid"))
    const spawn = vi.fn()
    const seen: string[] = []
    const server = createServer((socket) => {
      socket.on("data", (chunk) => {
        const { id, name } = JSON.parse(chunk.toString())
        seen.push(name)
        socket.write(`${JSON.stringify({ type: "response", id, payload: { homeDir: dir } })}\n`)
      })
    })
    await new Promise<void>((resolve, reject) => server.once("error", reject).listen(path, resolve))
    try {
      await expect(restartDaemon({ lockPath, spawn, responds: async () => true })).rejects.toThrow("cannot verify")
      expect(seen).toEqual(["hello", "hello", "daemon.stop"])
      expect(spawn).not.toHaveBeenCalled()
      expect(existsSync(lockPath)).toBe(false)
    } finally {
      server.close()
    }
  }, 15_000)

  it.each(["winner", "waiter"])("keeps the spawn lock %s from replacing a silent listener", async (role) => {
    const dir = mkdtempSync(join(tmpdir(), "rove-mute-"))
    const path = process.platform === "win32" ? `\\\\.\\pipe\\rove-mute-${process.pid}-${role}` : join(dir, "d.sock")
    const lock = join(dir, "daemon.pid.spawn-lock")
    vi.stubEnv("ROVE_HOME_DIR", dir)
    vi.stubEnv("ROVE_DAEMON_SOCKET_PATH", path)
    vi.stubEnv("ROVE_DAEMON_PID_PATH", join(dir, "daemon.pid"))
    if (role === "waiter") writeFileSync(lock, "")
    const seen: string[] = []
    const server = createServer((socket) => {
      socket.on("data", (chunk) => seen.push(JSON.parse(chunk.toString()).name))
    })
    await new Promise<void>((resolve, reject) => server.once("error", reject).listen(path, resolve))
    try {
      await expect(
        ensureDaemonReachable(() => ["unused"], "autospawn", { helloMs: 100, busyGraceMs: 0, lockWaitMs: 150 }),
      ).rejects.toMatchObject({ name: "UnresponsiveDaemonError" })
      expect(new Set(seen)).toEqual(new Set(["hello"]))
      expect(existsSync(lock)).toBe(role === "waiter")
    } finally {
      server.close()
    }
  })
})

describe("restartDaemon", () => {
  it("holds the spawn lock from before the stop until the new daemon answers, so no other client starts its own", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-restart-"))
    const lockPath = join(dir, "daemon.pid.spawn-lock")
    const seen: string[] = []
    let polls = 0
    const rival = () => (tryAcquireSpawnLock(lockPath) ? "rival took the respawn" : "rival waits")
    await restartDaemon({
      lockPath,
      waitMs: 1_000,
      resolveSpawn: () => ["bun", "daemon", "start"],
      stop: async () => void seen.push(`stop: ${rival()}`),
      spawn: (command, args) => void seen.push(`spawn ${command} ${args.join(" ")}: ${rival()}`),
      responds: async () => {
        seen.push(`poll: ${rival()}`)
        return ++polls === 3
      },
    })
    expect(seen).toEqual([
      "stop: rival waits",
      "spawn bun daemon start: rival waits",
      "poll: rival waits",
      "poll: rival waits",
      "poll: rival waits",
    ])
    expect(tryAcquireSpawnLock(lockPath)).toBe(true)
  })

  function install(version: string): string[] {
    const root = mkdtempSync(join(tmpdir(), "rove-core-"))
    mkdirSync(join(root, "dist/cli"), { recursive: true })
    writeFileSync(join(root, "package.json"), JSON.stringify({ version }))
    writeFileSync(join(root, "dist/cli/rove-run.js"), "")
    return [process.execPath, join(root, "dist/cli/rove-run.js")]
  }

  function world(own: string[], running: { version: string; invocation: string[] }) {
    const spawned: string[][] = []
    const stops: string[] = []
    let daemon: { version: string; invocation?: string[] } = running
    return {
      spawned,
      stops,
      deps: {
        lockPath: join(mkdtempSync(join(tmpdir(), "rove-restart-")), "daemon.pid.spawn-lock"),
        resolveSpawn: (sub: readonly string[]) => [...own, ...sub],
        running: async () => daemon,
        supervisor: async () => null,
        stop: async (version: string) => {
          stops.push(version)
          daemon = { ...daemon, version }
        },
        spawn: (command: string, args: string[]) => void spawned.push([command, ...args]),
        responds: async () => true,
      },
      answerWith: (version: string) => {
        daemon = { version }
      },
    }
  }

  it("starts the running daemon's newer Rove again when this one is older", async () => {
    const theirs = install("0.9.400")
    const w = world(install("0.9.340"), { version: "0.9.400", invocation: theirs })
    expect(await restartDaemon(w.deps)).toEqual({ version: "0.9.400", keptOver: "0.9.340" })
    expect(w.spawned).toEqual([[...theirs, "daemon", "start"]])
    expect(w.stops).toEqual(["0.9.400"])
  })

  it.each([
    ["it is newer", "0.9.401", "0.9.400", "0.9.400", false],
    ["npm put an older version in the daemon's folder", "0.9.350", "0.9.400", "0.9.340", false],
    ["it is older and --force says so", "0.9.340", "0.9.400", "0.9.400", true],
    ["it is the release of the next build that runs", "0.9.400", "0.9.400-next.3", "0.9.400-next.3", false],
  ])("starts its own Rove when %s", async (_why, ownVersion, version, onDisk, force) => {
    const own = install(ownVersion)
    const w = world(own, { version, invocation: install(onDisk) })
    expect(await restartDaemon({ ...w.deps, force })).toEqual({ version: ownVersion })
    expect(w.spawned).toEqual([[...own, "daemon", "start"]])
  })

  it("goes again when an older Rove's own start took the free socket, and says so when that repeats", async () => {
    const w = world(install("0.9.400"), { version: "0.9.390", invocation: install("0.9.390") })
    let strays = 1
    const spawn = (command: string, args: string[]) => {
      w.deps.spawn(command, args)
      if (strays-- > 0) w.answerWith("0.9.340")
    }
    expect(await restartDaemon({ ...w.deps, spawn })).toEqual({ version: "0.9.400" })
    expect(w.spawned).toHaveLength(2)
    strays = 2
    await expect(restartDaemon({ ...w.deps, spawn })).rejects.toThrow("came back as 0.9.340, not 0.9.400")
  })

  it("stops nothing when its own install is gone", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-restart-"))
    let stopped = false
    await expect(
      restartDaemon({
        lockPath: join(dir, "daemon.pid.spawn-lock"),
        resolveSpawn: () => {
          throw new Error("install gone")
        },
        stop: async () => {
          stopped = true
        },
      }),
    ).rejects.toThrow("install gone")
    expect(stopped).toBe(false)
  })

  it("restarts a supervised daemon through its service unit instead of starting a second one", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-restart-"))
    const seen: string[] = []
    let up = true
    await restartDaemon({
      lockPath: join(dir, "daemon.pid.spawn-lock"),
      resolveSpawn: () => ["bun", "daemon", "start"],
      supervisor: async () =>
        systemdUnitOf("0::/user.slice/user-1000.slice/user@1000.service/app.slice/rove.service\n"),
      stop: async () => {
        up = false
        seen.push("stop")
      },
      restartUnit: async (unit) => {
        seen.push(`systemctl ${unit.join(" ")}`)
        up = true
        return true
      },
      spawn: () => void seen.push("spawn"),
      responds: async () => up,
    })
    expect(seen).toEqual(["stop", "systemctl --user rove.service"])
  })

  it("reads no unit for a daemon started from a login session", () => {
    expect(systemdUnitOf("0::/user.slice/user-1000.slice/session-12.scope\n")).toBeNull()
    expect(systemdUnitOf("0::/system.slice/rove.service\n")).toEqual(["rove.service"])
  })
})

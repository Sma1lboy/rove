import { existsSync, mkdtempSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  ensureDaemonReachable,
  restartDaemon,
  systemdUnitOf,
  tryAcquireSpawnLock,
} from "@sma1lboy/rove-daemon/client/daemon-process.ts"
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
      expect(seen).toEqual(["hello", "daemon.stop"])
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

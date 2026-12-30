import type { ChildProcess } from "node:child_process"
import { EventEmitter } from "node:events"
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

const spawned: { command: string; args: readonly string[]; options: Record<string, unknown> }[] = []
const clients: string[] = []
const launchctl: { args: readonly string[]; launch: Record<string, unknown>; mode: number; dir: string }[] = []
const booted: unknown[] = []
let launchctlStatus = 0
let launcherSays: string | null = "started"

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>()
  return {
    ...actual,
    spawn: (command: string, args: readonly string[], options: Record<string, unknown>) => {
      spawned.push({ command, args, options })
      const child = new EventEmitter() as ChildProcess
      child.unref = () => child
      return child
    },
    spawnSync: (command: string, args: readonly string[], options: object) => {
      if (command !== "/bin/launchctl") return actual.spawnSync(command, args, options)
      if (args[0] === "bootout") {
        booted.push(args[1])
        return { status: 0 }
      }
      const job = args[2] as string
      const encoded = /<key>ROVE_MAC_LAUNCH<\/key><string>([^<]*)/.exec(readFileSync(job, "utf8"))?.[1] ?? ""
      const launch = JSON.parse(Buffer.from(encoded, "base64").toString())
      launchctl.push({ args, launch, mode: statSync(job).mode & 0o777, dir: dirname(job) })
      if (launchctlStatus === 0 && launcherSays !== null) writeFileSync(join(dirname(job), "answer"), launcherSays)
      return { status: launchctlStatus, stderr: "Bootstrap failed: 125" }
    },
  }
})

vi.mock("@sma1lboy/rove-daemon/client/index.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sma1lboy/rove-daemon/client/index.ts")>()
  return {
    ...actual,
    RoveDaemonClient: class {
      constructor(socketPath: string) {
        clients.push(socketPath)
      }
      request() {
        return Promise.resolve({})
      }
      close() {}
    },
  }
})

const { spawnDetachedDaemon } = await import("@sma1lboy/rove-daemon/client/detached-spawn.ts")
const { dispatchPtyRequest } = await import("@sma1lboy/rove-daemon/daemon/pty/pty-server-verbs.ts")
const { PTY_JOB_ENV, PTY_JOB_OWNER_ENV } = await import("@sma1lboy/rove-daemon/daemon/pty/win-pty-job.ts")
const { defaultDaemonSocketPath } = await import("@sma1lboy/rove-daemon/daemon/infra/paths.ts")

afterEach(() => {
  spawned.length = 0
  clients.length = 0
  launchctl.length = 0
  booted.length = 0
  launchctlStatus = 0
  launcherSays = "started"
  vi.useRealTimers()
})

describe.each(["darwin", "linux"] as const)("on %s", (platform) => {
  it("launches with setsid and the caller's env, never through the PTY host — even inside a job claim", () => {
    const env = {
      PATH: "/usr/bin",
      [PTY_JOB_ENV]: "Local\\rove-pty-x",
      [PTY_JOB_OWNER_ENV]: defaultDaemonSocketPath(),
    }
    spawnDetachedDaemon("/usr/bin/bun", ["daemon"], env, "/nonexistent-dir/daemon.log", platform)

    expect(clients).toEqual([])
    expect(spawned).toHaveLength(1)
    expect(spawned[0]?.command).toBe("/usr/bin/bun")
    expect(spawned[0]?.options).toMatchObject({ detached: true, env })
  })

  it("has the PTY host refuse spawn.detached", () => {
    const real = process.platform
    Object.defineProperty(process, "platform", { value: platform })
    try {
      expect(() =>
        dispatchPtyRequest(
          {
            type: "request",
            id: "1",
            name: "spawn.detached",
            payload: { command: "/bin/sh", args: [], env: {}, logPath: "/tmp/x" },
          },
          {} as never,
          { ptys: {} as never, writeFrame() {}, requestStop() {} },
        ),
      ).toThrow(/Windows-only/)
      expect(spawned).toEqual([])
    } finally {
      Object.defineProperty(process, "platform", { value: real })
    }
  })
})

describe("started from a Mac app", () => {
  const env = { PATH: "/usr/bin", KEY: "secret", XPC_SERVICE_NAME: "application.run.rove.desktop.1.2" }
  const launch = (platform: NodeJS.Platform, from: NodeJS.ProcessEnv = env) =>
    spawnDetachedDaemon("/usr/bin/bun", ["daemon"], from, "/nonexistent-dir/daemon.log", platform)

  it("hands the launch to launchd, which gives it a coalition of its own", () => {
    launch("darwin")
    expect(spawned).toEqual([])
    expect(launchctl).toHaveLength(1)
    expect(launchctl[0]?.args.slice(0, 2)).toEqual(["bootstrap", `gui/${process.getuid?.() ?? 0}`])
    expect(launchctl[0]?.launch).toMatchObject({
      command: "/usr/bin/bun",
      args: ["daemon"],
      env: { PATH: "/usr/bin", KEY: "secret" },
    })
    expect(launchctl[0]?.launch.env).not.toHaveProperty("XPC_SERVICE_NAME")
    if (process.platform !== "win32") expect(launchctl[0]?.mode).toBe(0o600)
  })

  it("leaves nothing on disk once the launcher answers", () => {
    launch("darwin")
    expect(existsSync(launchctl[0]?.dir as string)).toBe(false)
  })

  it("starts directly, and leaves nothing on disk, when launchd refuses", () => {
    launchctlStatus = 125
    launch("darwin")
    expect(spawned).toHaveLength(1)
    expect(spawned[0]?.options).toMatchObject({ detached: true, env })
    expect(existsSync(launchctl[0]?.dir as string)).toBe(false)
  })

  it("starts directly when the launcher could not start the process", () => {
    launcherSays = "spawn /usr/bin/bun ENOENT"
    launch("darwin")
    expect(spawned).toHaveLength(1)
    expect(existsSync(launchctl[0]?.dir as string)).toBe(false)
  })

  it("keeps no environment on disk while it waits, and stops a silent launcher before starting directly", () => {
    vi.useFakeTimers()
    launcherSays = null
    launch("darwin")
    const dir = launchctl[0]?.dir as string
    expect(readdirSync(dir)).toEqual([])
    expect(spawned).toEqual([])
    vi.advanceTimersByTime(5_100)
    expect(booted).toEqual([expect.stringMatching(/^gui\/\d+\/run\.rove\.launch\./)])
    expect(spawned).toHaveLength(1)
    expect(existsSync(dir)).toBe(false)
  })

  it("leaves a terminal's launch and other systems alone", () => {
    launch("darwin", { PATH: "/usr/bin", XPC_SERVICE_NAME: "0" })
    launch("linux")
    expect(launchctl).toEqual([])
    expect(spawned).toHaveLength(2)
  })
})

describe("on win32", () => {
  it("still launches through the detached launcher outside any session", () => {
    spawnDetachedDaemon("C:\\bun.exe", ["daemon"], { PATH: "x" }, "C:\\nonexistent\\daemon.log", "win32")
    expect(clients).toEqual([])
    expect(spawned[0]?.command).toMatch(/powershell(\.exe)?$/i)
  })

  it("hands a same-instance launch from inside a tab to the PTY host", () => {
    const env = { PATH: "x", [PTY_JOB_ENV]: "Local\\rove-pty-x", [PTY_JOB_OWNER_ENV]: defaultDaemonSocketPath() }
    spawnDetachedDaemon("C:\\bun.exe", ["daemon"], env, "C:\\nonexistent\\daemon.log", "win32")
    expect(clients).toHaveLength(1)
    expect(spawned).toEqual([])
  })

  it("keeps a nested instance's launch on the launcher, so it lands in the tab's job", () => {
    const env = { PATH: "x", [PTY_JOB_ENV]: "Local\\rove-pty-x", [PTY_JOB_OWNER_ENV]: "C:\\elsewhere\\daemon.sock" }
    spawnDetachedDaemon("C:\\bun.exe", ["daemon"], env, "C:\\nonexistent\\daemon.log", "win32")
    expect(clients).toEqual([])
    expect(spawned[0]?.command).toMatch(/powershell(\.exe)?$/i)
  })
})

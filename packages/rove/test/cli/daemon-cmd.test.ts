import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type MockInstance, afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  daemonRequest: vi.fn(),
  daemonClose: vi.fn(),
  connectOrStartDaemon: vi.fn(),
  restartDaemon: vi.fn(),
  probeDaemonSocket: vi.fn(),
  stopDaemonProcess: vi.fn(),
  installDaemonCrashHandlers: vi.fn(),
  logDaemonInfo: vi.fn(),
  startDaemonServer: vi.fn(),
  createRoveCore: vi.fn(),
}))

vi.mock("@sma1lboy/rove-daemon/client/index.ts", () => ({
  RoveDaemonClient: vi.fn().mockImplementation(() => ({
    request: mocks.daemonRequest,
    close: mocks.daemonClose,
  })),
}))

vi.mock("@sma1lboy/rove-daemon/client/daemon-process.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sma1lboy/rove-daemon/client/daemon-process.ts")>()
  return {
    ...actual,
    connectOrStartDaemon: mocks.connectOrStartDaemon,
    probeDaemonSocket: mocks.probeDaemonSocket,
  }
})

vi.mock("@sma1lboy/rove-daemon/client/daemon-restart.ts", () => ({ restartDaemon: mocks.restartDaemon }))

vi.mock("@sma1lboy/rove-daemon/daemon/infra/crash-log.ts", () => ({
  installDaemonCrashHandlers: mocks.installDaemonCrashHandlers,
  logDaemonInfo: mocks.logDaemonInfo,
}))

vi.mock("@sma1lboy/rove-daemon/daemon/runtime/lifecycle.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sma1lboy/rove-daemon/daemon/runtime/lifecycle.ts")>()),
  stopDaemonProcess: mocks.stopDaemonProcess,
}))

vi.mock("@sma1lboy/rove-daemon/daemon/runtime/server.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sma1lboy/rove-daemon/daemon/runtime/server.ts")>()
  return { ...actual, startDaemonServer: mocks.startDaemonServer }
})

vi.mock("../../src/core/index.ts", () => ({
  createRoveCore: mocks.createRoveCore,
}))

vi.mock("../../src/connectors/registry.ts", () => ({
  startChatConnectors: vi.fn(async () => []),
}))

import { runDaemonSubcommand } from "../../src/cli/daemon/daemon-cmd.ts"

let home: string
let originalRoveHome: string | undefined
let originalHome: string | undefined
let originalSpawnReason: string | undefined
let originalAutospawned: string | undefined
let logSpy: MockInstance<typeof console.log>
let errSpy: MockInstance<typeof process.stderr.write>
let exitSpy: MockInstance<typeof process.exit>

beforeEach(() => {
  originalRoveHome = process.env.ROVE_HOME_DIR
  originalHome = process.env.ROVE_HOME_DIR
  home = mkdtempSync(join(tmpdir(), "rove-daemon-cmd-"))
  process.env.ROVE_HOME_DIR = home
  process.env.ROVE_HOME_DIR = home
  mkdirSync(join(home, ".rove"), { recursive: true })
  originalSpawnReason = process.env.ROVE_DAEMON_SPAWN_REASON
  originalAutospawned = process.env.ROVE_DAEMON_AUTOSPAWNED
  Reflect.deleteProperty(process.env, "ROVE_DAEMON_SPAWN_REASON")
  Reflect.deleteProperty(process.env, "ROVE_DAEMON_AUTOSPAWNED")

  mocks.daemonRequest.mockReset()
  mocks.daemonClose.mockReset()
  mocks.connectOrStartDaemon.mockReset()
  mocks.probeDaemonSocket.mockReset().mockResolvedValue("absent")
  mocks.stopDaemonProcess.mockReset().mockResolvedValue({ pid: null, method: "absent" })
  mocks.installDaemonCrashHandlers.mockReset()
  mocks.logDaemonInfo.mockReset()
  mocks.startDaemonServer.mockReset()
  mocks.createRoveCore.mockReset()

  logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined)
  errSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true)
  exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
    throw new Error(`exit ${code}`)
  }) as never)
  process.exitCode = undefined
})

afterEach(() => {
  if (originalRoveHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = originalRoveHome
  if (originalHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = originalHome
  if (originalSpawnReason === undefined) Reflect.deleteProperty(process.env, "ROVE_DAEMON_SPAWN_REASON")
  else process.env.ROVE_DAEMON_SPAWN_REASON = originalSpawnReason
  if (originalAutospawned === undefined) Reflect.deleteProperty(process.env, "ROVE_DAEMON_AUTOSPAWNED")
  else process.env.ROVE_DAEMON_AUTOSPAWNED = originalAutospawned
  rmSync(home, { recursive: true, force: true })
  logSpy.mockRestore()
  errSpy.mockRestore()
  exitSpy.mockRestore()
  process.exitCode = undefined
})

function output(): string {
  return logSpy.mock.calls.map((c) => String(c[0])).join("\n")
}

describe("rove daemon status", () => {
  it("prints the daemon's status JSON and closes the socket", async () => {
    mocks.daemonRequest.mockResolvedValue({ daemonPid: 7, taskCount: 2 })
    await runDaemonSubcommand(["status"])
    expect(mocks.daemonRequest).toHaveBeenCalledWith("daemon.status")
    expect(JSON.parse(output())).toEqual({ daemonPid: 7, taskCount: 2, relayPreamble: true })
    expect(mocks.daemonClose).toHaveBeenCalledTimes(1)
    expect(process.exitCode).toBeUndefined()
  })

  it("accepts --json, which another machine's `machine add` sends", async () => {
    mocks.daemonRequest.mockResolvedValue({ daemonPid: 7 })
    await runDaemonSubcommand(["status", "--json"])
    expect(JSON.parse(output())).toEqual({ daemonPid: 7, relayPreamble: true })
    expect(process.exitCode).toBeUndefined()
  })

  it("prints JSON when --json is passed and the daemon is not running", async () => {
    mocks.daemonRequest.mockRejectedValue(new Error("ECONNREFUSED"))
    writeFileSync(join(home, ".rove", "daemon.pid"), "4242", "utf8")
    await runDaemonSubcommand(["status", "--json"])
    expect(JSON.parse(output())).toMatchObject({ running: false, stalePid: 4242 })
    expect(process.exitCode).toBe(1)
  })

  it("reports a stale pidfile and sets exitCode 1 when the socket doesn't answer", async () => {
    mocks.daemonRequest.mockRejectedValue(new Error("ECONNREFUSED"))
    writeFileSync(join(home, ".rove", "daemon.pid"), "4242", "utf8")
    await runDaemonSubcommand(["status"])
    expect(output()).toContain("stale pidfile pid=4242")
    expect(process.exitCode).toBe(1)
    expect(mocks.daemonClose).toHaveBeenCalledTimes(1)
  })
})

describe("rove daemon stop", () => {
  const daemonServing = (homeDir: string | undefined) =>
    mocks.daemonRequest.mockImplementation(async (name: string) =>
      name === "hello" && homeDir !== undefined ? { protocolVersion: 2, homeDir } : {},
    )

  it.each([
    ["graceful", "rove daemon: stopped", undefined],
    ["sigkill", "was killed", undefined],
    ["absent", "no daemon running at", undefined],
    ["survived", "is still running (pid 7)", 1],
    ["refused", "refused to stop", 1],
  ])("says what happened to the process: %s", async (method, said, exitCode) => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined)
    daemonServing(method === "graceful" ? undefined : home)
    mocks.stopDaemonProcess.mockResolvedValue({ pid: 7, method })
    await runDaemonSubcommand(["stop"])
    expect(output() + errorSpy.mock.calls.join("\n")).toContain(said)
    expect(process.exitCode).toBe(exitCode)
    errorSpy.mockRestore()
  })

  it("refuses to stop a daemon that serves another home, and says why", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined)
    daemonServing("/Users/someone-else")
    await runDaemonSubcommand(["stop"])
    expect(mocks.stopDaemonProcess).not.toHaveBeenCalled()
    expect(errorSpy.mock.calls.join("\n")).toContain("serves /Users/someone-else")
    expect(process.exitCode).toBe(1)
    errorSpy.mockRestore()
    process.exitCode = undefined
  })
})

describe("rove daemon restart", () => {
  it("restarts in one step that owns the respawn, and says so", async () => {
    mocks.restartDaemon.mockResolvedValue({ version: "0.9.400" })
    await runDaemonSubcommand(["restart"])
    expect(mocks.restartDaemon).toHaveBeenCalledTimes(1)
    expect(output()).toContain("restarted, listening on")
    expect(output()).not.toContain("--force")
  })

  it("names the one command that goes down when the daemon stayed newer", async () => {
    mocks.restartDaemon.mockResolvedValue({ version: "0.9.400", keptOver: "0.9.340" })
    await runDaemonSubcommand(["restart"])
    expect(output()).toContain("To go down to 0.9.340: rove daemon restart --force")
    await runDaemonSubcommand(["restart", "--force"])
    expect(mocks.restartDaemon).toHaveBeenLastCalledWith({ force: true })
  })
})

describe("rove daemon start", () => {
  it("installs crash handlers, creates the core, and starts the server", async () => {
    const core = {
      orchestrator: { tag: "orch" },
      homeDir: home,
      store: { stateDir: join(home, ".rove") },
      close: vi.fn(),
    }
    mocks.createRoveCore.mockResolvedValue(core)
    mocks.startDaemonServer.mockImplementation(async (create: () => Promise<unknown>) => {
      expect(mocks.createRoveCore).not.toHaveBeenCalled()
      expect(await create()).toBe(core.orchestrator)
      return { socketPath: "/tmp/x.sock", publish: vi.fn(), close: vi.fn(), closed: new Promise(() => {}) }
    })

    await runDaemonSubcommand(["start"])

    expect(mocks.installDaemonCrashHandlers).toHaveBeenCalledTimes(1)
    expect(mocks.startDaemonServer).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ socketPath: expect.any(String) }),
    )
    expect(output()).toContain("listening on /tmp/x.sock")
    expect(mocks.logDaemonInfo).toHaveBeenCalledWith("boot", expect.stringContaining("manual"))
  })

  it("refuses to migrate stores while another daemon still owns the socket", async () => {
    mocks.startDaemonServer.mockRejectedValue(new Error("daemon still owns home"))
    await expect(runDaemonSubcommand(["start"])).rejects.toThrow("daemon still owns")
    expect(mocks.createRoveCore).not.toHaveBeenCalled()
  })
})

describe("usage", () => {
  it("unknown command prints usage to stderr and exits 2", async () => {
    await expect(runDaemonSubcommand(["bogus"])).rejects.toThrow("exit 2")
    expect(errSpy.mock.calls.join("")).toContain('unknown command "bogus"')
    expect(errSpy.mock.calls.join("")).toContain("Usage: rove daemon")
  })
})

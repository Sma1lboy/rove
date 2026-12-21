import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { defaultPtyHostLogPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  startPtyHostServer: vi.fn(),
  installDaemonCrashHandlers: vi.fn(),
}))

vi.mock("@sma1lboy/rove-daemon/daemon/pty/pty-server.ts", () => ({
  startPtyHostServer: mocks.startPtyHostServer,
}))

vi.mock("@sma1lboy/rove-daemon/daemon/infra/crash-log.ts", () => ({
  installDaemonCrashHandlers: mocks.installDaemonCrashHandlers,
}))

let home: string
let logPath: string
const prevHome = process.env.ROVE_HOME_DIR

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-pty-host-cmd-"))
  process.env.ROVE_HOME_DIR = home
  logPath = defaultPtyHostLogPath(home)
  mkdirSync(join(logPath, ".."), { recursive: true })
  mocks.startPtyHostServer.mockReset().mockResolvedValue({ socketPath: join(home, "pty.sock"), close: async () => {} })
  mocks.installDaemonCrashHandlers.mockReset()
  vi.spyOn(console, "log").mockImplementation(() => {})
})

afterEach(() => {
  process.removeAllListeners("SIGINT")
  process.removeAllListeners("SIGTERM")
  if (prevHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = prevHome
  rmSync(home, { recursive: true, force: true })
  vi.restoreAllMocks()
})

async function boot(): Promise<void> {
  const { runPtyHostSubcommand } = await import("../../src/cli/pty-host-cmd.ts")
  await runPtyHostSubcommand([])
}

describe("pty-host log lines and version reporting", () => {
  it("timestamps every host log line, the way daemon.log does", async () => {
    const logged = vi.spyOn(console, "log").mockImplementation(() => {})
    await boot()

    const emit = mocks.startPtyHostServer.mock.calls[0]?.[0]?.log as (event: string, message: string) => void
    emit("freeze", "wrote 3 sessions")
    const lines = logged.mock.calls.map((call) => String(call[0]))
    expect(
      lines.some((line) => /^\[\d{4}-\d\d-\d\dT[\d:.]+Z\] pty-host \[freeze\]: wrote 3 sessions$/.test(line)),
    ).toBe(true)
    expect(lines.some((line) => /^\[\d{4}-.+Z\] pty-host \[listen\]: /.test(line))).toBe(true)
  })

  it("reports the build it booted with, so doctor can catch a host older than the CLI", async () => {
    await boot()
    expect(mocks.startPtyHostServer.mock.calls[0]?.[0]?.version).toBe(CURRENT_VERSION)
  })
})

describe("pty-host boot rotates pty.log", () => {
  it("rotates an over-cap log to .old before the host writes a byte", async () => {
    writeFileSync(logPath, "x".repeat(11 * 1024 * 1024), "utf8")

    await boot()

    expect(existsSync(`${logPath}.old`)).toBe(true)
    expect(readFileSync(`${logPath}.old`, "utf8").length).toBe(11 * 1024 * 1024)
    expect(existsSync(logPath)).toBe(false)
    expect(mocks.startPtyHostServer).toHaveBeenCalledOnce()
  })
})

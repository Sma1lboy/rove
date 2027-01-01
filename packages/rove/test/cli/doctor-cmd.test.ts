import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  close: vi.fn(),
  inspectLegacyTmux: vi.fn(),
  skillOverview: vi.fn(),
  detectEngineStatuses: vi.fn(),
  listPresetIds: vi.fn(),
}))

vi.mock("@sma1lboy/rove-core/engine/routing/engine-status.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sma1lboy/rove-core/engine/routing/engine-status.ts")>()
  return { ...actual, detectEngineStatuses: mocks.detectEngineStatuses }
})

vi.mock("@sma1lboy/rove-core/engine/core/engine-presets.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sma1lboy/rove-core/engine/core/engine-presets.ts")>()
  return { ...actual, listPresetIds: mocks.listPresetIds }
})

vi.mock("@sma1lboy/rove-core/engine/routing/account-detect.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sma1lboy/rove-core/engine/routing/account-detect.ts")>()
  return { ...actual, installedEngineIds: async () => [] }
})

vi.mock("@sma1lboy/rove-daemon/client/index.ts", () => ({
  RoveDaemonClient: vi.fn().mockImplementation(() => ({
    request: mocks.request,
    close: mocks.close,
  })),
}))

vi.mock("@sma1lboy/rove-core/lib/node/skill-install.ts", () => ({
  skillOverview: mocks.skillOverview,
}))

vi.mock("../../src/cli/doctor/legacy-tmux.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/cli/doctor/legacy-tmux.ts")>()
  return { ...actual, inspectLegacyTmux: mocks.inspectLegacyTmux }
})

import { runDoctorSubcommand } from "../../src/cli/doctor/doctor-cmd.ts"

let home: string
let originalHome: string | undefined
let logSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  originalHome = process.env.ROVE_HOME_DIR
  home = mkdtempSync(join(tmpdir(), "rove-doctor-"))
  process.env.ROVE_HOME_DIR = home
  mkdirSync(join(home, ".rove"), { recursive: true })
  writeFileSync(join(home, ".rove", "daemon.log"), "")
  mocks.request.mockReset()
  mocks.close.mockReset()
  mocks.inspectLegacyTmux.mockReset().mockResolvedValue({
    available: true,
    version: "tmux 3.6b",
    sessions: [],
    panePids: [],
    processes: [],
    error: null,
  })
  mocks.skillOverview.mockReset().mockReturnValue({ targets: [{}], installed: true, outdated: [] })
  mocks.listPresetIds.mockReset().mockReturnValue(["claude", "codex", "copilot", "kimi"])
  mocks.detectEngineStatuses.mockReset().mockImplementation(async (vendors: readonly string[]) =>
    vendors.map((vendor) => ({
      vendor,
      binary: { found: true, path: `/bin/${vendor}` },
      account: { kind: "none" } as const,
    })),
  )
  vi.stubGlobal("Bun", { version: "0.0.0-test" })
  logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined)
})

afterEach(() => {
  if (originalHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = originalHome
  rmSync(home, { recursive: true, force: true })
  logSpy.mockRestore()
  vi.unstubAllGlobals()
})

function output(): string {
  return logSpy.mock.calls.map((call) => String(call[0])).join("\n")
}

describe("runDoctorSubcommand", () => {
  it("does not call an occupied socket orphaned when the daemon PID cannot be verified", async () => {
    const path = process.platform === "win32" ? `\\\\.\\pipe\\rove-doctor-${process.pid}` : join(home, "d.sock")
    const server = createServer()
    await new Promise<void>((resolve, reject) => server.once("error", reject).listen(path, resolve))
    vi.stubEnv("ROVE_DAEMON_SOCKET_PATH", path)
    mocks.request.mockRejectedValue(new Error("timeout"))
    writeFileSync(join(home, ".rove", "daemon.pid"), "2147483647")
    try {
      await runDoctorSubcommand(["--fix"])
      expect(output()).toContain("cannot verify its PID")
      expect(output()).toContain("rove daemon restart")
      expect(output()).not.toMatch(/orphan socket|is not Rove|rove reset/)
    } finally {
      vi.unstubAllEnvs()
      server.close()
    }
  })

  it.skipIf(process.platform === "win32")("names a leftover daemon socket that existsSync cannot see", async () => {
    const path = join(home, ".rove", "daemon.sock")
    symlinkSync(join(home, "gone"), path)
    expect(existsSync(path)).toBe(false)
    mocks.request.mockRejectedValue(new Error("offline"))

    await runDoctorSubcommand([])

    expect(output()).toContain(`orphan socket file present: ${path}`)
  })

  it("reports daemon, Hosted PTY, and installed tmux health", async () => {
    mocks.request.mockImplementation(async (name: string) => {
      if (name === "daemon.status") {
        return { daemonPid: 42, uptimeMs: 65_000, taskCount: 2, attachedClients: 1 }
      }
      if (name === "pty.list") {
        return {
          sessions: [
            { key: "task-a::tab-1", alive: true, parked: false },
            { key: "task-b::tab-1", alive: false, parked: true },
          ],
          pid: 99,
          rssBytes: 12 * 1024 * 1024,
          stats: {
            ringBytes: 128 * 1024,
            ringCapacityBytes: 1024 * 1024,
            parkedSessions: 1,
            parkedScreenBytes: 100 * 1024,
            parkRestoreDeltas: 7,
            parkRestoreFallbacks: 2,
          },
        }
      }
      throw new Error(`unexpected request ${name}`)
    })

    await runDoctorSubcommand([])

    expect(output()).toContain("daemon:  ✓ running (pid 42, up 1m 5s, 2 task(s), 1 client(s))")
    expect(output()).toContain("pty host: ✓ running (2 session(s), 1 live, 1 parked)")
    expect(output()).toContain("pid 99, 12.0 MB RSS")
    expect(output()).toContain("ring: 128 KB / 1.0 MB")
    expect(output()).toContain("parked screens: 100 KB")
    expect(output()).toContain("park wakes: 7 delta, 2 full replay fallback")
    expect(output()).toContain("legacy tmux: tmux 3.6b — no sessions on `rove`")
    expect(output()).toContain("build: unknown — this host predates the version check")
  })

  it("flags a pty host serving an older build than the CLI, and points at the handoff", async () => {
    mocks.request.mockImplementation(async (name: string) => {
      if (name === "daemon.status") return { daemonPid: 42, roveVersion: CURRENT_VERSION }
      if (name === "pty.list") return { sessions: [], version: "0.0.1-ancient" }
      throw new Error(`unexpected request ${name}`)
    })

    await runDoctorSubcommand([])

    expect(output()).toContain(`⚠ stale build: pty host is v0.0.1-ancient, you launched v${CURRENT_VERSION}`)
    expect(output()).toContain("pty-host handoff")
  })

  it("prints the whole terminal section, multiplexer and kitty probe included", async () => {
    mocks.request.mockResolvedValue(null)
    await runDoctorSubcommand([])
    const text = output()
    expect(text).toContain("terminal: TERM=")
    expect(text).toContain("running inside a multiplexer:")
    expect(text).toContain("kitty keyboard protocol:")
  })

  it("--fix without a TTY prints the per-fix plan and executes nothing", async () => {
    mocks.request.mockRejectedValue(new Error("not running"))

    await runDoctorSubcommand(["--fix"])

    expect(output()).toContain("will run:")
    expect(output()).toContain("daemon restart")
    expect(output()).not.toContain("rove reset")
    expect(output()).toContain("the first session starts it")
    expect(output()).toContain("nothing was executed")
    expect(output()).not.toContain("✓ done")
  })

  it("calls a home Rove never ran in new, not broken, and names the next step", async () => {
    rmSync(join(home, ".rove"), { recursive: true })
    mocks.request.mockRejectedValue(new Error("not running"))
    mocks.skillOverview.mockReturnValue({ targets: [{}], installed: false, outdated: [] })
    mocks.detectEngineStatuses.mockResolvedValue([
      { vendor: "claude", binary: { found: true, path: "/bin/claude" }, account: { kind: "oauth" } },
    ])
    const broken = () =>
      output()
        .split("\n")
        .filter((line) => /^(daemon|pty host|skill) ?:.*✗/.test(line))

    await runDoctorSubcommand([])
    expect(broken()).toEqual([])
    expect(output()).toContain("Next: cd into a git repository and run `rove`")

    logSpy.mockClear()
    mkdirSync(join(home, ".rove"))
    writeFileSync(join(home, ".rove", "daemon.log"), "boom\n")
    await runDoctorSubcommand([])
    expect(broken().map((line) => line.split(":")[0]?.trim())).toEqual(["daemon", "skill"])
    expect(output()).toContain("known fix")
    expect(output()).not.toContain("has not been started yet")
  })

  it("still proposes reset for a WEDGED pty host (live pid, dead socket)", async () => {
    mocks.request.mockRejectedValue(new Error("not running"))
    const { defaultPtyHostPidPath } = await import("@sma1lboy/rove-daemon/daemon/infra/paths.ts")
    const pidPath = defaultPtyHostPidPath()
    mkdirSync(join(pidPath, ".."), { recursive: true })
    const host = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", "pty-host"], { stdio: "ignore" })
    writeFileSync(pidPath, String(host.pid))

    await runDoctorSubcommand(["--fix"]).finally(() => host.kill("SIGKILL"))

    expect(output()).toContain("WEDGED")
    expect(output()).toMatch(/(rove|rove) reset/)
    expect(output()).not.toContain("the first session starts it")
    expect(output()).toContain("the PTY host process is alive but its socket is unreachable (wedged)")
  })

  it("--report writes the bundle under the Rove home, never the cwd", async () => {
    mocks.request.mockRejectedValue(new Error("not running"))
    const cwd = mkdtempSync(join(tmpdir(), "rove-doctor-cwd-"))
    const cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(cwd)

    await runDoctorSubcommand(["--report"])

    const reportPath = join(home, ".rove", "rove-doctor-report.txt")
    expect(output()).toContain(`report written: ${reportPath}`)
    expect(existsSync(join(cwd, "rove-doctor-report.txt"))).toBe(false)
    const bundle = readFileSync(reportPath, "utf8")
    expect(bundle).toContain("# Rove doctor report")
    expect(bundle).toContain("## diagnosis")
    cwdSpy.mockRestore()
  })
})

describe("runDoctorSubcommand engines block", () => {
  beforeEach(() => {
    mocks.request.mockRejectedValue(new Error("not running"))
  })

  it("gives every registered engine a row, in registry order", async () => {
    mocks.listPresetIds.mockReturnValue(["claude", "codex", "copilot", "kimi", "my-agent"])
    await runDoctorSubcommand([])

    const rows = output()
      .split("\n")
      .filter((l) => /^ {2}\w[\w-]*\s+[✓✗]/.test(l))
    expect(rows.map((l) => l.trim().split(/\s+/)[0])).toEqual(["claude", "codex", "copilot", "kimi", "my-agent"])
    expect(mocks.detectEngineStatuses).toHaveBeenCalledWith(["claude", "codex", "copilot", "kimi", "my-agent"])
  })

  it("renders each account shape from the engine's own status", async () => {
    mocks.listPresetIds.mockReturnValue(["claude", "codex", "copilot", "kimi", "my-agent"])
    mocks.detectEngineStatuses.mockResolvedValue([
      { vendor: "claude", binary: { found: true, path: "/bin/claude" }, account: { kind: "oauth", email: "a@b.c" } },
      {
        vendor: "codex",
        binary: { found: true, path: "/bin/codex" },
        account: { kind: "chatgpt", email: "x@y.z", plan: "pro" },
      },
      { vendor: "copilot", binary: { found: false, error: "not found on PATH" }, account: { kind: "none" } },
      { vendor: "kimi", binary: { found: true, path: "/bin/kimi" }, account: { kind: "oauth" } },
      { vendor: "my-agent", binary: { found: true, path: "/bin/my-agent" }, account: null },
    ])
    await runDoctorSubcommand([])

    expect(output()).toContain("claude  ✓ /bin/claude — logged in (a@b.c)")
    expect(output()).toContain("codex   ✓ /bin/codex — logged in (x@y.z, pro)")
    expect(output()).toContain("copilot ✗ not found on PATH")
    expect(output()).toContain("kimi    ✓ /bin/kimi — logged in")
    expect(output()).toContain("my-agent ✓ /bin/my-agent — login not detectable")
  })

  it("counts ANY usable engine, not a hardcoded few", async () => {
    mocks.listPresetIds.mockReturnValue(["claude", "codex", "copilot", "kimi"])
    const missing = (vendor: string) => ({
      vendor,
      binary: { found: false, error: "not found on PATH" },
      account: { kind: "none" as const },
    })
    const kimiUsable = [
      missing("claude"),
      missing("codex"),
      missing("copilot"),
      { vendor: "kimi", binary: { found: true, path: "/bin/kimi" }, account: { kind: "oauth" as const } },
    ]
    mocks.detectEngineStatuses.mockResolvedValue(kimiUsable)
    await runDoctorSubcommand([])
    const withKimi = Number(/(\d+) finding/.exec(output())?.[1] ?? -1)

    logSpy.mockClear()
    mocks.detectEngineStatuses.mockResolvedValue([...kimiUsable.slice(0, 3), missing("kimi")])
    await runDoctorSubcommand([])
    const withNone = Number(/(\d+) finding/.exec(output())?.[1] ?? -1)

    expect(withKimi).toBeGreaterThanOrEqual(0)
    expect(withNone).toBe(withKimi + 1)
  })
})

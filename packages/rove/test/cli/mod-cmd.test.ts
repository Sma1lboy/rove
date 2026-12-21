import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { defaultIssuesStorePath } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import { installedBuiltinMods } from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import { modLogPath } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { loadModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const sessionMocks = vi.hoisted(() => ({
  openDaemonSession: vi.fn(),
  resolveActiveTaskId: vi.fn(),
}))

vi.mock("@sma1lboy/rove-core/client/daemon-session.ts", () => sessionMocks)

import { runModSubcommand } from "../../src/cli/mod/mod-cmd.ts"

const dirs: string[] = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

function writeManifest(root: string, id: string, extras: string[] = []): void {
  writeFileSync(
    join(root, "rove-mod.toml"),
    [`id = "${id}"`, 'name = "Workflow"', 'version = "1.2.3"', 'min_rove_version = "0.1.0"', ...extras].join("\n"),
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("mod command workflow", () => {
  beforeEach(() => {
    sessionMocks.openDaemonSession.mockReset()
    sessionMocks.resolveActiveTaskId.mockReset()
  })

  it("links, inspects, toggles, and unlinks a canonical Rove mod", async () => {
    const home = tempDir("rove-mod-cmd-home-")
    const root = tempDir("rove-mod-cmd-root-")
    vi.stubEnv("ROVE_HOME_DIR", home)
    writeManifest(root, "example.workflow", [
      "[[actions]]",
      'id = "run"',
      'title = "Run workflow"',
      'command = ["true"]',
    ])
    const output: string[] = []
    vi.spyOn(console, "log").mockImplementation((...args) => output.push(args.map(String).join(" ")))

    await runModSubcommand(["link", root])
    await runModSubcommand(["list"])
    await runModSubcommand(["disable", "example.workflow"])
    expect(loadModRegistry(home).mods[0]?.enabled).toBe(false)
    await runModSubcommand(["enable", "example.workflow"])
    await runModSubcommand(["action", "list", "--mod", "example.workflow"])
    await runModSubcommand(["config-dir", "example.workflow"])
    await runModSubcommand(["log", "example.workflow"])
    writeFileSync(modLogPath("example.workflow", home), '{"run":1}\n{"run":2}\n')
    await runModSubcommand(["log", "example.workflow", "-n", "1"])

    expect(output.join("\n")).toContain("linked example.workflow v1.2.3")
    expect(output.join("\n")).toContain("example.workflow.run  Run workflow")
    expect(output.join("\n")).toContain(join(home, ".rove", "mods", "example.workflow", "config"))
    expect(output.join("\n")).toContain("(no runs logged yet)")
    expect(output.join("\n")).toContain('{"run":2}')
    expect(existsSync(join(home, ".rove", "mods", "example.workflow", "state"))).toBe(true)

    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never)
    await runModSubcommand(["action", "invoke", "example.workflow.run", "extra"])
    expect(exit).toHaveBeenCalledWith(0)
    exit.mockRestore()

    await runModSubcommand(["unlink", "example.workflow"])
    expect(loadModRegistry(home).mods).toEqual([])
    expect(existsSync(root)).toBe(true)
    await runModSubcommand(["list"])

    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true)
    await runModSubcommand(["--help"])
    expect(stdout.mock.calls.map((call) => String(call[0])).join("")).toContain("GitHub topic rove-mod")
  })

  it("installs first-party mods on demand, and uninstalling leaves their data on disk", async () => {
    const home = tempDir("rove-mod-cmd-home-")
    vi.stubEnv("ROVE_HOME_DIR", home)
    vi.stubEnv("ROVE_TEST_BUILTIN_MODS", undefined)
    const output: string[] = []
    vi.spyOn(console, "log").mockImplementation((...args) => output.push(args.map(String).join(" ")))
    expect(installedBuiltinMods(home)).toEqual([])

    await runModSubcommand(["install", "kanban"])
    expect(installedBuiltinMods(home)).toEqual(["kanban"])
    await runModSubcommand(["list"])
    expect(output.join("\n")).toMatch(/kanban {2}first-party {2}installed/)
    expect(output.join("\n")).toMatch(/issues {2}first-party {2}not installed/)

    const issues = defaultIssuesStorePath(home)
    writeFileSync(issues, '{"version":1,"repos":{}}\n')
    await runModSubcommand(["uninstall", "kanban"])
    expect(installedBuiltinMods(home)).toEqual([])
    expect(readFileSync(issues, "utf8")).toBe('{"version":1,"repos":{}}\n')
  })

  it("resolves dotted mod ids by longest registered prefix for actions", async () => {
    const home = tempDir("rove-mod-cmd-home-")
    const rootA = tempDir("rove-mod-cmd-root-a-")
    const rootB = tempDir("rove-mod-cmd-root-b-")
    vi.stubEnv("ROVE_HOME_DIR", home)

    writeManifest(rootA, "example", ["[[actions]]", 'id = "run"', 'title = "Wrong action"', 'command = ["false"]'])
    writeManifest(rootB, "example.workflow", [
      "[[actions]]",
      'id = "run"',
      'title = "Right action"',
      'command = ["true"]',
    ])

    await runModSubcommand(["link", rootA])
    await runModSubcommand(["link", rootB])

    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never)
    await runModSubcommand(["action", "invoke", "example.workflow.run"])
    expect(exit).toHaveBeenCalledWith(0)
    exit.mockRestore()
  })

  it("opens a pane via qualified id and resolves the active task", async () => {
    const home = tempDir("rove-mod-cmd-home-")
    const root = tempDir("rove-mod-cmd-root-")
    vi.stubEnv("ROVE_HOME_DIR", home)
    writeManifest(root, "example", [
      "[[panes]]",
      'id = "logs"',
      'title = "Logs"',
      'command = ["tail", "-f", "log.txt"]',
      'placement = "split"',
    ])

    await runModSubcommand(["link", root])

    const client = {
      request: vi.fn().mockResolvedValue({ clients: 0 }),
    }
    sessionMocks.openDaemonSession.mockResolvedValue({ client, close: vi.fn() })
    sessionMocks.resolveActiveTaskId.mockResolvedValue("task-42")

    const output: string[] = []
    vi.spyOn(console, "log").mockImplementation((...args) => output.push(args.map(String).join(" ")))

    await runModSubcommand(["pane", "open", "example.logs"])

    expect(sessionMocks.openDaemonSession).toHaveBeenCalledWith({ mode: "start" })
    expect(sessionMocks.resolveActiveTaskId).toHaveBeenCalledWith(client)
    expect(client.request).toHaveBeenCalledWith(
      "tab.open",
      expect.objectContaining({
        taskId: "task-42",
        title: "Logs",
        placement: "split",
      }),
    )
    const script = (client.request.mock.calls.find(([name]) => name === "tab.open")?.[1] as { argv: string[] })
      .argv[2] as string
    expect(script).toContain("'ROVE_MOD_TASK_ID=task-42'")
    expect(JSON.parse(output.join("\n"))).toMatchObject({
      ok: true,
      clients: 0,
      pane: "example.logs",
      taskId: "task-42",
      title: "Logs",
    })
  })
})

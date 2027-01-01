import { type MockInstance, afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const spies = vi.hoisted(() => ({
  completions: vi.fn(async () => {}),
  exportCmd: vi.fn(async () => {}),
  repo: vi.fn(async () => {}),
  api: vi.fn(async () => {}),
  update: vi.fn(async () => {}),
  theme: vi.fn(async () => {}),
  feedback: vi.fn(async () => {}),
  daemon: vi.fn(async () => {}),
  doctor: vi.fn(async () => {}),
  reset: vi.fn(async () => {}),
  skill: vi.fn(async () => {}),
  web: vi.fn(async () => {}),
  hook: vi.fn(async () => {}),
  addRemote: vi.fn(async () => {}),
  openDirectory: vi.fn(async () => {}),
  startTui: vi.fn(async () => {}),
  pendingWelcomeInstalls: vi.fn(() => {}),
}))

vi.mock("../../src/cli/commands/completions-cmd.ts", () => ({ runCompletionsSubcommand: spies.completions }))
vi.mock("../../src/cli/commands/export-cmd.ts", () => ({ runExportSubcommand: spies.exportCmd }))
vi.mock("../../src/cli/commands/repo-cmd.ts", () => ({ runRepoSubcommand: spies.repo }))
vi.mock("@sma1lboy/rove-api/cli/api-cmd.ts", () => ({ runApiSubcommand: spies.api }))
vi.mock("../../src/cli/commands/update.ts", () => ({ runUpdateSubcommand: spies.update }))
vi.mock("../../src/cli/theme.ts", () => ({ runThemeSubcommand: spies.theme }))
vi.mock("../../src/cli/commands/feedback-cmd.ts", () => ({ runFeedbackSubcommand: spies.feedback }))
vi.mock("../../src/cli/daemon/daemon-cmd.ts", () => ({ runDaemonSubcommand: spies.daemon }))
vi.mock("../../src/cli/doctor/doctor-cmd.ts", () => ({ runDoctorSubcommand: spies.doctor }))
vi.mock("../../src/cli/commands/reset-cmd.ts", () => ({ runResetSubcommand: spies.reset }))
vi.mock("../../src/cli/commands/skill-cmd.ts", () => ({ runSkillSubcommand: spies.skill }))
vi.mock("../../src/cli/web-cmd.ts", () => ({ runWebSubcommand: spies.web }))
vi.mock("@sma1lboy/rove-api/cli/hook-cmd.ts", () => ({ runHookSubcommand: spies.hook }))
vi.mock("../../src/cli/machine/add-remote.ts", () => ({ runAddRemote: spies.addRemote }))
vi.mock("../../src/cli/commands/open-dir-cmd.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/cli/commands/open-dir-cmd.ts")>()),
  runOpenDirectory: spies.openDirectory,
}))
vi.mock("../../src/cli/onboarding/onboarding.ts", () => ({ runPendingWelcomeInstalls: spies.pendingWelcomeInstalls }))
vi.mock("../../src/tui/index.tsx", () => ({ startTui: spies.startTui }))

let originalArgv: string[]
let exitSpy: ReturnType<typeof vi.fn>
let errorSpy: MockInstance

const streams = [process.stdin, process.stdout] as { isTTY?: boolean }[]
const ownTty = streams.map((stream) => stream.isTTY)
const setTty = (stdin: boolean | undefined, stdout: boolean | undefined) => {
  for (const [i, isTTY] of [stdin, stdout].entries())
    Object.defineProperty(streams[i], "isTTY", { value: isTTY, configurable: true, writable: true })
}

async function runCli(...args: string[]): Promise<void> {
  process.argv = ["bun", "/rove/src/cli/index.ts", ...args]
  vi.resetModules()
  const { cliDone } = await import("../../src/cli/index.ts")
  await cliDone.catch(() => {})
}

beforeEach(() => {
  originalArgv = process.argv
  setTty(true, true)
  let exited = false
  exitSpy = vi.fn((code?: number) => {
    if (exited) return
    exited = true
    throw new Error(`process.exit(${code}) sentinel`)
  })
  vi.spyOn(process, "exit").mockImplementation(exitSpy as unknown as typeof process.exit)
  vi.spyOn(console, "log").mockImplementation(() => {})
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(process.stdout, "write").mockImplementation(() => true)
  vi.spyOn(process.stderr, "write").mockImplementation(() => true)
})

afterEach(() => {
  process.argv = originalArgv
  setTty(ownTty[0], ownTty[1])
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe("version, help, launch, and unknown commands", () => {
  test("a first run still launches the TUI, and deferred welcome installs wait for the process to exit", async () => {
    await runCli()
    await vi.waitFor(() => expect(process.listeners("exit")).toContain(spies.pendingWelcomeInstalls))
    expect(spies.startTui).toHaveBeenCalled()
    process.removeListener("exit", spies.pendingWelcomeInstalls)
  })

  test.each([
    ["no input terminal", false, true, []],
    ["output to a file", true, undefined, []],
    ["a directory and no terminal", undefined, undefined, ["."]],
  ])("%s: says so and ends instead of drawing where nobody can see or leave it", async (_name, input, output, args) => {
    setTty(input, output)
    await runCli(...args)
    expect(exitSpy).toHaveBeenCalledWith(2)
    expect(String(errorSpy.mock.calls[0]?.[0])).toContain("needs a terminal")
    expect(spies.startTui).not.toHaveBeenCalled()
    expect(spies.openDirectory).not.toHaveBeenCalled()
  })

  test.each(["--tmux", "--puretui", "reload", "kill-sessions"])(
    "retired surface %s is an unknown command",
    async (command) => {
      await runCli(command)
      expect(errorSpy).toHaveBeenCalledWith(`rove: unknown command '${command}'`)
      expect(exitSpy).toHaveBeenCalledWith(2)
      expect(spies.startTui).not.toHaveBeenCalled()
    },
  )
})

describe("public subcommand routing", () => {
  test.each([".", "..", "./x", "/abs/path", "~/x"])("rove %s routes to open-directory", async (arg) => {
    await runCli(arg)
    expect(spies.openDirectory).toHaveBeenCalledWith(arg)
    expect(exitSpy).not.toHaveBeenCalled()
  })

  test("rove web routes identically to rove --web", async () => {
    await runCli("web", "--port", "8080")
    expect(spies.web).toHaveBeenCalledWith(["--port", "8080"])
    expect(exitSpy).not.toHaveBeenCalled()
  })

  test("a bare word is still an unknown command, not a directory guess", async () => {
    await runCli("statsu")
    expect(spies.openDirectory).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledWith("rove: unknown command 'statsu'")
    expect(exitSpy).toHaveBeenCalledWith(2)
  })
})

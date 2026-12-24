import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { type Server, createServer } from "node:net"
import { availableParallelism, tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { VERB_LOADERS } from "@sma1lboy/rove-api/cli/api/verbs/verb-loader.ts"
import { SUBCOMMAND_VERBS, TOP_LEVEL_SUBCOMMANDS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { defaultUiPrefsStatePath } from "@sma1lboy/rove-daemon/daemon/infra/product-paths.ts"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { commandHelp } from "../../src/cli/help/command-help.ts"
import { DYNAMIC_COMMANDS } from "../../src/cli/index-commands.ts"
import { topLevelUsage } from "../../src/cli/usage.ts"

const CLI = resolve(__dirname, "../../src/cli/rove.ts")

const PASSES_EVERYTHING_ON = "_tmux-shim"

const commands = [...new Set([...TOP_LEVEL_SUBCOMMANDS, ...DYNAMIC_COMMANDS.keys(), "--web", "--skill"])].filter(
  (command) => command !== PASSES_EVERYTHING_ON,
)
const twoLevel = [
  ...Object.entries(SUBCOMMAND_VERBS).flatMap(([command, verbs]) => verbs.map((verb) => [command, verb])),
  ...Object.keys(VERB_LOADERS).map((verb) => ["api", verb]),
  ["pty-host", "handoff"],
  ["hook", "setup"],
  ["hook", "cleanup"],
  ["daemon", "autostart", "on"],
  ["machine", "sandbox", "new", "e2b"],
  ["inbox", "token", "add"],
  ["mod", "action", "list"],
  ["mod", "pane", "open"],
  ["web", "--install"],
  ["add", "--remote"],
]
const invocations = [
  ...commands.flatMap((c) => [
    [c, "--help"],
    [c, "-h"],
  ]),
  ...twoLevel.map((words) => [...words, "--help"]),
]

interface Ran {
  readonly code: number | null
  readonly stdout: string
  readonly stderr: string
}

let root: string
let emptyHome: string
let server: Server
let connections = 0

function run(args: readonly string[], home = emptyHome): Promise<Ran> {
  return new Promise((done) => {
    const child = spawn("bun", ["--conditions=browser", CLI, ...args], {
      cwd: home,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30_000,
      killSignal: "SIGKILL",
      env: {
        PATH: process.env.PATH,
        HOME: home,
        USERPROFILE: home,
        TMPDIR: home,
        ROVE_HOME_DIR: home,
        ROVE_DAEMON_SOCKET_PATH: join(root, "d.sock"),
        ROVE_PTY_SOCKET_PATH: join(root, "d.sock"),
        BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
      },
    })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => {
      stdout += chunk
    })
    child.stderr.on("data", (chunk) => {
      stderr += chunk
    })
    child.on("close", (code) => done({ code, stdout, stderr }))
  })
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "rhelp-"))
  emptyHome = join(root, "home")
  mkdirSync(emptyHome)
  server = createServer((socket) => {
    connections += 1
    socket.destroy()
  })
  await new Promise<void>((done) => server.listen(join(root, "d.sock"), done))
})

afterAll(async () => {
  await new Promise((done) => server.close(done))
  rmSync(root, { recursive: true, force: true })
})

describe("asking for help", () => {
  it("only prints usage, for every command and verb there is", async () => {
    const failures: string[] = []
    const queue = [...invocations]
    const worker = async () => {
      for (let args = queue.shift(); args; args = queue.shift()) {
        const { code, stdout, stderr } = await run(args)
        const name = `rove ${args.join(" ")}`
        if (code !== 0) failures.push(`${name}: exit ${code} ${stderr.slice(0, 200)}`)
        else if (stderr) failures.push(`${name}: stderr ${stderr.slice(0, 200)}`)
        else if (stdout.trim() === topLevelUsage())
          failures.push(`${name}: has no usage of its own in help/command-help.ts`)
        else if (!stdout.includes(`rove ${args[0]?.replace(/^--/, "")}`))
          failures.push(`${name}: ${stdout.slice(0, 200)}`)
        const left = readdirSync(emptyHome)
        if (left.length > 0) failures.push(`${name}: left ${left.join(", ")} in the home directory`)
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, worker))
    expect(failures).toEqual([])
    expect(connections).toBe(0)
  }, 300_000)

  it.each([
    ["machine", "exec", "deck", "ls --help"],
    ["machine", "exec", "deck", "ls", "--help"],
    ["machine", "exec", "deck", "--", "ls", "-h"],
    ["machine", "sandbox-exec", "sb-1", "ls", "--help"],
    ["mod", "action", "invoke", "a.b", "--help"],
    ["_tmux-shim", "split-window", "-h"],
    [PASSES_EVERYTHING_ON, "-h"],
    ["_headless", "claude", "--help"],
    ["feedback", "--title", "flag", "--body", "-h"],
    ["api", "send", "--prompt", "--help prints nothing", "stray"],
    ["api", "send", "--prompt", "-h", "--task-id"],
    ["api", "send", "--prompt", "-h"],
    ["api", "send", "--prompt=--help"],
  ])("leaves a flag meant for something else alone: %s %s %s %s", async (...args) => {
    expect(await commandHelp(args)).toBeNull()
  })

  it("leaves a damaged settings file as it is", async () => {
    const dir = join(root, "damaged")
    const file = defaultUiPrefsStatePath(dir)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, "{ not json")
    for (const args of [
      ["update", "--help"],
      ["api", "routine-create", "--help"],
    ]) {
      const { code, stdout } = await run(args, dir)
      expect(code).toBe(0)
      expect(stdout).toContain(`rove ${args[0]}`)
    }
    expect(readdirSync(dirname(file))).toEqual([basename(file)])
    expect(readFileSync(file, "utf8")).toBe("{ not json")
  })

  it("does not swallow --help in a command sent to another machine", async () => {
    const { code, stdout, stderr } = await run(["machine", "exec", "deck", "ls --help"])
    expect(stderr).toContain('no machine named "deck"')
    expect(stdout).toBe("")
    expect(code).toBe(255)
  })

  it("prints the general usage, and runs nothing, for a command without its own", async () => {
    expect(await commandHelp(["brand-new", "--help"])).toBe(topLevelUsage())
  })
})

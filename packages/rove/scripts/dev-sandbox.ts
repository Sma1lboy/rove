import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { mkdir } from "node:fs/promises"
import { dirname, join } from "node:path"
import { readRoveEnv } from "@sma1lboy/rove-daemon/compat-env.ts"
import { defaultTasksIndexPath, resolveDaemonHomeDir } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { stopDaemonProcess } from "@sma1lboy/rove-daemon/daemon/runtime/lifecycle.ts"
import { SANDBOX_WATCH_ENV } from "@sma1lboy/rove-daemon/daemon/worktree/sandbox-watch.ts"
import { setBuiltinModInstalled } from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import { modStateDir } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { parseSandboxArgs } from "./dev-sandbox-args.ts"
import { sandboxChildEnv, sandboxRuntimePaths } from "./dev-sandbox-env.ts"
import {
  LEASE_HEARTBEAT_MS,
  dropLease,
  expiredLeases,
  isThrowawayHome,
  leasePath,
  touchLease,
} from "./dev-sandbox-lease.ts"
import { createTaskWithChatTab } from "./fixture-core.ts"

function usageError(err: unknown): never {
  console.error(err instanceof Error ? err.message : String(err))
  console.error("usage: bun run scripts/dev-sandbox.ts [--name <x>] [run [rove argv…]|reset|home|smoketest|sweep]")
  process.exit(2)
}

async function gitCommonDir(): Promise<string> {
  const proc = Bun.spawn(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], {
    stdout: "pipe",
    stderr: "inherit",
  })
  const stdout = await new Response(proc.stdout).text()
  const code = await proc.exited
  if (code !== 0) process.exit(code)
  return stdout.trim()
}

async function sandboxBase(): Promise<string> {
  return join(dirname(await gitCommonDir()), "packages", "rove", ".dev-sandbox")
}

function sandboxHome(base: string, name?: string): string {
  const explicit = readRoveEnv("SANDBOX_HOME_DIR")?.trim()
  if (explicit) return explicit
  return name ? join(base, "named", name, "home") : join(base, "home")
}

let parsed: ReturnType<typeof parseSandboxArgs>
try {
  parsed = parseSandboxArgs(process.argv.slice(2))
} catch (err) {
  usageError(err)
}
const { mode, name, roveArgs } = parsed
const base = await sandboxBase()
const home = sandboxHome(base, name)
const leases = join(base, "leases")

async function stopSandbox(target: string): Promise<boolean> {
  const paths = sandboxRuntimePaths(target)
  const daemon = await stopDaemonProcess(paths.daemonSocket, paths.daemonPidPath, { homeDir: target })
  const pty = await stopDaemonProcess(paths.ptySocket, paths.ptyPidPath, { force: true, homeDir: target })
  return ![daemon.method, pty.method].some((method) => method === "refused" || method === "survived")
}

async function sweepSandboxes(): Promise<void> {
  for (const lease of expiredLeases(leases, Date.now())) {
    if (await stopSandbox(lease.home)) {
      dropFixtureRepo(lease.home)
      rmSync(lease.path, { force: true })
      console.error(`[rove dev:sandbox] stopped idle sandbox ${lease.home}`)
    } else {
      console.error(`[rove dev:sandbox] idle sandbox refused to stop: ${lease.home}`)
    }
  }
}

if (mode === "sweep") {
  await sweepSandboxes()
  process.exit(0)
}

if (mode === "home") {
  console.log(home)
  process.exit(0)
}

await mkdir(home, { recursive: true })
const label = name ? `dev:sandbox ${name}` : "dev:sandbox"
console.error(`[rove ${label}] home: ${home}`)

const leased = isThrowawayHome(home, base)
const ownerTask = readRoveEnv("TASK_ID")?.trim()
const watch: Record<string, string> = {
  [`ROVE_${SANDBOX_WATCH_ENV.codeDir}`]: dirname(import.meta.dir),
  ...(leased ? { [`ROVE_${SANDBOX_WATCH_ENV.lease}`]: leasePath(leases, home) } : {}),
  ...(ownerTask
    ? {
        [`ROVE_${SANDBOX_WATCH_ENV.ownerTask}`]: ownerTask,
        [`ROVE_${SANDBOX_WATCH_ENV.ownerTasks}`]: defaultTasksIndexPath(resolveDaemonHomeDir()),
      }
    : {}),
}
const env = sandboxChildEnv(home, process.env, watch)

if (mode === "reset") {
  await stopSandbox(home)
  dropLease(leases, home)
  dropFixtureRepo(home)
  console.error(`[rove ${label}] stopped daemon and PTY host`)
  process.exit(0)
}

if (leased) touchLease(leases, home)
await sweepSandboxes()

function runRove(argv: readonly string[], stdio: "inherit" | "pipe" = "inherit"): { code: number; stdout: string } {
  const r = spawnSync(process.execPath, ["--conditions=browser", "./src/cli/rove.ts", ...argv], {
    cwd: process.cwd(),
    env,
    encoding: "utf8",
    stdio: stdio === "inherit" ? "inherit" : ["ignore", "pipe", "inherit"],
    timeout: mode === "smoketest" ? 120_000 : undefined,
  })
  return { code: r.status ?? 1, stdout: (r.stdout as string | null) ?? "" }
}

function fixtureRepo(home: string): string {
  const dir = join(home, "fixture-repo")
  if (existsSync(join(dir, ".git"))) return dir
  mkdirSync(dir, { recursive: true })
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" }
  const git = (args: string[]): void => {
    const r = spawnSync("git", args, { cwd: dir, env, encoding: "utf8" })
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed in the sandbox fixture: ${r.stderr}`)
  }
  git(["init", "-b", "main"])
  writeFileSync(join(dir, "README.md"), "# sandbox fixture\n\nThrowaway repo for `dev:sandbox seed`.\n")
  writeFileSync(join(dir, "package.json"), '{\n  "name": "sandbox-fixture",\n  "private": true\n}\n')
  git(["add", "-A"])
  git(["-c", "user.email=sandbox@rove.invalid", "-c", "user.name=rove sandbox", "commit", "-m", "init"])
  return dir
}

function dropFixtureRepo(home: string): void {
  rmSync(join(home, "fixture-repo"), { recursive: true, force: true })
}

async function seed(): Promise<never> {
  const repo = fixtureRepo(home)
  const TASKS: readonly { title: string; prompt: string }[] = [
    { title: "Trace the engine handshake", prompt: "In one line: what does this repo do?" },
    { title: "Audit the daemon's restart path", prompt: "In one line: name the package manager this repo uses." },
    { title: "Tidy the sidebar keybindings", prompt: "In one line: what runtime does this repo target?" },
  ]
  const listed = JSON.parse(runRove(["api", "list"], "pipe").stdout || "{}") as {
    tasks?: { title?: string }[]
  }
  const existing = new Set((listed.tasks ?? []).map((task) => task.title))

  for (const task of TASKS) {
    if (existing.has(task.title)) {
      console.error(`[rove ${label}] reusing ${task.title}`)
      continue
    }
    createTaskWithChatTab(
      "./src/cli/rove.ts",
      { title: task.title, repo, prompt: task.prompt, command: "claude" },
      process.cwd(),
      env,
      ["--conditions=browser"],
    )
    console.error(`[rove ${label}] seeded ${task.title}`)
  }
  console.error(`[rove ${label}] seeded ${TASKS.length} task(s) with chat tabs`)
  process.exit(0)
}

if (mode === "seed") await seed()

async function smoketest(): Promise<never> {
  const repoRoot = dirname(await gitCommonDir())
  const exampleDir = join(repoRoot, "packages", "rove-mod-sdk", "examples", "hello-events")
  const linked = runRove(["mod", "link", exampleDir])
  if (linked.code !== 0) {
    console.error(`[rove ${label}] SMOKETEST FAIL -- mod link exited ${linked.code}`)
    process.exit(1)
  }
  const eventsFile = join(modStateDir("examples.hello-events", home), "events.jsonl")

  const repo = join(home, "smoke-repo")
  if (!existsSync(join(repo, ".git"))) {
    await mkdir(repo, { recursive: true })
    for (const args of [
      ["init", "-q"],
      ["config", "user.email", "smoke@sandbox.local"],
      ["config", "user.name", "smoke"],
    ]) {
      const r = spawnSync("git", args, { cwd: repo, encoding: "utf8" })
      if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`)
    }
  }

  const seen = async (event: string): Promise<boolean> => {
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline) {
      try {
        const lines = readFileSync(eventsFile, "utf8").trim().split("\n")
        if (lines.map((l) => JSON.parse(l) as { event: string }).some((e) => e.event === event)) return true
      } catch {}
      await new Promise((r) => setTimeout(r, 250))
    }
    return false
  }
  const fail = (why: string): never => {
    console.error(`[rove ${label}] SMOKETEST FAIL -- ${why}`)
    console.error(`[rove ${label}] check ${join(home, ".rove", "daemon.log")} and the mod's log.jsonl`)
    process.exit(1)
  }

  await stopSandbox(home)
  mkdirSync(dirname(eventsFile), { recursive: true })
  writeFileSync(eventsFile, "")

  const added = runRove(
    [
      "api",
      "add",
      "--repo",
      repo,
      "--title",
      `smoke ${Date.now()}`,
      "--start",
      "--command",
      "bash --norc --noprofile -i",
    ],
    "pipe",
  )
  if (added.code !== 0) fail(`api add exited ${added.code}`)
  if (!(await seen("task.created"))) fail(`no task.created in ${eventsFile} after 15s`)

  setBuiltinModInstalled("kanban", true, home)
  const created = runRove(["api", "issue-create", "--repo", repo, "--title", `smoke ${Date.now()}`], "pipe")
  if (created.code !== 0) fail(`issue-create exited ${created.code}`)
  if (!(await seen("issue.changed"))) fail(`no issue.changed in ${eventsFile} after 15s`)

  console.log(
    `[rove ${label}] SMOKETEST PASS -- task.created + issue.changed reached examples.hello-events (${eventsFile})`,
  )
  await stopSandbox(home)
  process.exit(0)
}

if (mode === "smoketest") await smoketest()

if (leased) setInterval(() => touchLease(leases, home), LEASE_HEARTBEAT_MS)
const child = Bun.spawn([process.execPath, "--conditions=browser", "./src/cli/rove.ts", ...roveArgs], {
  cwd: process.cwd(),
  env,
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
})
process.exit(await child.exited)

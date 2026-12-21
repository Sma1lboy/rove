import { execFileSync } from "node:child_process"
import { readlinkSync } from "node:fs"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join, resolve, sep } from "node:path"
import { setRoveEnv } from "@sma1lboy/rove-daemon/compat-env.ts"
import { windowsPipePath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"

type HomePolicy = "redirect" | "keep"

type FixturePorts = {
  webPort?: number
  ptyPort?: number
}

export type FixturePaths = {
  root: string
  home: string
  repo: string
  configDir: string
  daemonSocket: string
  ptySocket: string
  daemonPidPath: string
  ptyPidPath: string
}

export type FixtureEnvConfig = {
  root: string
  home: string
  ports: FixturePorts
  homePolicy: HomePolicy
  parentEnv?: NodeJS.ProcessEnv
  extra?: Record<string, string>
}

type RepoCommit = {
  message: string
  paths: readonly string[]
}

type RepoFile = {
  path: string
  body: string
}

export type TaskSeed = {
  title: string
  repo: string
  prompt: string
  command?: string
}

/** @public */
export function fixturePortBase(base: number): FixturePorts {
  return { webPort: base, ptyPort: base + 1 }
}

export function fixtureRuntimePaths(home: string): Omit<FixturePaths, "root" | "repo"> {
  const runtime = join(home, ".rove")
  return {
    home,
    configDir: join(home, ".config"),
    daemonSocket: join(runtime, "daemon.sock"),
    ptySocket: process.platform === "win32" ? windowsPipePath(home, "pty") : join(runtime, "pty.sock"),
    daemonPidPath: join(runtime, "daemon.pid"),
    ptyPidPath: join(runtime, "pty.pid"),
  }
}

/** @public */
export function fixturePaths(root: string, repoName: string): FixturePaths {
  const { home, ...paths } = fixtureRuntimePaths(join(root, "home"))
  return { root, home, repo: join(root, repoName), ...paths }
}

/** @public */
export const CLAUDE_MARKERS: readonly string[] = [
  "CLAUDECODE",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_EXECPATH",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_PID",
  "CLAUDE_EFFORT",
]

const FIXTURE_SCRUBBED_SUFFIXES: readonly string[] = [
  "DAEMON_SOCKET_PATH",
  "DAEMON_PID_PATH",
  "PTY_SOCKET_PATH",
  "PTY_PID_PATH",
  "TASK_ID",
  "TAB_ID",
  "TERMINAL_PTY",
  "HOME_DIR",
  "SANDBOX_HOME_DIR",
  "SANDBOX_CODE_DIR",
  "SANDBOX_LEASE",
  "SANDBOX_OWNER_TASK",
  "SANDBOX_OWNER_TASKS",
  "WEB_PORT",
  "PTY_PORT",
]

const ENGINE_HOME_OVERRIDES: readonly string[] = [
  "CLAUDE_CONFIG_DIR",
  "CODEX_HOME",
  "COPILOT_HOME",
  "KIMI_CODE_HOME",
  "PI_CODING_AGENT_DIR",
]

function scrubFixtureEnv(parent: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(parent)) {
    if (value === undefined) continue
    if (CLAUDE_MARKERS.includes(key)) continue
    const suffix = key.startsWith("ROVE_") ? key.slice(5) : key.startsWith("ROVE_") ? key.slice(5) : null
    if (suffix !== null && FIXTURE_SCRUBBED_SUFFIXES.includes(suffix)) continue
    out[key] = value
  }
  return out
}

/** @public */
export const FIXTURE_WEB_TOKEN = "rove-fixture-web-token"

/** @public */
export function fixtureAuthHeaders(): Record<string, string> {
  return { authorization: `Bearer ${FIXTURE_WEB_TOKEN}` }
}

/** @public */
export async function writeFixtureWebToken(home: string): Promise<void> {
  const dir = join(home, ".rove")
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, "web-token"), FIXTURE_WEB_TOKEN, { mode: 0o600 })
}

export function buildFixtureEnv(config: FixtureEnvConfig): Record<string, string> {
  const env = scrubFixtureEnv(config.parentEnv ?? process.env)
  env.TERM = "xterm-256color"
  env.COLORTERM = "truecolor"

  if (config.homePolicy === "redirect") {
    env.HOME = config.home
    env.USERPROFILE = config.home
    env.XDG_CONFIG_HOME = join(config.home, ".config")
    env.XDG_DATA_HOME = join(config.home, ".local", "share")
    env.XDG_STATE_HOME = join(config.home, ".local", "state")
    env.XDG_CACHE_HOME = join(config.home, ".cache")
    env.XDG_RUNTIME_DIR = join(config.home, ".runtime")
    for (const name of ENGINE_HOME_OVERRIDES) delete env[name]
  }

  const runtime = join(config.home, ".rove")
  setRoveEnv("HOME_DIR", config.home, env)
  setRoveEnv("SANDBOX_HOME_DIR", config.home, env)
  if (config.ports.webPort !== undefined) setRoveEnv("WEB_PORT", String(config.ports.webPort), env)
  if (config.ports.ptyPort !== undefined) setRoveEnv("PTY_PORT", String(config.ports.ptyPort), env)

  setRoveEnv("DAEMON_SOCKET_PATH", join(runtime, "daemon.sock"), env)
  setRoveEnv("PTY_SOCKET_PATH", fixtureRuntimePaths(config.home).ptySocket, env)
  setRoveEnv("DAEMON_PID_PATH", join(runtime, "daemon.pid"), env)
  setRoveEnv("PTY_PID_PATH", join(runtime, "pty.pid"), env)

  env.VITE_ROVE_WEB_TOKEN = FIXTURE_WEB_TOKEN

  if (config.extra) Object.assign(env, config.extra)
  return env
}

export function assertFixtureIsolation(home: string, fixtureRoot: string): void {
  const legacy = join(home, ".rove", "daemon.sock")
  let target: string
  try {
    target = readlinkSync(legacy)
  } catch {
    return
  }
  const resolved = resolve(dirname(legacy), target)
  if (!resolved.startsWith(fixtureRoot + sep) && resolved !== fixtureRoot) {
    throw new Error(
      `fixture isolation breach: ${legacy} -> ${resolved} (outside ${fixtureRoot}). Some process bound a daemon while *_HOME_DIR named this fixture but the socket did not. Remove that link and re-run; every fixture caller must pin *_SOCKET_PATH.`,
    )
  }
}

/** @public */
export function runInFixture(
  command: string,
  args: readonly string[],
  cwd: string,
  env: Record<string, string>,
): string {
  return execFileSync(command, [...args], { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
}

/** @public */
export function runRoveApi(
  cliPath: string,
  args: readonly string[],
  cwd: string,
  env: Record<string, string>,
): unknown {
  return JSON.parse(runInFixture("bun", [cliPath, "api", ...args], cwd, env))
}

type RepoIdentity = {
  email: string
  name: string
}

const DEFAULT_REPO_IDENTITY: RepoIdentity = { email: "fixture@rove.local", name: "Rove Fixture" }

/** @public — imported across the package boundary by `packages/rove-harness/e2e/*`, which knip's `packages/rove` project scope cannot see. Do not un-export. */
export async function seedGitRepo(
  repoDir: string,
  files: readonly RepoFile[],
  commits: readonly RepoCommit[],
  env: Record<string, string>,
  identity: RepoIdentity = DEFAULT_REPO_IDENTITY,
): Promise<void> {
  await mkdir(repoDir, { recursive: true })
  runInFixture("git", ["init", "-q"], repoDir, env)
  runInFixture("git", ["config", "user.email", identity.email], repoDir, env)
  runInFixture("git", ["config", "user.name", identity.name], repoDir, env)
  const bodies = new Map(files.map((file) => [file.path, file.body]))
  for (const commit of commits) {
    for (const path of commit.paths) {
      const body = bodies.get(path)
      if (body === undefined) throw new Error(`seed commit references unknown file: ${path}`)
      await mkdir(dirname(join(repoDir, path)), { recursive: true })
      await writeFile(join(repoDir, path), body)
    }
    runInFixture("git", ["add", ...commit.paths], repoDir, env)
    runInFixture("git", ["commit", "-q", "-m", commit.message], repoDir, env)
  }
}

export function createTaskWithChatTab(
  cliPath: string,
  task: TaskSeed,
  cwd: string,
  env: Record<string, string>,
  execArgs: readonly string[] = [],
): string {
  const command = task.command ?? "claude"
  const added = runRoveApiWithExecArgs(
    cliPath,
    ["add", "--repo", task.repo, "--title", task.title, "--command", command, "--start"],
    cwd,
    env,
    execArgs,
  ) as {
    taskId?: string
  }
  if (!added.taskId) throw new Error(`fixture task not created: ${task.title}`)
  runRoveApiWithExecArgs(
    cliPath,
    ["send", "--task-id", added.taskId, "--plain", "--prompt", task.prompt],
    cwd,
    env,
    execArgs,
  )
  return added.taskId
}

function runRoveApiWithExecArgs(
  cliPath: string,
  args: readonly string[],
  cwd: string,
  env: Record<string, string>,
  execArgs: readonly string[],
): unknown {
  const out = runInFixture("bun", [...execArgs, cliPath, "api", ...args], cwd, env)
  return JSON.parse(out)
}

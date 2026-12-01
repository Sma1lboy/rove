/**
 * Shared isolation and seeding primitives for Rove test/dev fixtures.
 *
 * Three fixtures build an isolated Rove home, seed a throwaway git repo, and
 * create tasks with real chat tabs. They legitimately differ on `HOME` policy:
 * README capture and the dev sandbox keep the operator's HOME so the real engine
 * finds credentials, while CI visual tests redirect HOME for determinism.
 * This module makes that policy explicit and pins every runtime path so a stray
 * inherited override cannot attach a fixture to the operator's live daemon.
 */

import { execFileSync } from "node:child_process"
import { readlinkSync } from "node:fs"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join, resolve, sep } from "node:path"
import { setRoveEnv } from "@sma1lboy/rove-daemon/compat-env"
import { windowsPipePath } from "@sma1lboy/rove-daemon/daemon/paths"

type HomePolicy = "redirect" | "keep"

type FixturePorts = {
  /** Vite, serving the harness page. */
  webPort?: number
  /** The harness PTY sidecar. */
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

/**
 * Canonical ports for a fixture: Vite + the PTY sidecar. Two, not three — the
 * daemon has no listener to give a port to, it is reached over its socket.
 *
 * @public — imported across the package boundary by `packages/rove-harness/e2e/*`, which knip's `packages/rove` project scope cannot see. Do not un-export.
 */
export function fixturePortBase(base: number): FixturePorts {
  return { webPort: base, ptyPort: base + 1 }
}

/** Runtime paths under a given fixture home. */
export function fixtureRuntimePaths(home: string): Omit<FixturePaths, "root" | "repo"> {
  const runtime = join(home, ".rove")
  return {
    home,
    configDir: join(home, ".config"),
    daemonSocket: join(runtime, "daemon.sock"),
    // The Windows PTY host runs under node, which cannot bind AF_UNIX there;
    // pin the same per-home named pipe the product would pick on its own.
    ptySocket: process.platform === "win32" ? windowsPipePath(home, "pty") : join(runtime, "pty.sock"),
    daemonPidPath: join(runtime, "daemon.pid"),
    ptyPidPath: join(runtime, "pty.pid"),
  }
}

/**
 * Paths every isolated fixture derives from its scratch root.
 *
 * @public — imported across the package boundary by `packages/rove-harness/e2e/*`, which knip's `packages/rove` project scope cannot see. Do not un-export.
 */
export function fixturePaths(root: string, repoName: string): FixturePaths {
  const { home, ...paths } = fixtureRuntimePaths(join(root, "home"))
  return { root, home, repo: join(root, repoName), ...paths }
}

/**
 * Claude Code marks its own child processes (`CLAUDECODE`,
 * `CLAUDE_CODE_CHILD_SESSION`, …). A fixture driven from inside a Rove task —
 * i.e. from inside Claude Code — leaks those markers down to the engine under
 * test, which then boots with "Transcript saving is off" and writes no session
 * file at all. The engine-owned history the chat pane renders comes from that
 * file, so the seeded workspace degrades to a raw terminal.
 *
 * @public — imported across the package boundary by `packages/rove-harness/e2e/*`, which knip's `packages/rove` project scope cannot see. Do not un-export.
 */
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

/**
 * Ambient names that would drag a fixture onto the operator's daemon or pin it
 * to the operator's session identity. Inherited values for these must be
 * dropped before stamping the fixture's own.
 */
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
  "WEB_PORT",
  "PTY_PORT",
]

/** The env names in `vendor-home.ts` that move an engine's config directory off `$HOME`. */
const ENGINE_HOME_OVERRIDES: readonly string[] = [
  "CLAUDE_CONFIG_DIR",
  "CODEX_HOME",
  "COPILOT_HOME",
  "KIMI_CODE_HOME",
  "PI_CODING_AGENT_DIR",
]

/** Remove inherited markers and path/session overrides from a parent env. */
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

/**
 * Bearer token for a fixture's PTY sidecar.
 *
 * The sidecar's WebSocket — the one that spawns the harness TUI — requires it.
 * Fixtures pin it instead of letting the daemon mint one so the participants
 * agree without ordering games: setup writes the file first (`ensureWebToken`
 * reuses an existing one), Vite hands the same value to the browser through
 * `VITE_ROVE_WEB_TOKEN`, and teardown can still reach `/pty/close` on a gated
 * sidecar.
 *
 * Safe to hard-code: a fixture home is a throwaway under `.scratch/`,
 * loopback-bound, and deleted at teardown. Production mints 32 random bytes.
 *
 * @public — imported across the package boundary by `packages/rove-harness/e2e/*`, which knip's `packages/rove` project scope cannot see. Do not un-export.
 */
export const FIXTURE_WEB_TOKEN = "rove-fixture-web-token"

/** `Authorization` for a fixture's own PTY-sidecar calls (teardown closes).
 *
 *  @public — imported across the package boundary by `packages/rove-harness/e2e/*`, which knip's `packages/rove` project scope cannot see. Do not un-export. */
export function fixtureAuthHeaders(): Record<string, string> {
  return { authorization: `Bearer ${FIXTURE_WEB_TOKEN}` }
}

/** Pin the fixture home's web token. Call before anything can start its
 *  daemon — `ensureWebToken` only mints when the file is absent.
 *
 *  @public — imported across the package boundary by `packages/rove-harness/e2e/*`, which knip's `packages/rove` project scope cannot see. Do not un-export. */
export async function writeFixtureWebToken(home: string): Promise<void> {
  const dir = join(home, ".rove")
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, "web-token"), FIXTURE_WEB_TOKEN, { mode: 0o600 })
}

/**
 * Build a fixture child environment whose isolation invariants beat any
 * inherited production override. Both namespaces are stamped so a compatibility
 * alias can never outrank the fixture's own paths.
 */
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
    // An engine's config-home override outranks HOME: left in, the fixture reads and writes the operator's conversations.
    for (const name of ENGINE_HOME_OVERRIDES) delete env[name]
  }

  const runtime = join(config.home, ".rove")
  setRoveEnv("HOME_DIR", config.home, env)
  setRoveEnv("SANDBOX_HOME_DIR", config.home, env)
  if (config.ports.webPort !== undefined) setRoveEnv("WEB_PORT", String(config.ports.webPort), env)
  if (config.ports.ptyPort !== undefined) setRoveEnv("PTY_PORT", String(config.ports.ptyPort), env)

  // Pin sockets and pidfiles to the canonical fixture path. Deriving them from
  // HOME_DIR is not enough: `.rove/` is the pre-rename runtime dir, and every
  // daemon bind drops a compatibility symlink there (`compat-link.ts`). A
  // daemon that binds while *_HOME_DIR points at the fixture but without a
  // pinned socket leaves `<fixture>/.rove/daemon.sock` pointing at whatever
  // process bound last — sometimes the operator's real socket. An explicit
  // *_SOCKET_PATH override bypasses `runtimePath()` entirely.
  setRoveEnv("DAEMON_SOCKET_PATH", join(runtime, "daemon.sock"), env)
  setRoveEnv("PTY_SOCKET_PATH", fixtureRuntimePaths(config.home).ptySocket, env)
  setRoveEnv("DAEMON_PID_PATH", join(runtime, "daemon.pid"), env)
  setRoveEnv("PTY_PID_PATH", join(runtime, "pty.pid"), env)

  // Vite serves the SPA in every fixture stack, so the daemon never injects its
  // <meta> tag; this is the browser's only channel to the token.
  env.VITE_ROVE_WEB_TOKEN = FIXTURE_WEB_TOKEN

  if (config.extra) Object.assign(env, config.extra)
  return env
}

/**
 * Fail loudly if the legacy `.rove/daemon.sock` symlink under the fixture home
 * points outside the fixture root. Pinned sockets make the link inert for new
 * connections, so this is a tripwire for the state itself, not the connection.
 */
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

/**
 * Run a command in the fixture environment and return trimmed stdout.
 *
 * @public — imported across the package boundary by `packages/rove-harness/e2e/*`, which knip's `packages/rove` project scope cannot see. Do not un-export.
 */
export function runInFixture(
  command: string,
  args: readonly string[],
  cwd: string,
  env: Record<string, string>,
): string {
  return execFileSync(command, [...args], { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
}

/**
 * One `rove api` call through a given CLI path.
 *
 * @public — imported across the package boundary by `packages/rove-harness/e2e/*`, which knip's `packages/rove` project scope cannot see. Do not un-export.
 */
export function runRoveApi(
  cliPath: string,
  args: readonly string[],
  cwd: string,
  env: Record<string, string>,
): unknown {
  return JSON.parse(runInFixture("bun", [cliPath, "api", ...args], cwd, env))
}

/** Seed a throwaway git repo with the given files and commit sequence. */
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

/**
 * Create a task with its engine running, then give it a trivial prompt: enough to register a turn, not to
 * produce work. A task exists because a session started, so `add --start` boots the engine first.
 */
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
  // Do NOT pass --command on send: an explicit command overrides the
  // engineCommand.* setting stored in state.json, which is where hero-fixture
  // pins --setting-sources project. Use the task's vendor/default instead.
  //
  // No `--tab new` either: `send` targets the engine `--start` opened, and a
  // second one would leave the row with TWO identical engine children.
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

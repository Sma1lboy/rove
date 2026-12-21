import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { isProcessAlive } from "@sma1lboy/rove-daemon/daemon/runtime/lifecycle.ts"
import { BUILTIN_MOD_IDS, setBuiltinModInstalled } from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import { basename, join, relative, resolve, sep } from "node:path"
import {
  assertFixtureIsolation,
  buildFixtureEnv,
  fixturePaths,
  fixturePortBase,
  runInFixture,
  fixtureAuthHeaders,
  runRoveApi,
  seedGitRepo,
  writeFixtureWebToken,
  type FixturePaths,
  type FixturePorts,
} from "../../rove/scripts/fixture-core.ts"

const REPO_ROOT = resolve(import.meta.dirname, "../../..")
export const ROVE_DIR: string = join(REPO_ROOT, "packages", "rove")
export const ROVE_CLI = join(ROVE_DIR, "dist", "cli", "rove.js")
export const ROVE_SKILL = join(ROVE_DIR, "dist", "skills", "rove", "SKILL.md")

export const VISUAL_PORT_BASE = Number.parseInt(process.env.ROVE_VISUAL_PORT_BASE ?? "5273", 10)
const PORTS: FixturePorts = fixturePortBase(VISUAL_PORT_BASE)
export const VISUAL_WEB_PORT = PORTS.webPort!
export const VISUAL_PTY_PORT = PORTS.ptyPort!
export const VISUAL_RUN_ID = `p${VISUAL_PORT_BASE}`

export const VISUAL_ROOT = join(REPO_ROOT, ".scratch", `opentui-visual-${VISUAL_PORT_BASE}`)
const PATHS: FixturePaths = fixturePaths(VISUAL_ROOT, "fixture-repo")
export const VISUAL_HOME = PATHS.home
const VISUAL_REPO = PATHS.repo
const XDG_CONFIG_HOME = PATHS.configDir
const XDG_DATA_HOME = join(VISUAL_HOME, ".local", "share")
const XDG_STATE_HOME = join(VISUAL_HOME, ".local", "state")
const XDG_CACHE_HOME = join(VISUAL_HOME, ".cache")
const XDG_RUNTIME_DIR = join(VISUAL_HOME, ".runtime")

const VISUAL_TODAY = "2026-07-15"

const VISUAL_PTY_MAX_LIFETIME_MS = String(30 * 60 * 1000)

export { fixtureAuthHeaders }

export const VISUAL_ENV = buildFixtureEnv({
  root: VISUAL_ROOT,
  home: VISUAL_HOME,
  ports: PORTS,
  homePolicy: "redirect",
  extra: {
    ROVE_ISSUES_TODAY: VISUAL_TODAY,
    ROVE_PTY_MAX_LIFETIME_MS: VISUAL_PTY_MAX_LIFETIME_MS,
  },
})

export const VISUAL_PTY_COMMAND = `${[
  `HOME=${VISUAL_HOME}`,
  `XDG_CONFIG_HOME=${XDG_CONFIG_HOME}`,
  `ROVE_SANDBOX_HOME_DIR=${VISUAL_HOME}`,
  `ROVE_SANDBOX_HOME_DIR=${VISUAL_HOME}`,
  `ROVE_HOME_DIR=${VISUAL_HOME}`,
  `ROVE_HOME_DIR=${VISUAL_HOME}`,
  `ROVE_ISSUES_TODAY=${VISUAL_TODAY}`,
  `ROVE_ISSUES_TODAY=${VISUAL_TODAY}`,
  `ROVE_DAEMON_SOCKET_PATH=${PATHS.daemonSocket}`,
  `ROVE_DAEMON_SOCKET_PATH=${PATHS.daemonSocket}`,
  `ROVE_DAEMON_PID_PATH=${PATHS.daemonPidPath}`,
  `ROVE_DAEMON_PID_PATH=${PATHS.daemonPidPath}`,
  `ROVE_PTY_SOCKET_PATH=${PATHS.ptySocket}`,
  `ROVE_PTY_SOCKET_PATH=${PATHS.ptySocket}`,
  `ROVE_PTY_PID_PATH=${PATHS.ptyPidPath}`,
  `ROVE_PTY_PID_PATH=${PATHS.ptyPidPath}`,
  "ROVE_TASK_ID=",
  "ROVE_TASK_ID=",
  "ROVE_TAB_ID=",
  "ROVE_TAB_ID=",
  ...(process.env.ROVE_VISUAL_MIN_PATH ? [`PATH=${process.env.ROVE_VISUAL_MIN_PATH}`] : []),
  ...["ROVE_RENDER_PROFILE", "ROVE_SPAWN_PROFILE"].flatMap((name) =>
    process.env[name] ? [`${name}=${process.env[name]}`] : [],
  ),
].join(" ")} bun run dev:sandbox`

const FIXTURE_VERSION = "7"
const FIXTURE_MARKER = join(VISUAL_ROOT, "fixture-ok")

function assertSafeVisualRoot(): void {
  const scratch = join(REPO_ROOT, ".scratch")
  const insideScratch = relative(scratch, VISUAL_ROOT)
  if (insideScratch.startsWith(`..${sep}`) || insideScratch === ".." || basename(VISUAL_ROOT) !== `opentui-visual-${VISUAL_PORT_BASE}`) {
    throw new Error(`refusing visual fixture cleanup outside .scratch: ${VISUAL_ROOT}`)
  }
}

function run(command: string, args: readonly string[], cwd: string = ROVE_DIR): string {
  return runInFixture(command, args, cwd, VISUAL_ENV)
}

function runRove(args: readonly string[]): unknown {
  return runRoveApi(ROVE_CLI, args, ROVE_DIR, VISUAL_ENV)
}

function createdIssueId(value: unknown, title: string): number {
  const issues = (value as { issues?: Array<{ id?: unknown; title?: unknown }> }).issues
  const id = issues?.find((issue) => issue.title === title)?.id
  if (typeof id !== "number") throw new Error(`visual fixture did not create issue: ${title}`)
  return id
}

async function seedStartupState(): Promise<void> {
  const packageJson = JSON.parse(await readFile(join(ROVE_DIR, "package.json"), "utf8")) as { version: string }
  let skillVersion: string | undefined
  try {
    const skill = await readFile(ROVE_SKILL, "utf8")
    skillVersion = skill.match(/rove-skill-version:\s*(\d+)/)?.[1]
  } catch {
    skillVersion = undefined
  }

  const state: Record<string, string | boolean | string[]> = {
    "app.lastRunVersion": packageJson.version,
    welcomed: true,
    "hints.termEngine.seen": true,
    "sidebar.rowStyle": "twoLine",
    skillHintSeen: "1",
    savedRepos: [VISUAL_REPO],
  }
  if (skillVersion) state[`skillHintSeen:v${skillVersion}`] = "1"
  const stateDir = join(XDG_CONFIG_HOME, "rove")
  await mkdir(stateDir, { recursive: true })
  await writeFile(join(stateDir, "state.json"), `${JSON.stringify(state, null, 2)}\n`)
  for (const id of BUILTIN_MOD_IDS) setBuiltinModInstalled(id, true, VISUAL_HOME)
}

async function pidFromFile(path: string): Promise<number | null> {
  try {
    const pid = Number.parseInt((await readFile(path, "utf8")).trim(), 10)
    return Number.isInteger(pid) && pid > 1 ? pid : null
  } catch {
    return null
  }
}

async function assertFixtureProcessesGone(pids: ReadonlyMap<string, number>): Promise<void> {
  const survivors: string[] = []
  for (const [role, pid] of pids) {
    for (let attempt = 0; attempt < 10 && isProcessAlive(pid); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    if (isProcessAlive(pid)) survivors.push(`${role} (pid ${pid})`)
  }
  if (survivors.length === 0) return
  throw new Error(
    `visual fixture teardown leaked ${survivors.join(", ")}: the process outlived its home ${VISUAL_ROOT}, ` +
      "whose socket and pidfile are now deleted, so nothing can address it. Kill it by the pid above.",
  )
}

export async function cleanupVisualFixture(): Promise<void> {
  assertSafeVisualRoot()
  assertFixtureIsolation(VISUAL_HOME, VISUAL_ROOT)
  await fetch(`http://127.0.0.1:${VISUAL_PTY_PORT}/pty/close`, {
    method: "POST",
    headers: { "content-type": "application/json", ...fixtureAuthHeaders() },
    body: JSON.stringify({ tab: `visual-${VISUAL_RUN_ID}` }),
  }).catch(() => {})
  await new Promise((resolve) => setTimeout(resolve, 500))
  const owners = new Map<string, number>()
  for (const [role, path] of [
    ["daemon", PATHS.daemonPidPath],
    ["pty host", PATHS.ptyPidPath],
  ] as const) {
    const pid = await pidFromFile(path)
    if (pid !== null) owners.set(role, pid)
  }
  try {
    run("bun", ["run", "dev:sandbox:reset"])
  } finally {
    for (let attempt = 0; ; attempt += 1) {
      try {
        await rm(VISUAL_ROOT, { recursive: true, force: true })
        break
      } catch (error) {
        if (attempt >= 10) throw error
        await new Promise((resolve) => setTimeout(resolve, 500))
      }
    }
  }
  await assertFixtureProcessesGone(owners)
}

async function fixtureIsWarm(): Promise<boolean> {
  if (process.env.ROVE_VISUAL_FRESH === "1") return false
  try {
    if ((await readFile(FIXTURE_MARKER, "utf8")).trim() !== FIXTURE_VERSION) return false
    const listed = runRove(["list"]) as { tasks?: Array<{ title?: unknown }> }
    return listed.tasks?.some((task) => task.title === "Visual Fixture") ?? false
  } catch {
    return false
  }
}

export default async function setupVisualFixture(): Promise<void> {
  assertFixtureIsolation(VISUAL_HOME, VISUAL_ROOT)
  if (await fixtureIsWarm()) return
  await cleanupVisualFixture()
  await Promise.all(
    [VISUAL_HOME, VISUAL_REPO, XDG_CONFIG_HOME, XDG_DATA_HOME, XDG_STATE_HOME, XDG_CACHE_HOME, XDG_RUNTIME_DIR].map((dir) =>
      mkdir(dir, { recursive: true }),
    ),
  )
  await chmod(XDG_RUNTIME_DIR, 0o700)
  await writeFixtureWebToken(VISUAL_HOME)
  await seedStartupState()

  await seedGitRepo(
    VISUAL_REPO,
    [{ path: "README.md", body: "# OpenTUI visual fixture\n" }],
    [{ message: "fixture", paths: ["README.md"] }],
    VISUAL_ENV,
    { email: "visual@rove.local", name: "rove visual" },
  )

  const added = runRove([
    "add",
    "--repo",
    VISUAL_REPO,
    "--title",
    "Visual Fixture",
    "--command",
    "bash --norc --noprofile -i",
    "--start",
    "--activate",
  ]) as { taskId?: unknown }
  if (typeof added.taskId !== "string") throw new Error("visual fixture task creation returned no taskId")
  const taskId = added.taskId

  const backlogTitle = "Backlog fixture"
  const progressTitle = "In progress fixture"
  const doneTitle = "Done fixture"
  createdIssueId(
    runRove(["issue-create", "--repo", VISUAL_REPO, "--title", backlogTitle, "--body", "Waiting to start."]),
    backlogTitle,
  )
  const progressId = createdIssueId(
    runRove(["issue-create", "--repo", VISUAL_REPO, "--title", progressTitle, "--body", "Work is active."]),
    progressTitle,
  )
  runRove(["issue-update", "--repo", VISUAL_REPO, "--id", String(progressId), "--task", taskId])
  const doneId = createdIssueId(
    runRove(["issue-create", "--repo", VISUAL_REPO, "--title", doneTitle, "--body", "Work is complete."]),
    doneTitle,
  )
  runRove(["issue-update", "--repo", VISUAL_REPO, "--id", String(doneId), "--status", "done"])
  runRove(["set-active", "--task-id", taskId])
  await writeFile(FIXTURE_MARKER, `${FIXTURE_VERSION}\n`)
}

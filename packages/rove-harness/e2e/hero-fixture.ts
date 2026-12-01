
import { existsSync } from "node:fs"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { BUILTIN_MOD_IDS, setBuiltinModInstalled } from "@sma1lboy/rove-daemon/plugins/builtin-mods"
import { createTaskWithChatTab, runInFixture, runRoveApi, seedGitRepo, writeFixtureWebToken } from "../../rove/scripts/fixture-core.ts"
import { HERO_CLI, HERO_CONFIG, HERO_HOME, HERO_REPO, HERO_ROOT, ROVE_DIR, heroEnv, stopHeroStack } from "./hero-env.ts"
import { HERO_COMMITS, HERO_FILES } from "./hero-repo.ts"

const env = heroEnv()

export function heroRun(command: string, args: readonly string[], cwd: string = HERO_REPO): string {
  return runInFixture(command, args, cwd, env)
}

export function heroApi(args: readonly string[]): Record<string, unknown> {
  return runRoveApi(HERO_CLI, args, HERO_REPO, env) as Record<string, unknown>
}

const CLAUDE_COMMAND =
  'claude --permission-mode acceptEdits --allowedTools "Bash(git *)" "Bash(bun test*)" --setting-sources project --disable-slash-commands'

async function builtSkillVersion(): Promise<string | null> {
  try {
    const skill = await readFile(join(ROVE_DIR, "dist", "skills", "rove", "SKILL.md"), "utf8")
    return skill.match(/(?:rove|rove)-skill-version:\s*(\d+)/)?.[1] ?? null
  } catch {
    return null
  }
}

async function seedSettings(): Promise<void> {
  const pkg = JSON.parse(await readFile(join(ROVE_DIR, "package.json"), "utf8")) as { version: string }
  const state: Record<string, unknown> = {
    "app.lastRunVersion": pkg.version,
    onboarded: true,
    skillHintSeen: "1",
    savedRepos: [HERO_REPO],
    defaultVendor: "claude",
    "engineCommand.claude": CLAUDE_COMMAND,
  }
  const skillVersion = await builtSkillVersion()
  if (skillVersion) state[`skillHintSeen:v${skillVersion}`] = "1"
  const dir = join(HERO_CONFIG, "rove")
  await mkdir(HERO_HOME, { recursive: true })
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, "state.json"), `${JSON.stringify(state, null, 2)}\n`)
  for (const id of BUILTIN_MOD_IDS) setBuiltinModInstalled(id, true, HERO_HOME)
}

async function seedRepo(): Promise<void> {
  await seedGitRepo(HERO_REPO, HERO_FILES, HERO_COMMITS, env, { email: "dev@orbit.local", name: "Orbit" })
}

const IDLE_TASKS: readonly { readonly title: string; readonly prompt: string }[] = [
  {
    title: "Port the docs snippets to the new client",
    prompt: "Which files under src/ does README.md reference? One line.",
  },
  {
    title: "Audit token refresh under clock skew",
    prompt: "What does src/session.ts cache, and until when? One line.",
  },
]

const MAIN_TAB_PROMPT = "What does this package export? One line."

const ROUTINES: readonly {
  readonly name: string
  readonly schedule: string
  readonly prompt: string
  readonly precheck?: string
  readonly disabled?: boolean
}[] = [
  {
    name: "Nightly dependency audit",
    schedule: "0 3 * * *",
    prompt: "Audit dependencies for advisories and open a branch with the safe upgrades.",
    precheck: "git log --since=24.hours -1 --oneline | grep .",
  },
  {
    name: "Weekly flaky-test hunt",
    schedule: "0 4 * * MON",
    prompt: "Run the suite ten times, find any test that is not deterministic, and fix it.",
  },
  {
    name: "Release notes draft",
    schedule: "0 5 * * FRI",
    prompt: "Draft release notes from this week's merged commits.",
    disabled: true,
  },
]

function seedRoutines(): void {
  for (const routine of ROUTINES) {
    const args = ["routine-create", "--repo", HERO_REPO, "--name", routine.name, "--schedule", routine.schedule, "--prompt", routine.prompt]
    if (routine.precheck) args.push("--precheck", routine.precheck)
    if (routine.disabled) args.push("--disabled")
    heroApi(args)
  }
}

async function main(): Promise<void> {
  const fresh = process.argv.includes("--fresh")
  if (fresh || !existsSync(HERO_REPO)) {
    if (existsSync(HERO_HOME)) await stopHeroStack()
    await rm(HERO_ROOT, { recursive: true, force: true })
    await mkdir(HERO_HOME, { recursive: true })
    await writeFixtureWebToken(HERO_HOME)
    await seedSettings()
    await seedRepo()
    for (const task of IDLE_TASKS) {
      createTaskWithChatTab(HERO_CLI, { title: task.title, repo: HERO_REPO, prompt: task.prompt }, HERO_REPO, env)
    }
    const mainTask = ((heroApi(["list"]) as { tasks?: { id: string; kind?: string }[] }).tasks ?? []).find(
      (task) => task.kind === "main",
    )
    if (mainTask) {
      const tabs = (heroApi(["get-task", "--task-id", mainTask.id]) as { tabs?: unknown[] }).tabs ?? []
      if (tabs.length === 0) heroApi(["send", "--task-id", mainTask.id, "--plain", "--prompt", MAIN_TAB_PROMPT])
    }
    seedRoutines()
  }
  const listed = heroApi(["list"]) as { tasks?: unknown[] }
  console.log(`[hero] home ${HERO_HOME}`)
  console.log(`[hero] repo ${HERO_REPO} · ${listed.tasks?.length ?? 0} task(s)`)
}

if (import.meta.main) await main()

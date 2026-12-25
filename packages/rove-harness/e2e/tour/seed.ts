
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, realpathSync } from "node:fs"
import { chmod, mkdir, writeFile } from "node:fs/promises"
import { isAbsolute, join, relative } from "node:path"
import { buildFixtureEnv, writeFixtureWebToken } from "../../../rove/scripts/fixture-core.ts"
import { seedTheme, standInClaude } from "./theme.ts"

export type HomeName = "empty" | "full"
export interface Home {
  readonly name: HomeName
  readonly root: string
  readonly home: string
  readonly env: Record<string, string>
  readonly roveDir: string
}

const SHELL = "bash --norc --noprofile -i"
const STAND_INS = ".stand-ins"
const GIT_ID = {
  GIT_AUTHOR_NAME: "dev",
  GIT_AUTHOR_EMAIL: "dev@example.com",
  GIT_COMMITTER_NAME: "dev",
  GIT_COMMITTER_EMAIL: "dev@example.com",
  GIT_AUTHOR_DATE: "2026-07-15T12:00:00Z",
  GIT_COMMITTER_DATE: "2026-07-15T12:00:00Z",
}

export function homeEnv(root: string, extra: Record<string, string> = {}): Record<string, string> {
  const home = join(root, "home")
  const env = buildFixtureEnv({ root, home, ports: {}, homePolicy: "redirect", extra: { ...GIT_ID, LANG: "en_US.UTF-8", ...extra } })
  return { ...env, PATH: `${join(home, STAND_INS)}:${env.PATH}` }
}

export function rove(h: Pick<Home, "env" | "roveDir">, args: readonly string[], cwd = h.roveDir): string {
  return execFileSync("bun", ["--conditions=browser", join(h.roveDir, "src/cli/rove.ts"), ...args], {
    cwd,
    env: h.env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim()
}
export const api = (h: Home, args: readonly string[]) => JSON.parse(rove(h, ["api", ...args]))

async function writeState(h: Home, state: Record<string, unknown>): Promise<void> {
  const dir = join(h.home, ".config", "rove")
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, "state.json"), `${JSON.stringify(state, null, 2)}\n`)
}

export function sh(root: string, cwd: string, script: string, env: Record<string, string>): void {
  const inside = relative(realpathSync(root), realpathSync(cwd))
  if (!cwd || inside.startsWith("..") || isAbsolute(inside)) throw new Error(`refusing to seed outside ${root}: ${cwd}`)
  execFileSync("bash", ["-c", script], { cwd, env, stdio: ["ignore", "ignore", "inherit"] })
}

async function seedRepo(root: string, dir: string, env: Record<string, string>): Promise<void> {
  await mkdir(join(dir, "src"), { recursive: true })
  const name = dir.split("/").pop()
  sh(
    root,
    dir,
    `git init -q -b main
printf '# ${name}\\n\\nDemo project.\\n' > README.md
printf 'export function add(a: number, b: number) {\\n  return a + b\\n}\\n' > src/math.ts
printf '{\\n  "name": "${name}",\\n  "version": "1.0.0"\\n}\\n' > package.json
git add -A && git commit -qm "initial commit"
printf 'export const VERSION = "1.0.0"\\n' > src/version.ts && git add -A && git commit -qm "add version"`,
    env,
  )
}

export async function seedHome(name: HomeName, root: string, roveDir: string, version: string, theme?: string, login = SHELL): Promise<Home> {
  const h: Home = { name, root, home: join(root, "home"), env: homeEnv(root), roveDir }
  try {
    await seed(h, version, login, theme)
  } catch (err) {
    stopHome(h)
    throw err
  }
  return h
}

export async function worktree(h: Home, taskId: string): Promise<string> {
  for (let i = 0; ; i++) {
    const tasks = (api(h, ["list"]) as { tasks: { id: string; worktreePath?: string }[] }).tasks
    const path = tasks.find((t) => t.id === taskId)?.worktreePath
    if (path && existsSync(join(path, ".git"))) return path
    if (i > 100) throw new Error(`task ${taskId} never got a worktree`)
    await new Promise((r) => setTimeout(r, 100))
  }
}

async function seed(h: Home, version: string, loginCommand: string, theme?: string): Promise<void> {
  const { name, root, env } = h
  await mkdir(join(h.home, ".runtime"), { recursive: true })
  await chmod(join(h.home, ".runtime"), 0o700)
  await mkdir(join(h.home, STAND_INS))
  await writeFile(join(h.home, STAND_INS, "scutil"), "#!/bin/sh\necho 'Demo Mac'\n", { mode: 0o755 })
  await writeFixtureWebToken(h.home)
  await writeFile(join(h.home, ".zshrc"), "PROMPT='%# '\n")
  if (name === "empty") {
    await writeState(h, {})
    return
  }
  await writeState(h, {
    "app.lastRunVersion": version,
    welcomed: true,
    "sidebar.rowStyle": "twoLine",
    skillHintSeen: "1",
    "hints.statusMark.seen": true,
    "hints.termEngine.seen": true,
    customEngineIds: ["helper"],
    "engineCommand.helper": "bash --noprofile --norc -i",
    "engineName.helper": "Helper",
    ...(theme ? await standInClaude(h.home) : {}),
  })
  const api$ = join(root, "acme-api")
  const web$ = join(root, "acme-web")
  await seedRepo(root, api$, env)
  await seedRepo(root, web$, env)
  const add = (repo: string, title: string, name: string, more: string[] = ["--no-parent"], command = SHELL) =>
    api(h, ["add", "--repo", repo, ...more, "--title", title, "--worktree-name", name, "--command", command, "--start"]) as { taskId: string }
  const login = add(api$, "Fix login redirect loop", "heron", undefined, loginCommand)
  const limit = add(api$, "Add rate limiting to /auth", "otter")
  const dark = add(web$, "Dark mode for settings page", "lynx")
  const react = add(web$, "Upgrade React to 19", "ibis", undefined, "helper")
  const tests = add(api$, "Write tests for limiter", "wren", ["--parent", limit.taskId])

  sh(
    root,
    await worktree(h, limit.taskId),
    `printf 'const WINDOW_MS = 60_000\\nconst LIMIT = 20\\nexport function allow(k: string) { return true }\\n' > src/limiter.ts
printf 'export function add(a: number, b: number): number {\\n  if (Number.isNaN(a)) return 0\\n  return a + b\\n}\\n' > src/math.ts
git add -A && git commit -qm "limiter: sliding window"
printf '\\n## Rate limits\\n\\n20 requests per minute per IP.\\n' >> README.md`,
    env,
  )
  sh(
    root,
    await worktree(h, login.taskId),
    `printf 'export function redirectTo(p: string) {\\n  return p.startsWith("/") ? p : "/"\\n}\\n' > src/redirect.ts
sed 's/Demo project./Demo project, now with safe redirects./' README.md > README.next && mv README.next README.md
mkdir -p docs/shots
printf '%s' 'iVBORw0KGgoAAAANSUhEUgAAAKAAAABaCAIAAACwpMoFAAAAoklEQVR42u3RAQ0AAAjDsLtEClpxgw9oMgVrpkuHiwWABViABViABViAAQuwAAuwAAuwAAMWYAEWYAEWYAEWYMACLMACLMACLMCABViABViABViAAQuwAAuwAAuwAAswYAEWYAEWYAEWYMACLMACLMACLMCAXQAswAIswAIswAIMWIAFWIAFWIAFGLAAC7AAC7AAC7AAAxZgARZgARZgAf7VAvK99yXPjyelAAAAAElFTkSuQmCC' | base64 -d > docs/01.png
printf '%s' 'iVBORw0KGgoAAAANSUhEUgAAAKAAAABaCAIAAACwpMoFAAAAoklEQVR42u3RAQ0AAAjDsLvEFAZxgw9oMgVrqkeHiwWABViABViABViAAQuwAAuwAAuwAAMWYAEWYAEWYAEWYMACLMACLMACLMCABViABViABViAAQuwAAuwAAuwAAswYAEWYAEWYAEWYMACLMACLMACLMCAXQAswAIswAIswAIMWIAFWIAFWIAFGLAAC7AAC7AAC7AAAxZgARZgARZgAf7VAkgblLC1+FhxAAAAAElFTkSuQmCC' | base64 -d > docs/shots/02.png
cp docs/01.png ../outside.png && ln -s "$PWD/../outside.png" docs/linked.png
cat > docs/report.html <<'HTML'
<!doctype html><body style="font-family:sans-serif">
<h1>Redirect report</h1>
<p>beside: <img src="01.jpg" alt="no such jpg"> <img src="01.png" alt="beside the page"></p>
<p>subfolder: <img src="shots/02.png" alt="in a subfolder"></p>
<p>missing: <img src="gone.png" alt="missing image"></p>
<p>remote: <img src="https://example.com/x.png" alt="remote image"></p>
<p>escape: <img src="../../../../outside.png" alt="path escape"> <img src="linked.png" alt="symlink escape"></p>
</body>
HTML`,
    env,
  )
  sh(root, await worktree(h, dark.taskId), `printf ':root { color-scheme: dark; }\\n' > src/theme.css`, env)

  api(h, ["engine-report", "--task-id", tests.taskId, "--tab", "tab-1", "--kind", "awaiting-input"])
  api(h, ["gate-raise", "--task-id", limit.taskId, "--question", "Where should the rate-limit counters live?", "--option", "redis=Redis", "--option", "memory=In memory", "--option", "sqlite=SQLite file", "--recommend", "redis"])
  api(h, ["engine-report", "--task-id", dark.taskId, "--tab", "tab-1", "--kind", "turn-complete"])
  api(h, ["engine-report", "--task-id", react.taskId, "--tab", "tab-1", "--kind", "turn-failed"])

  const routine = (repo: string, args: string[]) => api(h, ["routine-create", "--repo", repo, ...args])
  routine(api$, ["--name", "Weekly dependency audit", "--schedule", "0 3 * * SUN", "--script", 'echo "0 vulnerabilities found in 42 packages"'])
  routine(web$, ["--name", "Lint on weekdays", "--schedule", "30 9 * * MON-FRI", "--script", 'echo "src/app.tsx:12 unused import"; exit 1'])
  routine(api$, ["--name", "Weekly changelog draft", "--schedule", "0 10 * * FRI", "--prompt", "Draft this week's changelog.", "--vendor", "claude", "--disabled"])
  const routines = api(h, ["routine-list"]) as { automations: { id: string; enabled: boolean }[] }
  for (const r of routines.automations.filter((a) => a.enabled)) api(h, ["routine-run-now", "--id", r.id])

  rove(h, ["mod", "install", "kanban"])
  rove(h, ["mod", "install", "issues"])
  const issue = (title: string) =>
    (api(h, ["issue-create", "--repo", api$, "--title", title, "--body", `Details for: ${title}`]) as { issues: { id: number }[] }).issues.at(-1)!.id
  issue("Retry failed webhooks")
  issue("Rotate JWT signing keys")
  api(h, ["issue-update", "--repo", api$, "--id", String(issue("Rate limiting on /auth")), "--task", limit.taskId])
  api(h, ["issue-update", "--repo", api$, "--id", String(issue("Remove legacy v1 endpoints")), "--status", "done"])

  try {
    api(h, ["add", "--repo", web$, "--no-parent", "--count", "2", "--command", SHELL, "--prompt", "echo layout", "--title", "Try two navbar layouts"])
  } catch {
  }
  await seedRound(h)
  if (theme) await seedTheme(h, { api: api$, web: web$ }, theme)
}

async function seedRound(h: Home): Promise<void> {
  const tasks = (api(h, ["list"]) as { tasks: { id: string; title: string; repo: string }[] }).tasks
  const round = tasks.filter((task) => task.title.startsWith("Try two navbar layouts"))
  const ledger: string[] = []
  for (const [i, task] of round.entries()) {
    const dir = await worktree(h, task.id)
    const commit = (file: string, body: string) =>
      sh(h.root, dir, `printf '${body}' > src/${file} && git add -A && git commit -qm "navbar: ${file}"`, h.env)
    commit("navbar.ts", `export const NAVBAR = "${i === 0 ? "top" : "side"}"\\nexport const HEIGHT = ${i === 0 ? 48 : 0}\\n`)
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir, env: h.env, encoding: "utf8" }).trim()
    ledger.push(JSON.stringify({ id: `out-${i}`, taskId: task.id, repo: task.repo, verdict: i === 0 ? "PASS" : "BLOCK", findingCount: i * 2, head }))
    if (i > 0) commit("menu.ts", "export const MENU = [\"home\", \"docs\"]\\n")
  }
  await writeFile(join(h.home, ".rove", "outcomes.jsonl"), `${ledger.join("\n")}\n`)
}

export async function settled(h: Home): Promise<void> {
  if (h.name !== "full") return
  for (let i = 0; exits(h) < 2; i++) {
    if (i > 200) throw new Error("the Compare round's attempts never exited")
    await new Promise((r) => setTimeout(r, 100))
  }
}

function exits(h: Home): number {
  try {
    return Object.keys(JSON.parse(readFileSync(join(h.home, ".rove", "pty-exits.json"), "utf8"))).length
  } catch {
    return 0
  }
}

export function stopHome(h: Pick<Home, "env" | "roveDir">): void {
  try {
    execFileSync("bun", ["run", "scripts/dev-sandbox.ts", "reset"], { cwd: h.roveDir, env: h.env, stdio: "ignore", timeout: 60_000 })
  } catch {
  }
}

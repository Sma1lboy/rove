
import { chmod, mkdir, realpath, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { type Home, api, rove, sh, worktree } from "./seed.ts"

const MODEL = "claude-sonnet-5-5"
type Block = Record<string, unknown>
interface Line {
  readonly at: number
  readonly role: "user" | "assistant"
  readonly content: string | Block[]
  readonly tokens?: number
}

const call = (id: string, name: string, input: Record<string, unknown>): Block => ({ type: "tool_use", id, name, input })
const result = (id: string, content: string, failed = false): Block => ({ type: "tool_result", tool_use_id: id, content, is_error: failed })
const say = (text: string): Block => ({ type: "text", text })
const think = (thinking: string): Block => ({ type: "thinking", thinking })

const USAGE: readonly Line[] = [
  { at: 0, role: "user", content: "The README has no usage section. Add one with the three commands, then commit." },
  { at: 4, role: "assistant", tokens: 18_400, content: [think("The README is short. Read it first, then replace the intro line."), call("t1", "Read", { file_path: "README.md" })] },
  { at: 5, role: "user", content: [result("t1", "     1\t# acme-web\n     2\t\n     3\tDemo project.\n")] },
  {
    at: 11,
    role: "assistant",
    tokens: 19_100,
    content: [
      call("t2", "Edit", {
        file_path: "README.md",
        old_string: "Demo project.",
        new_string: "Demo project.\n\n## Usage\n\n- `acme dev` starts the dev server\n- `acme build` writes `dist/`\n- `acme check` runs the linter",
      }),
    ],
  },
  { at: 13, role: "user", content: [result("t2", "The file README.md has been updated.")] },
  { at: 17, role: "assistant", tokens: 19_800, content: [call("t3", "Bash", { command: "git commit -qam 'docs: usage section' && git log --oneline -1", description: "Commit the README" })] },
  { at: 20, role: "user", content: [result("t3", "docs: usage section")] },
  { at: 24, role: "assistant", tokens: 20_300, content: [say("The README now has a Usage section with the three commands, committed as `docs: usage section`.")] },
]

const PAGING: readonly Line[] = [
  { at: 0, role: "user", content: "GET /audit returns every row. Page it: 50 a page, cursor on the id." },
  { at: 5, role: "assistant", tokens: 31_200, content: [say("I'll find where the rows are read."), call("p1", "Grep", { pattern: "audit", path: "src" })] },
  { at: 6, role: "user", content: [result("p1", "src/audit.ts:1:export function listAudit() {")] },
  { at: 12, role: "assistant", tokens: 33_900, content: [call("p2", "Read", { file_path: "src/audit.ts" })] },
  { at: 13, role: "user", content: [result("p2", "     1\texport function listAudit() {\n     2\t  return rows\n     3\t}\n")] },
  {
    at: 26,
    role: "assistant",
    tokens: 36_500,
    content: [
      call("p3", "Edit", {
        file_path: "src/audit.ts",
        old_string: "export function listAudit() {\n  return rows\n}",
        new_string: "export function listAudit(after = 0, limit = 50) {\n  return rows.filter((row) => row.id > after).slice(0, limit)\n}",
      }),
    ],
  },
  { at: 27, role: "user", content: [result("p3", "The file src/audit.ts has been updated.")] },
  { at: 33, role: "assistant", tokens: 37_100, content: [call("p4", "Bash", { command: "bun test src/audit.test.ts", description: "Run the audit tests" })] },
  { at: 41, role: "user", content: [result("p4", "1 fail\n  expected 50 rows, got 0: `rows` is not defined", true)] },
  { at: 48, role: "assistant", tokens: 39_800, content: [say("`rows` was never imported in this file. Checking where it lives."), call("p5", "Bash", { command: "grep -rn 'export const rows' src", description: "Find the rows export" })] },
]

const STORE: readonly Line[] = [
  { at: 0, role: "user", content: "Sessions live in process memory, so a deploy logs everyone out. Move them to a store." },
  { at: 6, role: "assistant", tokens: 22_400, content: [call("s1", "Grep", { pattern: "sessions", path: "src" })] },
  { at: 7, role: "user", content: [result("s1", "src/math.ts: no matches\npackage.json: no session library installed")] },
  { at: 15, role: "assistant", tokens: 24_900, content: [call("s2", "Read", { file_path: "package.json" })] },
  { at: 16, role: "user", content: [result("s2", '     1\t{\n     2\t  "name": "acme-api",\n     3\t  "version": "1.0.0"\n     4\t}\n')] },
  {
    at: 24,
    role: "assistant",
    tokens: 26_300,
    content: [say("Nothing here talks to Redis or Postgres yet, so either one is a new dependency. Which store should sessions go in?")],
  },
]

const LOCKFILE: readonly Line[] = [
  { at: 0, role: "user", content: "Bump every dependency to its latest minor and make sure the build still passes." },
  { at: 5, role: "assistant", tokens: 15_100, content: [call("l1", "Bash", { command: "npm outdated", description: "List outdated packages" })] },
  { at: 9, role: "user", content: [result("l1", "Package  Current  Wanted  Latest\nvite     5.2.0    5.4.8   5.4.8")] },
  { at: 14, role: "assistant", tokens: 16_000, content: [call("l2", "Bash", { command: "npm install vite@5.4.8", description: "Bump vite" })] },
  { at: 31, role: "user", content: [result("l2", "npm error code ENOTFOUND\nnpm error network request to https://registry.npmjs.org/vite failed", true)] },
]

const projectDir = (cwd: string) => cwd.replace(/[^a-zA-Z0-9]/g, "-")

async function writeConversation(h: Home, cwd: string, sessionId: string, lines: readonly Line[], endedAgo: number): Promise<void> {
  const dir = join(h.home, ".claude", "projects", projectDir(await realpath(cwd)))
  const start = Date.now() - (endedAgo + lines.at(-1)!.at) * 1000
  const records = lines.map((line, i) => ({
    type: line.role,
    uuid: `${sessionId}-${i}`,
    sessionId,
    cwd,
    timestamp: new Date(start + line.at * 1000).toISOString(),
    message: {
      role: line.role,
      content: line.content,
      ...(line.role === "assistant" ? { id: `msg_${i}`, model: MODEL, usage: { input_tokens: 12, output_tokens: 240, cache_read_input_tokens: line.tokens ?? 0 } } : {}),
    },
  }))
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, `${sessionId}.jsonl`), `${records.map((r) => JSON.stringify(r)).join("\n")}\n`)
}

export async function standInClaude(home: string): Promise<Record<string, string>> {
  const bin = join(home, "stand-in-claude")
  await writeFile(bin, "#!/bin/bash\necho 'A stand-in for Claude Code: this home runs no engine.'\nexec tail -f /dev/null\n")
  await chmod(bin, 0o755)
  return { "engineCommand.claude": bin }
}

export const THEME_READY = "Add a usage section"

export async function seedTheme(h: Home, repos: { api: string; web: string }, packageDir: string): Promise<void> {
  const add = (repo: string, title: string, name: string) =>
    api(h, ["add", "--repo", repo, "--no-parent", "--title", title, "--worktree-name", name, "--command", "claude", "--model", MODEL, "--start"]) as { taskId: string }
  const pinned = (taskId: string): string => {
    const id = (api(h, ["get-task", "--task-id", taskId]) as { tabs: { sessionId?: string }[] }).tabs[0]?.sessionId
    if (!id) throw new Error(`task ${taskId} started with no pinned session id`)
    return id
  }
  const usage = add(repos.web, THEME_READY, "dunlin")
  const paging = add(repos.api, "Page the audit log", "stilt")
  const store = add(repos.api, "Choose a session store", "plover")
  const lockfile = add(repos.web, "Bump the lockfile", "godwit")
  const usageDir = await worktree(h, usage.taskId)
  const pagingDir = await worktree(h, paging.taskId)
  sh(
    h.root,
    usageDir,
    `printf '\\n## Usage\\n\\n- \`acme dev\` starts the dev server\\n- \`acme build\` writes \`dist/\`\\n- \`acme check\` runs the linter\\n' >> README.md
git commit -qam "docs: usage section"`,
    h.env,
  )
  sh(
    h.root,
    pagingDir,
    `printf 'export function listAudit() {\\n  return rows\\n}\\n' > src/audit.ts
git add -A && git commit -qm "audit: list every row"
printf 'export function listAudit(after = 0, limit = 50) {\\n  return rows.filter((row) => row.id > after).slice(0, limit)\\n}\\n' > src/audit.ts`,
    h.env,
  )
  await writeConversation(h, usageDir, pinned(usage.taskId), USAGE, 8)
  await writeConversation(h, pagingDir, pinned(paging.taskId), PAGING, 3)
  await writeConversation(h, await worktree(h, store.taskId), pinned(store.taskId), STORE, 6)
  await writeConversation(h, await worktree(h, lockfile.taskId), pinned(lockfile.taskId), LOCKFILE, 4)
  api(h, [
    "gate-raise",
    "--task-id",
    store.taskId,
    "--tab",
    "tab-1",
    "--question",
    "Which store should sessions go in?",
    "--option",
    "redis=Redis",
    "--option",
    "postgres=Postgres, in the existing database",
    "--recommend",
    "postgres",
  ])
  api(h, ["engine-report", "--task-id", store.taskId, "--tab", "tab-1", "--kind", "awaiting-input"])
  api(h, ["engine-report", "--task-id", lockfile.taskId, "--tab", "tab-1", "--kind", "turn-failed"])
  api(h, ["engine-report", "--task-id", usage.taskId, "--tab", "tab-1", "--kind", "turn-complete"])
  api(h, ["engine-report", "--task-id", paging.taskId, "--tab", "tab-1", "--kind", "turn-start"])
  rove(h, ["theme", "add", packageDir, "--use"])
}

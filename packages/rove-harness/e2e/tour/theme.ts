/**
 * `bun run tour --theme <dir>`: what the tour adds to the `full` home to shoot a theme package. Two sessions with a
 * real conversation behind them (a theme package draws tool calls, context and decisions, which a bare shell has
 * none of), then the package installed and switched to. No engine runs: `claude` is a stand-in shell here, and the
 * conversation is written where Claude Code keeps its own.
 */

import { chmod, mkdir, realpath, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { type Home, api, rove, sh, worktree } from "./seed.ts"

const MODEL = "claude-sonnet-5-5"
type Block = Record<string, unknown>
/** One record of the conversation, `at` seconds after it began. */
interface Line {
  readonly at: number
  readonly role: "user" | "assistant"
  readonly content: string | Block[]
  /** Context tokens after this reply. */
  readonly tokens?: number
}

const call = (id: string, name: string, input: Record<string, unknown>): Block => ({ type: "tool_use", id, name, input })
const result = (id: string, content: string, failed = false): Block => ({ type: "tool_result", tool_use_id: id, content, is_error: failed })
const say = (text: string): Block => ({ type: "text", text })
const think = (thinking: string): Block => ({ type: "thinking", thinking })

/** A finished turn: read, edit, commit, one sentence back. */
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

/** A turn still going: a search, a failed test run, and a command with no result yet. */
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

/** Claude Code's own project directory name for a cwd (`encodeCwd` in rove-core's Claude history reader). */
const projectDir = (cwd: string) => cwd.replace(/[^a-zA-Z0-9]/g, "-")

/** Writes `lines` as the Claude Code transcript of `sessionId`, ending `endedAgo` seconds before now. */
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

/**
 * The state.json entry that makes `claude` a script that waits in this home; it takes Claude's flags and ignores them.
 * Not a shell: Rove names a tab's engine by its foreground process, and a bash there is the `helper` engine.
 */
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
  /** The id Rove pinned for the tab's conversation (`--session-id`): the transcript's file name. */
  const pinned = (taskId: string): string => {
    const id = (api(h, ["get-task", "--task-id", taskId]) as { tabs: { sessionId?: string }[] }).tabs[0]?.sessionId
    if (!id) throw new Error(`task ${taskId} started with no pinned session id`)
    return id
  }
  const usage = add(repos.web, THEME_READY, "dunlin")
  const paging = add(repos.api, "Page the audit log", "stilt")
  const usageDir = await worktree(h, usage.taskId)
  const pagingDir = await worktree(h, paging.taskId)
  // The work the conversations describe, so Diff, Files and the commit list agree with them.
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
    `printf 'export function listAudit(after = 0, limit = 50) {\\n  return rows.filter((row) => row.id > after).slice(0, limit)\\n}\\n' > src/audit.ts`,
    h.env,
  )
  await writeConversation(h, usageDir, pinned(usage.taskId), USAGE, 9 * 60)
  await writeConversation(h, pagingDir, pinned(paging.taskId), PAGING, 20)
  api(h, ["engine-report", "--task-id", usage.taskId, "--tab", "tab-1", "--kind", "turn-complete"])
  api(h, ["engine-report", "--task-id", paging.taskId, "--tab", "tab-1", "--kind", "turn-start"])
  rove(h, ["theme", "add", packageDir, "--use"])
}

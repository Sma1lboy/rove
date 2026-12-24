import { mkdir, readFile, realpath, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { home } from "../docs/stand.ts"
import { api, rove, worktree } from "../tour/seed.ts"
import { standInClaude } from "../tour/theme.ts"

export interface Chat {
  readonly task: string
  readonly dir: string
}

export async function seedChat(title: string, said: (dir: string) => string): Promise<Chat> {
  const state = join(home.home, ".config/rove/state.json")
  const now = JSON.parse(await readFile(state, "utf8"))
  await writeFile(state, JSON.stringify({ ...now, ...(await standInClaude(home.home)) }))
  rove(home, ["daemon", "restart"])
  const repo = join(home.root, "acme-web")
  const { taskId } = api(home, ["add", "--repo", repo, "--no-parent", "--title", title, "--worktree-name", "dunlin", "--command", "claude", "--start"]) as { taskId: string }
  const dir = await worktree(home, taskId)
  const sid = (api(home, ["get-task", "--task-id", taskId]) as { tabs: { sessionId?: string }[] }).tabs[0]?.sessionId
  if (!sid) throw new Error("the chat session has no id")
  const cwd = await realpath(dir)
  const at = join(home.home, ".claude/projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"))
  const row = (n: number, role: "user" | "assistant", content: unknown) =>
    JSON.stringify({
      type: role,
      uuid: `${sid}-${n}`,
      sessionId: sid,
      cwd,
      timestamp: new Date(Date.now() - 60_000 + n * 1000).toISOString(),
      message: { role, content, ...(role === "assistant" ? { id: `msg_${n}`, model: "claude-sonnet-5-5", usage: { input_tokens: 1, output_tokens: 1 } } : {}) },
    })
  await mkdir(at, { recursive: true })
  await writeFile(join(at, `${sid}.jsonl`), `${[row(0, "user", "Where is it?"), row(1, "assistant", [{ type: "text", text: said(dir) }])].join("\n")}\n`)
  return { task: taskId, dir }
}

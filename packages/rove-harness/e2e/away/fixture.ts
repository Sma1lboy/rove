import { appendFile, chmod, mkdir, realpath, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { type Home, api, rove, seedHome, stopHome } from "../tour/seed.ts"


const MODEL = "claude-sonnet-5-5"
export const LONG = "Choose a session store"
export const BOTS = ["Yuzu", "Alfred"] as const

export interface Chat {
  readonly taskId: string
  readonly title: string
  readonly file: string
  readonly cwd: string
  readonly sessionId: string
  n: number
}

export interface AwayHome {
  readonly home: Home
  readonly chats: Map<string, Chat>
  readonly repo: string
}

const STAND_IN = `#!/bin/sh\nexec "${process.execPath}" "${join(import.meta.dirname, "claude.mjs")}" "$@"\n`

const projectDir = (cwd: string) => cwd.replace(/[^a-zA-Z0-9]/g, "-")

export async function say(chat: Chat, role: "user" | "assistant", text: string): Promise<void> {
  const i = chat.n++
  const line = {
    type: role,
    uuid: `${chat.sessionId}-${i}`,
    sessionId: chat.sessionId,
    cwd: chat.cwd,
    timestamp: new Date().toISOString(),
    message: {
      role,
      content: role === "user" ? text : [{ type: "text", text }],
      ...(role === "assistant"
        ? { id: `msg_${chat.sessionId}_${i}`, model: MODEL, usage: { input_tokens: 1, output_tokens: 1 } }
        : {}),
    },
  }
  await appendFile(chat.file, `${JSON.stringify(line)}\n`)
}

function pinnedSession(h: Home, taskId: string): string {
  for (let i = 0; i < 100; i++) {
    const tabs = (api(h, ["get-task", "--task-id", taskId]) as { tabs?: { sessionId?: string }[] }).tabs
    const id = tabs?.[0]?.sessionId
    if (id) return id
    Bun.sleepSync(100)
  }
  throw new Error(`task ${taskId} started with no pinned session id`)
}

async function chatFor(h: Home, taskId: string, title: string, cwd: string): Promise<Chat> {
  const real = await realpath(cwd)
  const dir = join(h.home, ".claude", "projects", projectDir(real))
  await mkdir(dir, { recursive: true })
  const sessionId = pinnedSession(h, taskId)
  const chat: Chat = { taskId, title, file: join(dir, `${sessionId}.jsonl`), cwd: real, sessionId, n: 0 }
  await writeFile(chat.file, "")
  return chat
}

function worktreeOf(h: Home, taskId: string): string {
  for (let i = 0; i < 100; i++) {
    const task = (api(h, ["get-task", "--task-id", taskId]) as { task: { worktreePath?: string } }).task
    if (task.worktreePath) return task.worktreePath
    Bun.sleepSync(100)
  }
  throw new Error(`task ${taskId} never got a worktree`)
}

export async function seedAway(root: string, roveDir: string, version: string): Promise<AwayHome> {
  const home = await seedHome("full", root, roveDir, version)
  try {
    const bin = join(home.home, "stand-in", "claude")
    await mkdir(join(home.home, "stand-in"), { recursive: true })
    await writeFile(bin, STAND_IN)
    await chmod(bin, 0o755)
    stopHome(home)
    home.env.PATH = `${join(home.home, "stand-in")}:${home.env.PATH ?? ""}`
    const state = join(home.home, ".config", "rove", "state.json")
    const json = JSON.parse(await Bun.file(state).text())
    await writeFile(state, `${JSON.stringify({ ...json, "engineCommand.claude": bin }, null, 2)}\n`)
    const repo = join(root, "acme-api")
    const chats = new Map<string, Chat>()
    for (const title of ["Page the audit log", "Choose a session store", "Tidy the README"]) {
      const { taskId } = api(home, ["add", "--repo", repo, "--no-parent", "--title", title, "--command", "claude", "--start"]) as {
        taskId: string
      }
      const chat = await chatFor(home, taskId, title, worktreeOf(home, taskId))
      chats.set(title, chat)
      await say(chat, "user", `First ask in ${title}`)
      await say(chat, "assistant", `First answer in ${title}`)
      api(home, ["engine-report", "--task-id", taskId, "--tab", "tab-1", "--kind", "turn-complete"])
      if (title === LONG) for (let i = 1; i <= 40; i++) await say(chat, "assistant", `Long reply ${i}: ${"words ".repeat(30)}`)
    }
    for (const name of BOTS) {
      const made = api(home, ["bot-create", "--name", name, "--hello", `Hello ${name}`]) as { taskId: string; home: string }
      const chat = await chatFor(home, made.taskId, name, made.home)
      chats.set(name, chat)
      await say(chat, "user", `First ask in ${name}`)
      await say(chat, "assistant", `First answer in ${name}`)
      api(home, ["engine-report", "--task-id", made.taskId, "--tab", "tab-1", "--kind", "turn-complete"])
    }
    return { home, chats, repo }
  } catch (err) {
    stopHome(home)
    throw err
  }
}

export { api, rove, stopHome }

import { existsSync, readdirSync, readFileSync } from "node:fs"
import { appendFile, mkdir, realpath, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

type Call = (args: readonly string[]) => Promise<Record<string, unknown>>

interface Chat {
  readonly cwd: string
  readonly file: string
  readonly sessionId: string
}

function line(chat: Chat, i: number, size: number): string {
  const role = i % 4 === 0 ? "user" : "assistant"
  const text = `Step ${i}: ${"some words about the change ".repeat(Math.ceil(size / 28))}`
  return `${JSON.stringify({
    type: role,
    uuid: `${chat.sessionId}-${i}`,
    sessionId: chat.sessionId,
    cwd: chat.cwd,
    timestamp: new Date().toISOString(),
    message: {
      role,
      content: role === "user" ? text : [{ type: "text", text }],
      ...(role === "user" ? {} : { id: `msg_${i}`, model: "claude-sonnet-5-5", usage: { input_tokens: 900, output_tokens: 90 } }),
    },
  })}\n`
}

async function chatOf(call: Call, home: string, taskId: string, megabytes: number): Promise<Chat> {
  for (let tries = 0; tries < 100; tries++) {
    const got = (await call(["get-task", "--task-id", taskId])) as { task?: { worktreePath?: string }; tabs?: { sessionId?: string }[] }
    const sessionId = got.tabs?.[0]?.sessionId
    if (got.task?.worktreePath && existsSync(got.task.worktreePath) && sessionId) {
      const cwd = await realpath(got.task.worktreePath)
      const chat = { cwd, sessionId, file: join(home, ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${sessionId}.jsonl`) }
      await mkdir(dirname(chat.file), { recursive: true })
      const rows = Math.ceil((megabytes * 1024 * 1024) / 2300)
      await writeFile(chat.file, Array.from({ length: rows }, (_, i) => line(chat, i, 2000)).join(""))
      return chat
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`task ${taskId} has no worktree or session id`)
}

export async function longChats(call: Call, home: string, running: readonly string[], idle: readonly string[]): Promise<() => void> {
  const live: Chat[] = []
  for (const id of running) live.push(await chatOf(call, home, id, 12))
  for (const id of idle) await chatOf(call, home, id, 4)
  let n = 1_000_000
  const timer = setInterval(() => {
    for (const chat of live) {
      n++
      void appendFile(chat.file, line(chat, n, 1500))
      if (n % 3 === 0) void appendFile(join(chat.cwd, "README.md"), `note ${n}\n`)
    }
  }, 1000)
  return () => clearInterval(timer)
}

interface Profile {
  readonly nodes: readonly { id: number; callFrame: { functionName: string; url: string; lineNumber: number }; children?: number[] }[]
  readonly endTime: number
  readonly startTime: number
  readonly samples: readonly number[]
  readonly timeDeltas: readonly number[]
}

export interface Hot {
  readonly name: string
  readonly selfMs: number
  readonly totalMs: number
}

export function hotIn(profile: Profile, fromEndMs: number, toEndMs: number): Hot[] {
  const byId = new Map(profile.nodes.map((node) => [node.id, node]))
  const parent = new Map<number, number>()
  for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id)
  const nameOf = (id: number): string => {
    const { functionName, url, lineNumber } = byId.get(id)!.callFrame
    return `${functionName || "(anonymous)"} ${url.split("/").slice(-2).join("/")}:${lineNumber}`
  }
  const self = new Map<string, number>()
  const total = new Map<string, number>()
  let at = profile.startTime
  profile.samples.forEach((id, i) => {
    const took = (profile.timeDeltas[i] ?? 0) / 1000
    at += profile.timeDeltas[i] ?? 0
    const beforeEnd = (profile.endTime - at) / 1000
    if (beforeEnd > fromEndMs || beforeEnd < toEndMs || !byId.has(id)) return
    if (byId.get(id)!.callFrame.functionName === "(idle)") return
    const own = nameOf(id)
    self.set(own, (self.get(own) ?? 0) + took)
    const names = new Set<string>()
    for (let node: number | undefined = id; node !== undefined; node = parent.get(node)) names.add(nameOf(node))
    for (const name of names) total.set(name, (total.get(name) ?? 0) + took)
  })
  return [...total].map(([name, totalMs]) => ({ name, totalMs, selfMs: self.get(name) ?? 0 }))
}

export function profileOf(dir: string, pid: number): Profile | null {
  const file = existsSync(dir) ? readdirSync(dir).find((name) => name.endsWith(".cpuprofile") && name.split(".").includes(String(pid))) : undefined
  return file ? (JSON.parse(readFileSync(join(dir, file), "utf8")) as Profile) : null
}

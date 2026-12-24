import { localDay } from "../lib/pure/local-day.ts"
import type { UsageFileRow } from "./ledger.ts"
import { tau } from "./prices.ts"

export interface SessionTask {
  readonly id: string
  readonly parentTaskId?: string
  readonly worktreePath?: string
  readonly repo?: string
  readonly kind?: string
  readonly createdAt?: string
}

export interface ConversationLink {
  readonly taskId: string
  readonly sessionId?: string
}

export interface Use {
  readonly tokens: number
  readonly output: number
  readonly weighted: number
  readonly cost: number
  readonly unpricedTokens: number
}

export interface ChildUse {
  readonly taskId: string
  readonly own: Use
}

export interface SessionUse extends ChildUse {
  readonly total: Use
  readonly children: readonly ChildUse[]
}

export interface EngineUse {
  readonly engine: string
  readonly total: Use
  readonly untied: Use | null
  readonly sessions: readonly SessionUse[]
}

const NONE: Use = { tokens: 0, output: 0, weighted: 0, cost: 0, unpricedTokens: 0 }
const CONVERSATION = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const plus = (a: Use, b: Use): Use => ({
  tokens: a.tokens + b.tokens,
  output: a.output + b.output,
  weighted: a.weighted + b.weighted,
  cost: a.cost + b.cost,
  unpricedTokens: a.unpricedTokens + b.unpricedTokens,
})

const useOf = (row: UsageFileRow): Use => ({
  tokens: row.input + row.output + row.cacheRead + row.cacheWrite,
  output: row.output,
  weighted: tau(row),
  cost: row.cost,
  unpricedTokens: row.unpricedTokens,
})

export function conversationOf(path: string): string | null {
  for (const part of path
    .replace(/\.jsonl$/, "")
    .split(/[\\/]/)
    .reverse()) {
    const id = CONVERSATION.exec(part)?.[0]
    if (id) return id.toLowerCase()
  }
  return null
}

type Resolver = (row: Pick<UsageFileRow, "engine" | "path" | "day">) => string | null

function ownFolder(task: SessionTask, privateRoot: string): string | undefined {
  const at = task.worktreePath
  if (!at) return undefined
  return at.startsWith(`${privateRoot}/`) || (task.kind !== "dir" && at !== task.repo) ? at : undefined
}

export function sessionResolver(
  tasks: readonly SessionTask[],
  links: readonly ConversationLink[],
  folderOf: (engine: string, cwd: string) => string | undefined,
  privateRoot: string,
): Resolver {
  const known = new Set(tasks.map((task) => task.id))
  const byConversation = new Map<string, string>()
  for (const { sessionId, taskId } of links) {
    const id = sessionId?.toLowerCase()
    if (id && known.has(taskId) && !byConversation.has(id)) byConversation.set(id, taskId)
  }
  const folders = new Map<string, Map<string, SessionTask | null>>()
  const foldersOf = (engine: string) => {
    const known = folders.get(engine)
    if (known) return known
    const map = new Map<string, SessionTask | null>()
    for (const task of tasks) {
      const own = ownFolder(task, privateRoot)
      const folder = own ? folderOf(engine, own) : undefined
      if (folder) map.set(folder, map.has(folder) ? null : task)
    }
    folders.set(engine, map)
    return map
  }
  return ({ engine, path, day }) => {
    const conversation = conversationOf(path)
    const linked = conversation ? byConversation.get(conversation) : undefined
    if (linked) return linked
    const owners = foldersOf(engine)
    if (owners.size === 0) return null
    for (const part of path.split(/[\\/]/)) {
      const owner = owners.get(part)
      if (!owner) continue
      return owner.createdAt && day < localDay(Date.parse(owner.createdAt)) ? null : owner.id
    }
    return null
  }
}

function rootsOf(tasks: readonly SessionTask[]): (taskId: string) => string {
  const parents = new Map(tasks.map((task) => [task.id, task.parentTaskId]))
  return (taskId) => {
    const seen = new Set([taskId])
    let at = taskId
    for (let up = parents.get(at); up && parents.has(up) && !seen.has(up); up = parents.get(at)) {
      seen.add(up)
      at = up
    }
    return at
  }
}

const heaviest = (a: Use, b: Use) => b.weighted - a.weighted

export function usageBySession(
  rows: readonly UsageFileRow[],
  since: string,
  tasks: readonly SessionTask[],
  resolve: Resolver,
): EngineUse[] {
  const rootOf = rootsOf(tasks)
  const engines = new Map<string, Map<string | null, Use>>()
  for (const row of rows) {
    if (row.day < since) continue
    const owner = resolve(row)
    const sums = engines.get(row.engine) ?? new Map<string | null, Use>()
    engines.set(row.engine, sums.set(owner, plus(sums.get(owner) ?? NONE, useOf(row))))
  }
  return [...engines]
    .map(([engine, sums]) => {
      const families = new Map<string, ChildUse[]>()
      for (const [taskId, own] of sums) {
        if (taskId === null) continue
        const root = rootOf(taskId)
        families.set(root, [...(families.get(root) ?? []), { taskId, own }])
      }
      return {
        engine,
        total: [...sums.values()].reduce(plus, NONE),
        untied: sums.get(null) ?? null,
        sessions: [...families]
          .map(([taskId, members]) => ({
            taskId,
            own: members.find((member) => member.taskId === taskId)?.own ?? NONE,
            total: members.reduce((sum, member) => plus(sum, member.own), NONE),
            children: members.filter((member) => member.taskId !== taskId).sort((a, b) => heaviest(a.own, b.own)),
          }))
          .sort((a, b) => heaviest(a.total, b.total)),
      }
    })
    .filter((entry) => entry.total.tokens > 0)
    .sort((a, b) => heaviest(a.total, b.total))
}

import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { acquireSync, releaseSync } from "../orchestrator/index/lockfile.ts"
import {
  type BotGroup,
  GROUP_QUEUE,
  type GroupMember,
  type GroupPost,
  type GroupQueued,
  type GroupReply,
  type GroupThread,
  type GroupTurn,
  groupBusy,
  groupTargets,
} from "./group.ts"
import { botsDir } from "./store.ts"

const root = () => join(dirname(botsDir()), "bot-groups")
const valid = /^[a-f0-9-]{36}$/
const dir = (id: string) => {
  if (!valid.test(id)) throw new Error("Invalid group id")
  return join(root(), id)
}
const meta = (id: string) => join(dir(id), "group.json")
const file = (id: string, seq: number) => join(dir(id), `${seq}.json`)
const queueFile = (id: string) => join(dir(id), "queue.json")
const stopFile = (id: string, seq: number) => join(dir(id), `${seq}.stop`)

function save(path: string, value: unknown): void {
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 })
  renameSync(tmp, path)
}

function stored(id: string): BotGroup {
  return JSON.parse(readFileSync(meta(id), "utf8"))
}

function readGroup(id: string): BotGroup {
  const group = existsSync(meta(id)) ? stored(id) : null
  if (!group || group.dissolved) throw new Error("Unknown group")
  return group
}

export function listGroups(): BotGroup[] {
  if (!existsSync(root())) return []
  return readdirSync(root())
    .filter((id) => valid.test(id) && existsSync(meta(id)))
    .map(stored)
    .filter((group) => !group.dissolved)
    .sort((a, b) => b.updated - a.updated)
}

interface SavedTurn extends GroupTurn {
  readonly pid: number
  readonly deadline: number
}

function readTurn(id: string, seq: number): GroupTurn {
  const { pid, deadline, ...turn }: SavedTurn = JSON.parse(readFileSync(file(id, seq), "utf8"))
  if (turn.replies.some((reply) => reply.state === "pending")) {
    try {
      process.kill(pid, 0)
      if (Date.now() <= deadline) return turn
    } catch {}
    return { ...turn, replies: turn.replies.map((r) => (r.state === "pending" ? { ...r, state: "interrupted" } : r)) }
  }
  return turn
}

const readQueue = (id: string): GroupQueued[] =>
  existsSync(queueFile(id)) ? JSON.parse(readFileSync(queueFile(id), "utf8")) : []

export function readThread(id: string): GroupThread {
  const group = readGroup(id)
  const queue = readQueue(id)
  return { group, turn: group.seq ? readTurn(id, group.seq) : null, ...(queue.length && { queue }) }
}

export function earlierTurns(id: string, before: number): GroupTurn[] {
  const turns: GroupTurn[] = []
  for (let seq = Math.min(before - 1, readGroup(id).seq); seq > 0 && turns.length < 8; seq--)
    turns.unshift(readTurn(id, seq))
  return turns
}

function locked<T>(id: string, run: (thread: GroupThread) => T): T {
  if (!existsSync(meta(id))) throw new Error("Unknown group")
  const path = join(dir(id), "write.lock")
  const token = acquireSync(path)
  try {
    return run(readThread(id))
  } finally {
    releaseSync(path, token)
  }
}

function changeGroup<T>(id: string, updated: number, change: (group: BotGroup) => T): T {
  return locked(id, ({ group, turn }) => {
    if (group.updated !== updated || groupBusy(turn)) throw new Error("Group changed or busy")
    return change({ ...group, updated: Math.max(Date.now(), updated + 1) })
  })
}

export function saveGroup(name: string, members: GroupMember[], edit?: Pick<BotGroup, "id" | "updated">): BotGroup {
  const write = (group: BotGroup) => {
    const next = { ...group, name, members }
    save(meta(next.id), next)
    return next
  }
  if (edit) return changeGroup(edit.id, edit.updated, write)
  const id = randomUUID()
  mkdirSync(dir(id), { recursive: true, mode: 0o700 })
  return write({ id, name, members, seq: 0, updated: Date.now() })
}

export function dissolveGroup(id: string, updated: number): void {
  changeGroup(id, updated, (group) => save(meta(id), { ...group, dissolved: group.updated }))
}

export const GROUP_REPLY_MS = 120_000

function recipients(group: BotGroup, text: string, rounds?: number): GroupMember[] {
  const members = groupTargets(group.members, text, rounds)
  if (!members.length) throw new Error("Unknown group mention")
  return members
}

function startTurn(old: BotGroup, post: GroupPost) {
  const rounds = post.rounds ?? 1
  const members = recipients(old, post.text, rounds)
  if (rounds > 1 && members.length < 2) throw new Error("A discussion needs two bots")
  const group = { ...old, seq: old.seq + 1, updated: Math.max(Date.now(), old.updated + 1) }
  const replies: GroupReply[] = []
  for (let round = 1; round <= rounds; round++)
    for (const member of members) replies.push({ member, state: "pending", ...(rounds > 1 && { round }) })
  const turn: SavedTurn = {
    ...post,
    seq: group.seq,
    pid: process.pid,
    deadline: Date.now() + GROUP_REPLY_MS * replies.length + 30_000,
    replies,
  }
  save(file(old.id, turn.seq), turn)
  save(meta(old.id), group)
  return { group, turn }
}

export type StartedTurn = ReturnType<typeof startTurn>

const roster = (group: BotGroup) => group.members.map((m) => m.taskId)

export function postGroup(
  id: string,
  updated: number,
  post: GroupPost,
  wait = false,
): StartedTurn | { queued: string } {
  return locked(id, ({ group, turn, queue = [] }) => {
    const busy = groupBusy(turn) || queue.some((q) => !q.state)
    if (group.updated !== updated || (busy && !wait)) throw new Error("Group changed or busy")
    const named = recipients(group, post.text, post.rounds)
    if ((post.rounds ?? 1) > 1 && named.length < 2) throw new Error("A discussion needs two bots")
    if (!busy) return startTurn(group, post)
    if (queue.length >= GROUP_QUEUE) throw new Error("Group queue full")
    const queued: GroupQueued = { ...post, id: randomUUID(), members: roster(group) }
    save(queueFile(id), [...queue, queued])
    return { queued: queued.id }
  })
}

export function takeQueued(id: string): StartedTurn | null {
  if (!readQueue(id).length) return null
  return locked(id, ({ group, turn, queue = [] }) => {
    if (groupBusy(turn)) return null
    const now = roster(group).join()
    const next = queue.map((q) => (q.state || q.members.join() === now ? q : { ...q, state: "stale" as const }))
    const live = next.find((q) => !q.state)
    save(
      queueFile(id),
      next.filter((q) => q !== live),
    )
    if (!live) return null
    const { id: _, members: __, state: ___, ...post } = live
    return startTurn(group, post)
  })
}

export function cancelQueued(id: string, queued: string): void {
  locked(id, ({ queue = [] }) => {
    if (!queue.some((q) => q.id === queued)) throw new Error("Already sent")
    save(
      queueFile(id),
      queue.filter((q) => q.id !== queued),
    )
  })
}

export function stopGroupTurn(id: string, seq: number): void {
  locked(id, ({ group, turn }) => {
    if (group.seq !== seq || !groupBusy(turn)) throw new Error("Nothing to stop")
    writeFileSync(stopFile(id, seq), "", { mode: 0o600 })
  })
}

export function clearStop(id: string, seq: number): void {
  rmSync(stopFile(id, seq), { force: true })
}

export function groupStopped(id: string, seq: number): boolean {
  if (!existsSync(stopFile(id, seq))) return false
  rmSync(stopFile(id, seq), { force: true })
  return true
}

export function finishGroupReply(id: string, turn: SavedTurn, index: number, reply: GroupReply): SavedTurn {
  const next = { ...turn, replies: turn.replies.map((r, i) => (i === index ? reply : r)) }
  save(file(id, turn.seq), next)
  return next
}

import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { acquireSync, releaseSync } from "../orchestrator/index/lockfile.ts"
import {
  type BotGroup,
  type GroupMember,
  type GroupReply,
  type GroupThread,
  type GroupTurn,
  groupBusy,
  groupRecipients,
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
  const { pid, deadline, text, replies }: SavedTurn = JSON.parse(readFileSync(file(id, seq), "utf8"))
  if (replies.some((reply) => reply.state === "pending")) {
    try {
      process.kill(pid, 0)
      if (Date.now() <= deadline) return { seq, text, replies }
    } catch {}
    return { seq, text, replies: replies.map((r) => (r.state === "pending" ? { ...r, state: "interrupted" } : r)) }
  }
  return { seq, text, replies }
}

export function readThread(id: string): GroupThread {
  const group = readGroup(id)
  return { group, turn: group.seq ? readTurn(id, group.seq) : null }
}

export function earlierTurns(id: string, before: number): GroupTurn[] {
  const turns: GroupTurn[] = []
  for (let seq = Math.min(before - 1, readGroup(id).seq); seq > 0 && turns.length < 8; seq--)
    turns.unshift(readTurn(id, seq))
  return turns
}

function changeGroup<T>(id: string, updated: number, change: (group: BotGroup) => T): T {
  if (!existsSync(meta(id))) throw new Error("Unknown group")
  const path = join(dir(id), "write.lock")
  const token = acquireSync(path)
  try {
    const { group, turn } = readThread(id)
    if (group.updated !== updated || groupBusy(turn)) throw new Error("Group changed or busy")
    return change({ ...group, updated: Math.max(Date.now(), updated + 1) })
  } finally {
    releaseSync(path, token)
  }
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

// Soft: turns stay on disk, but the id stops answering every read and write.
export function dissolveGroup(id: string, updated: number): void {
  changeGroup(id, updated, (group) => save(meta(id), { ...group, dissolved: group.updated }))
}

export const GROUP_REPLY_MS = 120_000

export function startGroupTurn(id: string, updated: number, text: string) {
  return changeGroup(id, updated, (old) => {
    const members = groupRecipients(old.members, text)
    if (!members.length) throw new Error("Unknown group mention")
    const group = { ...old, seq: old.seq + 1 }
    const turn: SavedTurn = {
      seq: group.seq,
      text,
      pid: process.pid,
      deadline: Date.now() + GROUP_REPLY_MS * members.length + 30_000,
      replies: members.map((member) => ({ member, state: "pending" })),
    }
    save(file(id, turn.seq), turn)
    save(meta(id), group)
    return { group, turn }
  })
}

export function finishGroupReply(id: string, turn: SavedTurn, reply: GroupReply): SavedTurn {
  const replies = turn.replies.map((r) => (r.member.taskId === reply.member.taskId ? reply : r))
  const next = { ...turn, replies }
  save(file(id, turn.seq), next)
  return next
}

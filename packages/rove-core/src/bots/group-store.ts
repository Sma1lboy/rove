import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { reactsOnly, withoutReactions } from "../cards/react.ts"
import { markdownAsPlain } from "../lib/pure/display/markdown-plain.ts"
import { acquireSync, releaseSync } from "../orchestrator/index/lockfile.ts"
import { onlyReacts } from "./group-public.ts"
import {
  type BotGroup,
  GROUP_QUEUE,
  GROUP_TURN_MS,
  type GroupFile,
  type GroupMember,
  type GroupPage,
  type GroupPost,
  type GroupQueued,
  type GroupQuote,
  type GroupThread,
  type GroupTurn,
  excerpt,
  groupBusy,
  messageAt,
} from "./group.ts"
import { type BotLook, botLook } from "./look.ts"
import { botsDir } from "./store.ts"

const root = () => join(dirname(botsDir()), "bot-groups")
const valid = /^[a-f0-9-]{36}$/
export const groupDir = (id: string) => dir(id)
const dir = (id: string) => {
  if (!valid.test(id)) throw new Error("Invalid group id")
  return join(root(), id)
}
const meta = (id: string) => join(dir(id), "group.json")
const file = (id: string, seq: number) => join(dir(id), `${seq}.json`)
const queueFile = (id: string) => join(dir(id), "queue.json")
const threadsFile = (id: string) => join(dir(id), "threads.json")
const stopFile = (id: string, seq: number) => join(dir(id), `${seq}.stop`)
const onceFile = (id: string) => join(dir(id), "once.json")
const ONCE_MS = 10 * 60_000
const ONCE_MAX = 50
type SentOnce = { readonly at: number; readonly seq?: number; readonly queued?: string }

function readOnce(id: string): Record<string, SentOnce> {
  try {
    return JSON.parse(readFileSync(onceFile(id), "utf8")) as Record<string, SentOnce>
  } catch {
    return {}
  }
}

function rememberOnce(id: string, once: string, sent: SentOnce): void {
  const kept = Object.entries(readOnce(id))
    .filter(([, e]) => sent.at - e.at < ONCE_MS)
    .slice(-(ONCE_MAX - 1))
  save(onceFile(id), Object.fromEntries([...kept, [once, sent]]))
}

function save(path: string, value: unknown): void {
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 })
  renameSync(tmp, path)
}

const ownerFile = () => join(root(), "owner.json")

export function readOwnerLook(): BotLook | undefined {
  try {
    return botLook(JSON.parse(readFileSync(ownerFile(), "utf8")).look)
  } catch {
    return undefined
  }
}

export function saveOwnerLook(look: BotLook | null): void {
  mkdirSync(root(), { recursive: true })
  save(ownerFile(), look ? { look } : {})
}

function stored(id: string): BotGroup {
  return JSON.parse(readFileSync(meta(id), "utf8"))
}

export function readGroup(id: string): BotGroup {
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

function saidIn(turn: GroupTurn): { text: string; by?: string } | null {
  const reply = turn.replies
    .filter((row) => row.text && !reactsOnly(row.text))
    .sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
    .at(-1)
  if (reply) return { text: withoutReactions(reply.text ?? ""), by: reply.member.name }
  if (!turn.author) return { text: turn.text }
  return onlyReacts(turn.text, turn.files) ? null : { text: withoutReactions(turn.text) }
}

export function groupGlance(group: BotGroup): Pick<BotGroup, "last" | "lastBy" | "lastPlain" | "busy" | "writing"> {
  if (!group.seq) return {}
  const turn = readTurn(group.id, group.seq)
  let said = saidIn(turn)
  for (let seq = turn.seq - 1; !said && seq > 0; seq--) {
    const earlier = turnAt(group.id, seq)
    said = earlier && saidIn(earlier)
  }
  const last = markdownAsPlain(said?.text ?? "", 2000)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120)
  const busy = groupBusy(turn)
  const writing = busy && turn.replies.some((row) => row.state === "pending" && row.typing && row.partial)
  return {
    last,
    lastPlain: true,
    ...(said?.by && { lastBy: said.by }),
    ...(busy && { busy }),
    ...(writing && { writing: true as const }),
  }
}

function freeName(name: string): string {
  const taken = new Set(listGroups().map((group) => group.name))
  if (!taken.has(name)) return name
  for (let n = 2; ; n++) if (!taken.has(`${name} ${n}`)) return `${name} ${n}`
}

interface SavedTurn extends GroupTurn {
  readonly pid: number
  readonly deadline: number
}

export function readTurn(id: string, seq: number): GroupTurn {
  const { pid, deadline, ...turn }: SavedTurn = JSON.parse(readFileSync(file(id, seq), "utf8"))
  if (!groupBusy(turn)) return turn
  try {
    process.kill(pid, 0)
    if (Date.now() <= deadline || turn.replies.some((r) => r.ask)) return turn
  } catch {}
  const { open: _, ...closed } = turn
  const replies = turn.replies.map((r) => (r.state === "pending" ? { ...r, state: "interrupted" as const } : r))
  return { ...closed, replies, ended: "interrupted" }
}

const readQueue = (id: string): GroupQueued[] =>
  existsSync(queueFile(id)) ? JSON.parse(readFileSync(queueFile(id), "utf8")) : []

export function readThread(id: string): GroupThread {
  const group = readGroup(id)
  const queue = readQueue(id)
  return { group, turn: group.seq ? readTurn(id, group.seq) : null, ...(queue.length && { queue }) }
}

export function earlierTurns(id: string, before: number, main = false, limit = 8): GroupTurn[] {
  const turns: GroupTurn[] = []
  const from = Math.min(before - 1, readGroup(id).seq)
  for (let seq = from; seq > 0 && turns.length < limit && from - seq < limit * 3; seq--) {
    const turn = readTurn(id, seq)
    if (!main || !turn.thread) turns.unshift(turn)
  }
  return turns
}

export function scanTurns(
  id: string,
  from: number,
  step: 1 | -1,
  each: (turn: GroupTurn | null, seq: number) => boolean,
): void {
  const last = readGroup(id).seq
  for (let seq = step < 0 ? Math.min(from, last) : from; seq > 0 && seq <= last; seq += step) {
    let turn: GroupTurn | null = null
    try {
      turn = readTurn(id, seq)
    } catch {}
    if (!each(turn, seq)) return
  }
}

export function threadTurns(
  id: string,
  root: string,
  before = Number.POSITIVE_INFINITY,
  limit = 8,
  after?: number,
): GroupTurn[] {
  const seqs = readThreads(id)[root]?.seqs ?? []
  const page =
    after === undefined
      ? seqs.filter((seq) => seq < before).slice(-limit)
      : seqs.filter((seq) => seq > after).slice(0, limit)
  return page.map((seq) => readTurn(id, seq))
}

export function turnAt(id: string, seq: number): GroupTurn | null {
  try {
    return seq > 0 && seq <= readGroup(id).seq ? readTurn(id, seq) : null
  } catch {
    return null
  }
}

export function changeTurn(id: string, seq: number, change: (turn: GroupTurn) => GroupTurn): void {
  locked(id, () => {
    const { pid, deadline, ...turn }: SavedTurn = JSON.parse(readFileSync(file(id, seq), "utf8"))
    save(file(id, seq), { ...change(turn), pid, deadline })
  })
}

export const lockedGroup = <T>(id: string, run: () => T): T => locked(id, run)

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
    const next = { ...group, members }
    save(meta(next.id), next)
    return next
  }
  if (edit) return changeGroup(edit.id, edit.updated, (group) => write({ ...group, name }))
  const id = randomUUID()
  mkdirSync(dir(id), { recursive: true, mode: 0o700 })
  return write({ id, name: freeName(name), members, seq: 0, updated: Date.now() })
}

export function dissolveGroup(id: string, updated: number): void {
  changeGroup(id, updated, (group) => save(meta(id), { ...group, dissolved: group.updated }))
}

export const GROUP_REPLY_MS = 10 * 60_000
export const GROUP_THREAD_PAGE = 30

function resolvePost(id: string, post: GroupPost, replyTo?: string, threadOf?: string): GroupPost {
  const quoted = replyTo ? readMessage(id, replyTo) : null
  if (replyTo && !quoted) throw new Error("Quoted message not found")
  const root = threadOf ? readMessage(id, threadOf) : null
  if (threadOf && !root) throw new Error("Thread not found")
  const thread = root ? (root.thread ?? threadOf) : undefined
  return { ...post, ...(quoted && { quote: quoted.quote }), ...(thread && { thread }) }
}

export interface GroupThreadIndex {
  readonly [root: string]: { readonly seqs: readonly number[]; readonly at: number }
}

export const readThreads = (id: string): GroupThreadIndex =>
  existsSync(threadsFile(id)) ? JSON.parse(readFileSync(threadsFile(id), "utf8")) : {}

const REF = /^([1-9]\d{0,8})(?:\.([1-9]\d{0,3}))?$/

export function readMessage(id: string, ref: string): { quote: GroupQuote; thread?: string; text: string } | null {
  const [, seqText, nText] = REF.exec(ref) ?? []
  const seq = Number(seqText)
  if (!seq || seq > readGroup(id).seq) return null
  let turn: GroupTurn
  try {
    turn = readTurn(id, seq)
  } catch {
    return null
  }
  const row = nText ? messageAt(turn, Number(nText)) : null
  if (nText && (row?.state !== "done" || !row.text)) return null
  const stored = row ? (row.text ?? "") : turn.text
  const text = row || turn.author ? withoutReactions(stored) : stored
  const by = row?.member ?? turn.author
  const quote = { ref, ...(by && { member: by }), excerpt: excerpt(text) }
  return { quote, ...(turn.thread && { thread: turn.thread }), text }
}

type BotPost = Pick<GroupTurn, "author" | "call" | "status" | "fault">

function startTurn(old: BotGroup, { text, files, pages, quote, thread }: GroupPost, by?: BotPost) {
  const group = { ...old, seq: old.seq + 1, updated: Math.max(Date.now(), old.updated + 1) }
  const turn: SavedTurn = {
    text,
    ...(files && { files }),
    ...(pages && { pages }),
    ...(quote && { quote }),
    ...(thread && { thread }),
    ...by,
    seq: group.seq,
    at: Date.now(),
    ...(!by && { open: true as const }),
    pid: process.pid,
    deadline: Date.now() + GROUP_TURN_MS + GROUP_REPLY_MS,
    replies: [],
  }
  save(file(old.id, turn.seq), turn)
  if (thread) {
    const all = readThreads(old.id)
    const seqs = [...(all[thread]?.seqs ?? []), turn.seq]
    save(threadsFile(old.id), { ...all, [thread]: { seqs, at: turn.at } })
  }
  save(meta(old.id), group)
  return { group, turn }
}

export type StartedTurn = ReturnType<typeof startTurn>

const roster = (group: BotGroup) => group.members.map((m) => m.taskId)

export function postGroup(
  id: string,
  updated: number,
  given: GroupPost,
  wait = false,
  refs: { replyTo?: string; thread?: string; once?: string } = {},
): StartedTurn | { queued: string } | { again: number | null } {
  return locked(id, ({ group, turn, queue = [] }) => {
    const prior = refs.once ? readOnce(id)[refs.once] : undefined
    if (prior) return prior.queued ? { queued: prior.queued } : { again: prior.seq ?? null }
    const post = resolvePost(id, given, refs.replyTo, refs.thread)
    const busy = groupBusy(turn) || queue.some((q) => !q.state)
    if (group.updated !== updated || (busy && !wait)) throw new Error("Group changed or busy")
    if (!busy) {
      const started = startTurn(group, post)
      if (refs.once) rememberOnce(id, refs.once, { at: Date.now(), seq: started.turn.seq })
      return started
    }
    if (queue.length >= GROUP_QUEUE) throw new Error("Group queue full")
    const queued: GroupQueued = {
      text: post.text,
      ...(post.files && { files: post.files }),
      ...(post.quote && { quote: post.quote }),
      ...(post.thread && { thread: post.thread }),
      id: randomUUID(),
      members: roster(group),
    }
    save(queueFile(id), [...queue, queued])
    if (refs.once) rememberOnce(id, refs.once, { at: Date.now(), queued: queued.id })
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

const DEDUPE_TURNS = 40

export function postBotMessage(
  id: string,
  text: string,
  by: BotPost,
  replyTo?: string,
  files?: readonly GroupFile[],
  pages?: readonly GroupPage[],
): { seq: number; again?: true } {
  return locked(id, ({ group }) => {
    for (let seq = group.seq; seq > 0 && seq > group.seq - DEDUPE_TURNS && by.call; seq--) {
      const seen = readTurn(id, seq)
      if (seen.call === by.call && seen.author?.taskId === by.author?.taskId) return { seq, again: true as const }
    }
    const post = { text, ...(files?.length ? { files } : {}), ...(pages?.length ? { pages } : {}) }
    return { seq: startTurn(group, resolvePost(id, post, replyTo), by).turn.seq }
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

export function saveTurn(id: string, turn: SavedTurn): SavedTurn {
  save(file(id, turn.seq), turn)
  return turn
}

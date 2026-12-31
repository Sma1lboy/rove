import { execFile } from "node:child_process"
import { open, stat } from "node:fs/promises"
import { StringDecoder } from "node:string_decoder"
import { saysQuiet, withoutEngineNotes } from "@sma1lboy/rove-core/bots/quiet.ts"
import { BOT_CHECKIN, BOT_WAKE } from "@sma1lboy/rove-core/bots/store.ts"
import { withoutReactions } from "@sma1lboy/rove-core/cards/react.ts"
import { snippetOf } from "@sma1lboy/rove-core/lib/pure/display/search-words.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { relayedVia } from "../../connectors/inbound-log.ts"
import type { HistoryPos } from "./history-window.ts"
import {
  type ConversationLink,
  type SearchableTask,
  type SkipReason,
  type TaskConversation,
  inBatches,
  taskConversations,
} from "./search/task-conversations.ts"

export type { ConversationLink, SearchableTask, SkipReason }

export const PER_SESSION = 3
const READ_BATCH = 8
const NEWEST_FILES = 64
const READ_BUDGET_MS = 1500
const SESSION_SCAN_BYTES = 256 * 1024 * 1024
const PAGE_SCAN_BYTES = 16 * 1024 * 1024
const ARG_CHARS = process.platform === "win32" ? 24_000 : 400_000

export interface SearchMatch {
  readonly taskId: string
  readonly title: string
  readonly tabId?: string
  readonly sessionId?: string
  readonly machine?: string
  readonly role: "user" | "assistant"
  readonly at: string
  readonly snippet: string
  readonly from?: string
}

export interface SearchResult {
  readonly query: string
  readonly matches: readonly SearchMatch[]
  readonly skipped: readonly { readonly taskId: string; readonly reason: SkipReason }[]
  readonly truncated: boolean
}

export interface SearchOptions {
  readonly links?: readonly ConversationLink[]
  readonly budgetMs?: number
  readonly scanBytes?: number
}

interface Candidate extends TaskConversation {
  readonly path: string | null
  readonly mtimeMs: number
}

interface MessageHit {
  readonly role: "user" | "assistant"
  readonly at: string
  readonly snippet: string
  readonly exact: boolean
  readonly from?: string
}

const botHidden = (role: string, text: string): boolean =>
  role === "user" ? text.startsWith(BOT_WAKE) || text.includes(BOT_CHECKIN) : saysQuiet(text)

export function matchMessages(messages: readonly Message[], query: string, max: number): MessageHit[] {
  const exact: MessageHit[] = []
  const loose: MessageHit[] = []
  for (const m of messages) {
    if (m.role !== "user" && m.role !== "assistant") continue
    let from: string | undefined
    const said = m.blocks.flatMap((b) => {
      if (b.type !== "text") return []
      let text = m.role === "user" ? withoutEngineNotes(b.text) : withoutReactions(b.text)
      const via = m.role === "user" ? relayedVia(text) : null
      if (via) {
        text = via.text
        from = "sender" in via ? (via.sender ?? "") : ""
      }
      const found = botHidden(m.role, text) ? null : snippetOf(text, query)
      return found ? [found] : []
    })
    const best = said.find((s) => s.exact) ?? said[0]
    if (!best) continue
    const into = best.exact ? exact : loose
    const by = from === undefined ? {} : { from }
    into.push({ role: m.role, at: m.timestamp, snippet: best.text, exact: best.exact, ...by })
    if (exact.length >= max) break
  }
  return [...exact, ...loose].slice(0, max)
}

export const prefilterTokens = (query: string): readonly string[] =>
  [
    ...new Set(
      query
        .toLowerCase()
        .split(/["\\\s]+/)
        .filter(Boolean),
    ),
  ].sort((a, b) => b.length - a.length)

const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const phrasePattern = (query: string): string =>
  query
    .split(/["\\\s]+/)
    .filter(Boolean)
    .map(literal)
    .join(String.raw`(?:\s|["\\nrt])+`)

async function candidatesOf(found: readonly TaskConversation[]): Promise<Candidate[]> {
  const rows = await inBatches(found, async (c): Promise<Candidate | null> => {
    const path = await c.reader.transcriptPath(c.sessionId, c.task.worktreePath || c.task.repo).catch(() => null)
    if (!path) return c.earlier ? null : { ...c, path: null, mtimeMs: 0 }
    const mtimeMs = await stat(path).then(
      (s) => s.mtimeMs,
      () => 0,
    )
    return { ...c, path, mtimeMs }
  })
  return rows.filter((c) => c !== null).sort((a, b) => b.mtimeMs - a.mtimeMs)
}

function argBatches(paths: readonly string[]): string[][] {
  const batches: string[][] = []
  let room = 0
  for (const path of paths) {
    room -= path.length + 1
    if (room < 0) {
      batches.push([])
      room = ARG_CHARS - path.length
    }
    batches.at(-1)?.push(path)
  }
  return batches
}

const ripgrep = (paths: readonly string[], pattern: string): Promise<string[] | null> =>
  new Promise((resolve) =>
    execFile(
      "rg",
      ["--no-config", "-l", "-i", "--no-messages", "-e", pattern, "--", ...paths],
      { maxBuffer: 64 * 1024 * 1024 },
      (err, stdout) =>
        resolve((err as NodeJS.ErrnoException | null)?.code === "ENOENT" ? null : stdout.split("\n").filter(Boolean)),
    ),
  )

async function filesContaining(paths: readonly string[], pattern: string): Promise<Set<string>> {
  if (pattern === "") return new Set(paths)
  const hits = new Set<string>()
  for (const batch of argBatches(paths)) {
    const listed = await ripgrep(batch, pattern)
    if (listed) for (const path of listed) hits.add(path)
    else for (const path of batch) if (await fileHas(path, new RegExp(pattern, "iu")).catch(() => false)) hits.add(path)
  }
  return hits
}

const CARRY_CHARS = 1024

async function fileHas(path: string, wanted: RegExp): Promise<boolean> {
  const file = await open(path)
  try {
    const decoder = new StringDecoder("utf8")
    const chunk = Buffer.allocUnsafe(1024 * 1024)
    let carry = ""
    for (let pos = 0; ; ) {
      const { bytesRead } = await file.read(chunk, 0, chunk.length, pos)
      if (bytesRead === 0) return false
      pos += bytesRead
      const text = carry + decoder.write(chunk.subarray(0, bytesRead))
      if (wanted.test(text)) return true
      carry = text.slice(-CARRY_CHARS)
    }
  } finally {
    await file.close()
  }
}

const KEPT_WORDS = 12
const KEPT_FILES = 20_000
const lacking = new Map<string, { readonly mtimeMs: number; readonly words: string[] }>()

const lacks = (c: Candidate, word: string): boolean => {
  const known = c.path === null ? undefined : lacking.get(c.path)
  return known !== undefined && known.mtimeMs === c.mtimeMs && known.words.some((absent) => word.includes(absent))
}

function rememberLacking(c: Candidate, word: string): void {
  if (c.path === null) return
  const known = lacking.get(c.path)
  const words = known?.mtimeMs === c.mtimeMs ? known.words : []
  lacking.delete(c.path)
  lacking.set(c.path, { mtimeMs: c.mtimeMs, words: [word, ...words].slice(0, KEPT_WORDS) })
  if (lacking.size > KEPT_FILES) lacking.delete(lacking.keys().next().value as string)
}

async function withPattern(list: readonly Candidate[], pattern: string): Promise<Candidate[]> {
  const has = await filesContaining(
    list.flatMap((c) => c.path ?? []),
    pattern,
  )
  return list.filter((c) => c.path === null || has.has(c.path))
}

async function withWords(list: readonly Candidate[], words: readonly string[]): Promise<readonly Candidate[]> {
  let left = list.filter((c) => !words.some((word) => lacks(c, word)))
  for (const word of words) {
    const has = await withPattern(left, literal(word))
    const kept = new Set(has)
    for (const c of left) if (!kept.has(c)) rememberLacking(c, word)
    left = has
  }
  return left
}

async function scanSession(
  c: Candidate,
  query: string,
  wantsPhrase: boolean,
  deadline: number,
  scanBytes: number,
): Promise<{ readonly hits: readonly MessageHit[]; readonly complete: boolean }> {
  const hitsIn = (messages: readonly Message[]) => matchMessages([...messages].reverse(), query, PER_SESSION)
  if (!c.reader.readHistoryWindow) return { hits: hitsIn(await c.reader.readHistory(c.sessionId)), complete: true }
  const match = prefilterTokens(query)
  let found: Message[] = []
  let before: HistoryPos | undefined
  let read = 0
  for (;;) {
    const page = await c.reader.readHistoryWindow(c.sessionId, {
      limit: PER_SESSION,
      readBudget: Math.min(PAGE_SCAN_BYTES, scanBytes - read),
      ...(match.length > 0 ? { match } : {}),
      ...(before ? { before } : {}),
    })
    found = [...page.messages, ...found]
    read += page.bytesRead ?? 0
    const hits = hitsIn(found)
    if (!page.hasOlder || hits.filter((hit) => hit.exact || !wantsPhrase).length >= PER_SESSION)
      return { hits, complete: true }
    if (read >= scanBytes || Date.now() >= deadline) return { hits, complete: false }
    before = page.first
  }
}

export async function searchTasks(
  tasks: readonly SearchableTask[],
  query: string,
  limit: number,
  { links = [], budgetMs = READ_BUDGET_MS, scanBytes = SESSION_SCAN_BYTES }: SearchOptions = {},
): Promise<SearchResult> {
  const deadline = Date.now() + budgetMs
  const { found, skipped } = await taskConversations(tasks, links)
  const candidates = await candidatesOf(found)
  const exact: SearchMatch[] = []
  const loose: { readonly match: SearchMatch; readonly mtimeMs: number }[] = []
  const seen = new Set<string>()
  let cut = false

  const read = async (list: readonly Candidate[], wantsPhrase: boolean, enough: () => boolean): Promise<void> => {
    for (let at = 0; at < list.length; at += READ_BATCH) {
      if (enough() || Date.now() >= deadline) {
        cut = true
        return
      }
      const batch = list.slice(at, at + READ_BATCH)
      const scans = await Promise.all(
        batch.map((c) =>
          scanSession(c, query, wantsPhrase, deadline, scanBytes).catch(() => ({ hits: [], complete: true })),
        ),
      )
      for (const [i, scan] of scans.entries()) {
        const c = batch[i] as Candidate
        if (!scan.complete) cut = true
        for (const { exact: phrased, ...hit } of scan.hits) {
          const key = `${c.task.id}\0${hit.role}\0${hit.at}\0${hit.snippet}`
          if (seen.has(key)) continue
          seen.add(key)
          const match: SearchMatch = {
            taskId: c.task.id,
            title: c.task.title,
            ...(c.tabId ? { tabId: c.tabId } : {}),
            ...(c.earlier ? { sessionId: c.sessionId } : {}),
            ...hit,
          }
          if (phrased) exact.push(match)
          else loose.push({ match, mtimeMs: c.mtimeMs })
        }
      }
    }
  }

  const words = prefilterTokens(query)
  const phrase = phrasePattern(query)
  const enoughExact = () => exact.length >= limit
  const newest = candidates.slice(0, NEWEST_FILES).filter((c) => !words.some((word) => lacks(c, word)))
  const first = new Set(await withPattern(newest, phrase))
  await read([...first], true, enoughExact)
  if (enoughExact()) cut ||= candidates.length > first.size
  else if (Date.now() >= deadline) cut = true
  else {
    const rest = words.length > 1 ? candidates : candidates.slice(NEWEST_FILES)
    const wordy = (await withWords(rest, words)).filter((c) => !first.has(c))
    const phrased = new Set(words.length > 1 ? await withPattern(wordy, phrase) : wordy)
    await read([...phrased], true, enoughExact)
    await read(
      wordy.filter((c) => !phrased.has(c)),
      false,
      () => exact.length + loose.length >= limit,
    )
  }
  loose.sort((a, b) => b.mtimeMs - a.mtimeMs)
  const matches = [...exact, ...loose.map((row) => row.match)]
  return {
    query,
    matches: matches.slice(0, limit),
    skipped,
    truncated: cut || matches.length > limit,
  }
}

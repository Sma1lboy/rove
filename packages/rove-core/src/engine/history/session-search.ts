import { execFile } from "node:child_process"
import { open, stat } from "node:fs/promises"
import { StringDecoder } from "node:string_decoder"
import { saysQuiet } from "@sma1lboy/rove-core/bots/quiet.ts"
import { BOT_CHECKIN, BOT_WAKE } from "@sma1lboy/rove-core/bots/store.ts"
import { sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import {
  type EngineHistoryReader,
  type MatchSession,
  protocolEntry,
  supportsStructuredHistory,
} from "@sma1lboy/rove-core/engine/core/registry.ts"
import { readTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { HistoryPos } from "./history-window.ts"
import { withLoadedPrompt } from "./task-transcript.ts"

export type SearchableTask = import("./task-transcript.ts").TranscriptOrigin &
  Pick<SerializedTask, "id" | "title" | "repo" | "worktreePath" | "vendor" | "origin">

export const PER_SESSION = 3
const SNIPPET_RADIUS = 60
const READ_BATCH = 8
const READ_BUDGET_MS = 1500
const SESSION_SCAN_BYTES = 256 * 1024 * 1024
const PAGE_SCAN_BYTES = 16 * 1024 * 1024

export interface SearchMatch {
  readonly taskId: string
  readonly title: string
  readonly tabId?: string
  readonly role: "user" | "assistant"
  readonly at: string
  readonly snippet: string
}

export type SkipReason = "other-machine" | "engine-unsupported"

export interface SearchResult {
  readonly query: string
  readonly matches: readonly SearchMatch[]
  readonly skipped: readonly { readonly taskId: string; readonly reason: SkipReason }[]
  readonly truncated: boolean
}

interface Candidate {
  readonly task: SearchableTask
  readonly reader: EngineHistoryReader
  readonly sessionId: string
  readonly tabId?: string
  readonly path: string | null
  mtimeMs: number
}

export function snippetOf(text: string, needle: string): string | null {
  const flat = text.replace(/\s+/g, " ")
  const want = needle.replace(/\s+/g, " ")
  const at = flat.toLowerCase().indexOf(want.toLowerCase())
  if (at < 0) return null
  const start = Math.max(0, at - SNIPPET_RADIUS)
  const end = Math.min(flat.length, at + want.length + SNIPPET_RADIUS)
  return `${start > 0 ? "…" : ""}${flat.slice(start, end).trim()}${end < flat.length ? "…" : ""}`
}

const botHidden = (role: string, text: string): boolean =>
  role === "user" ? text.startsWith(BOT_WAKE) || text.includes(BOT_CHECKIN) : saysQuiet(text)

export function matchMessages(
  messages: readonly Message[],
  needle: string,
  max: number,
): { readonly role: "user" | "assistant"; readonly at: string; readonly snippet: string }[] {
  const out: { role: "user" | "assistant"; at: string; snippet: string }[] = []
  for (const m of messages) {
    if (m.role !== "user" && m.role !== "assistant") continue
    for (const b of m.blocks) {
      if (b.type !== "text" || botHidden(m.role, b.text)) continue
      const snippet = snippetOf(b.text, needle)
      if (snippet === null) continue
      out.push({ role: m.role, at: m.timestamp, snippet })
      break
    }
    if (out.length >= max) break
  }
  return out
}

export function prefilterToken(query: string): string {
  return query.split(/["\\\s]+/).reduce((a, b) => (b.length > a.length ? b : a), "")
}

async function candidatesOf(
  tasks: readonly SearchableTask[],
  skipped: { taskId: string; reason: SkipReason }[],
): Promise<Candidate[]> {
  const claimed = new Set<string>()
  const pinned: Candidate[] = []
  const unpinned: { task: SearchableTask; reader: EngineHistoryReader; worktree: string }[] = []
  const sharedDirs = new Map<string, number>()
  const matchers = new Map<EngineHistoryReader, MatchSession | undefined>()
  const matcherOf = (reader: EngineHistoryReader): MatchSession | undefined => {
    if (!matchers.has(reader)) matchers.set(reader, reader.sessionMatcher?.() ?? reader.matchSession)
    return matchers.get(reader)
  }
  for (const t of tasks) if (t.worktreePath) sharedDirs.set(t.worktreePath, (sharedDirs.get(t.worktreePath) ?? 0) + 1)

  for (const task of tasks) {
    if (task.origin) {
      skipped.push({ taskId: task.id, reason: "other-machine" })
      continue
    }
    const vendor = task.vendor as VendorId | undefined
    const tabs = (readTabsSnapshot(task.id)?.tabs ?? []).filter((t) => t.kind === "engine")
    let any = false
    for (const tab of tabs) {
      const tabVendor = (tab.vendor as VendorId | undefined) ?? vendor
      if (!tabVendor || !supportsStructuredHistory(sessionProtocol(tabVendor)) || !tab.sessionId) continue
      if (claimed.has(tab.sessionId)) continue
      claimed.add(tab.sessionId)
      const reader = protocolEntry(tabVendor).history
      pinned.push({ task, reader, sessionId: tab.sessionId, tabId: tab.id, path: null, mtimeMs: 0 })
      any = true
    }
    if (any) continue
    if (!vendor || !supportsStructuredHistory(sessionProtocol(vendor))) {
      skipped.push({ taskId: task.id, reason: "engine-unsupported" })
      continue
    }
    const worktree = task.worktreePath
    const reader = protocolEntry(vendor).history
    const matchSession = matcherOf(reader)
    if (worktree && matchSession) {
      const sessionId = await matchSession(worktree, await withLoadedPrompt(task).catch(() => task))
      if (sessionId && !claimed.has(sessionId)) {
        claimed.add(sessionId)
        pinned.push({ task, reader, sessionId, path: null, mtimeMs: 0 })
      }
      continue
    }
    if (worktree && (sharedDirs.get(worktree) ?? 0) === 1) {
      unpinned.push({ task, reader, worktree })
    }
  }
  const listed = await Promise.all(
    unpinned.map(async ({ task, reader, worktree }) =>
      (await reader.listSessionIdsForWorktree(worktree))
        .filter((id) => !claimed.has(id))
        .map((sessionId): Candidate => ({ task, reader, sessionId, path: null, mtimeMs: 0 })),
    ),
  )
  const all = [...pinned, ...listed.flat()]
  return Promise.all(
    all.map(async (c) => {
      const worktree = c.task.worktreePath || c.task.repo
      const path = await c.reader.transcriptPath(c.sessionId, worktree).catch(() => null)
      const mtimeMs = path
        ? await stat(path).then(
            (s) => s.mtimeMs,
            () => 0,
          )
        : 0
      return { ...c, path, mtimeMs }
    }),
  )
}

async function filesContaining(paths: readonly string[], token: string): Promise<Set<string>> {
  if (paths.length === 0 || token === "") return new Set(paths)
  const listed = await new Promise<Set<string> | null>((resolve) =>
    execFile(
      "rg",
      ["-l", "-i", "-F", "--no-messages", "--", token, ...paths],
      { maxBuffer: 64 * 1024 * 1024 },
      (err, stdout) =>
        resolve(
          (err as NodeJS.ErrnoException | null)?.code === "ENOENT" ? null : new Set(stdout.split("\n").filter(Boolean)),
        ),
    ),
  )
  if (listed) return listed
  const needle = token.toLowerCase()
  const hits = new Set<string>()
  for (const p of paths) if (await fileHas(p, needle).catch(() => false)) hits.add(p)
  return hits
}

async function fileHas(path: string, needle: string): Promise<boolean> {
  const file = await open(path)
  try {
    const decoder = new StringDecoder("utf8")
    const chunk = Buffer.allocUnsafe(1024 * 1024)
    let carry = ""
    for (let pos = 0; ; ) {
      const { bytesRead } = await file.read(chunk, 0, chunk.length, pos)
      if (bytesRead === 0) return false
      pos += bytesRead
      const text = carry + decoder.write(chunk.subarray(0, bytesRead)).toLowerCase()
      if (text.includes(needle)) return true
      carry = text.slice(-needle.length)
    }
  } finally {
    await file.close()
  }
}

async function scanSession(
  c: Candidate,
  query: string,
  token: string,
  max: number,
  deadline: number,
  scanBytes: number,
): Promise<{ readonly messages: readonly Message[]; readonly complete: boolean }> {
  if (!c.reader.readHistoryWindow) return { messages: await c.reader.readHistory(c.sessionId), complete: true }
  const found: Message[] = []
  let before: HistoryPos | undefined
  let read = 0
  for (;;) {
    const page = await c.reader.readHistoryWindow(c.sessionId, {
      limit: max,
      readBudget: Math.min(PAGE_SCAN_BYTES, scanBytes - read),
      ...(token ? { match: token.toLowerCase() } : {}),
      ...(before ? { before } : {}),
    })
    found.unshift(...page.messages)
    read += page.bytesRead ?? 0
    if (!page.hasOlder || matchMessages([...found].reverse(), query, max).length >= max)
      return { messages: found, complete: true }
    if (read >= scanBytes || Date.now() >= deadline) return { messages: found, complete: false }
    before = page.first
  }
}

export async function searchTasks(
  tasks: readonly SearchableTask[],
  query: string,
  limit: number,
  budgetMs = READ_BUDGET_MS,
  scanBytes = SESSION_SCAN_BYTES,
): Promise<SearchResult> {
  const started = Date.now()
  const skipped: { taskId: string; reason: SkipReason }[] = []
  const candidates = await candidatesOf(tasks, skipped)
  const withPath = candidates.filter((c) => c.path !== null).map((c) => c.path as string)
  const hits = await filesContaining(withPath, prefilterToken(query))
  const toRead = candidates.filter((c) => c.path === null || hits.has(c.path)).sort((a, b) => b.mtimeMs - a.mtimeMs)
  const matches: SearchMatch[] = []
  const token = prefilterToken(query)
  let complete = true
  let scanned = 0
  while (scanned < toRead.length && matches.length < limit && Date.now() - started < budgetMs) {
    const batch = toRead.slice(scanned, scanned + READ_BATCH)
    const read = await Promise.all(
      batch.map((c) =>
        scanSession(c, query, token, PER_SESSION, started + budgetMs, scanBytes).catch(() => ({
          messages: [],
          complete: true,
        })),
      ),
    )
    for (const [i, scan] of read.entries()) {
      const c = batch[i] as Candidate
      scanned++
      if (!scan.complete) complete = false
      for (const m of matchMessages(
        [...scan.messages].reverse(),
        query,
        Math.min(PER_SESSION, limit - matches.length),
      )) {
        matches.push({ taskId: c.task.id, title: c.task.title, ...(c.tabId ? { tabId: c.tabId } : {}), ...m })
      }
      if (matches.length >= limit) break
    }
  }
  return { query, matches, skipped, truncated: scanned < toRead.length || !complete }
}

import { randomUUID } from "node:crypto"
import { appendFile, mkdir, readdir, realpath, stat, unlink } from "node:fs/promises"
import path from "node:path"
import { isObject } from "@sma1lboy/rove-core/lib/is-object.ts"
import type { EngineUsageSnapshot, Message } from "@sma1lboy/rove-core/types/engine.ts"
import { isJsonlLineWithinBound, readTextFileBounded } from "../file-bounds"
import { type HistoryRange, foldLargeFile, fullHistory, largeHistory } from "../large-history.ts"
import type { EngineHistoryReader } from "../registry.ts"
import { vendorConfigHome } from "../vendor-home"
import { probeContext, probedContext } from "./context-probe"
import { foldSessionUsage, parseJsonl, parseSessionRaw } from "./history-parse"

export { parseJsonl } from "./history-parse"

export interface HistoryDeps {
  projectsDir(): string
  readdir(p: string): Promise<string[]>
  readFile(p: string): Promise<string>
  pathExists(p: string): Promise<boolean>
}

const defaultDeps: HistoryDeps = {
  projectsDir() {
    return path.join(vendorConfigHome("claude"), "projects")
  },
  async readdir(p) {
    try {
      return await readdir(p)
    } catch {
      return []
    }
  },
  async readFile(p) {
    return await readTextFileBounded(p)
  },
  async pathExists(p) {
    try {
      await readdir(p)
      return true
    } catch {
      return false
    }
  },
}

export function encodeCwd(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, "-")
}

export interface WorktreeSessionFile {
  readonly sessionId: string
  readonly path: string
  readonly mtimeMs: number
}

export async function listSessionFilesForWorktree(worktree: string): Promise<WorktreeSessionFile[]> {
  if (!worktree) return []
  const dir = path.join(
    vendorConfigHome("claude"),
    "projects",
    encodeCwd(await realpath(worktree).catch(() => worktree)),
  )
  let entries: string[]
  try {
    entries = await readdir(dir)
  } catch {
    return []
  }
  const out: WorktreeSessionFile[] = []
  for (const entry of entries) {
    if (!entry.endsWith(".jsonl")) continue
    const full = path.join(dir, entry)
    let mtimeMs = 0
    try {
      mtimeMs = (await stat(full)).mtimeMs
    } catch {}
    out.push({ sessionId: entry.slice(0, -".jsonl".length), path: full, mtimeMs })
  }
  out.sort((a, b) => b.mtimeMs - a.mtimeMs)
  return out
}

export async function latestTranscriptMtimeForWorktree(worktree: string): Promise<number> {
  const files = await listSessionFilesForWorktree(worktree)
  return files[0]?.mtimeMs ?? 0
}

export async function readHistory(sessionId: string, deps: HistoryDeps = defaultDeps): Promise<readonly Message[]> {
  return (await historyWindow(sessionId, deps)).messages
}

async function historyWindow(sessionId: string, deps: HistoryDeps, range?: HistoryRange) {
  const found = await findSessionRaw(sessionId, deps)
  if (!found) return fullHistory([])
  if (!found.raw && deps === defaultDeps) {
    const window = await largeHistory(found.path, sessionId, parseJsonl, range)
    if (window) return window
  }
  return fullHistory(parseSessionRaw(found.path, found.raw, sessionId))
}

async function findSessionRaw(
  sessionId: string,
  deps: HistoryDeps,
): Promise<{ path: string; raw: string } | undefined> {
  const root = deps.projectsDir()
  const projectDirs = await deps.readdir(root)

  for (const dir of projectDirs) {
    const candidate = path.join(root, dir, `${sessionId}.jsonl`)
    let raw: string
    try {
      raw = await deps.readFile(candidate)
    } catch {
      continue
    }
    return { path: candidate, raw }
  }
  return undefined
}

export async function readUsageSnapshot(
  sessionId: string,
  deps: HistoryDeps = defaultDeps,
): Promise<EngineUsageSnapshot | undefined> {
  const found = await findSessionRaw(sessionId, deps)
  if (!found) return undefined
  const large =
    !found.raw && deps === defaultDeps
      ? await foldLargeFile(
          found.path,
          () => foldSessionUsage(""),
          (text, prev) => {
            const next = foldSessionUsage(text)
            for (const [id, usage] of next.byMessage)
              prev.byMessage.set(id.startsWith("#anon-") ? `#anon-${prev.byMessage.size}` : id, usage)
            return { byMessage: prev.byMessage, last: next.last ?? prev.last }
          },
        )
      : undefined
  const { byMessage, last } = large ?? foldSessionUsage(found.raw)
  let input = 0
  let output = 0
  let cacheRead = 0
  let cacheCreate = 0
  for (const usage of byMessage.values()) {
    input += usage.input_tokens
    output += usage.output_tokens
    cacheRead += usage.cache_read_input_tokens ?? 0
    cacheCreate += usage.cache_creation_input_tokens ?? 0
  }
  if (input === 0 && output === 0) return undefined
  const lastContext = last
    ? last.input_tokens + (last.cache_read_input_tokens ?? 0) + (last.cache_creation_input_tokens ?? 0)
    : 0
  return {
    input_tokens: input,
    output_tokens: output,
    ...(cacheRead > 0 ? { cache_read_input_tokens: cacheRead } : {}),
    ...(cacheCreate > 0 ? { cache_creation_input_tokens: cacheCreate } : {}),
    ...(lastContext > 0 ? { context_tokens: lastContext, context_tokens_approximate: true } : {}),
    ...(lastContext > 0 ? probedParts(sessionId, lastContext) : {}),
  }
}

function probedParts(
  sessionId: string,
  context: number,
): Pick<EngineUsageSnapshot, "context_parts" | "context_window_tokens"> {
  const probe = probedContext(sessionId)
  if (!probe) return {}
  const counted = probe.parts.filter((part) => !part.deferred)
  const fixed = counted.reduce((sum, part) => sum + part.tokens, 0)
  if (fixed >= context) return {}
  return {
    context_parts: [
      ...counted,
      { key: "messages", tokens: context - fixed },
      ...probe.parts.filter((part) => part.deferred),
    ],
    ...(probe.windowTokens && probe.windowTokens >= context ? { context_window_tokens: probe.windowTokens } : {}),
  }
}

export async function probeSessionContext(
  sessionId: string,
  deps: HistoryDeps = defaultDeps,
  run?: (sessionId: string, cwd: string, model?: string) => Promise<string>,
): Promise<void> {
  await probeContext(sessionId, async () => (await findSessionRaw(sessionId, deps))?.raw, run)
}

export async function deleteHistory(sessionId: string, deps: HistoryDeps = defaultDeps): Promise<void> {
  const root = deps.projectsDir()
  const projectDirs = await deps.readdir(root)
  for (const dir of projectDirs) {
    const candidate = path.join(root, dir, `${sessionId}.jsonl`)
    try {
      await unlink(candidate)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") continue
      throw err
    }
  }
}

export async function appendInterruptedUserPrompt(
  sessionId: string,
  cwd: string,
  prompt: string,
  deps: HistoryDeps = defaultDeps,
): Promise<void> {
  if (!prompt || prompt.trim().length === 0) return

  const projectDir = path.join(deps.projectsDir(), encodeCwd(cwd))
  const filePath = path.join(projectDir, `${sessionId}.jsonl`)

  let lines: string[] = []
  try {
    const raw = await readTextFileBounded(filePath)
    lines = raw.split("\n").filter((l) => l.length > 0)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
    await mkdir(projectDir, { recursive: true })
  }

  let lastConvRecord: Record<string, unknown> | null = null
  let lastConvRole: "user" | "assistant" | null = null
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i] as string
    if (!isJsonlLineWithinBound(line)) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      continue
    }
    if (!isObject(parsed)) continue
    const inner = isObject(parsed.message) ? (parsed.message as Record<string, unknown>) : parsed
    const role = inner.role
    if (role === "user" || role === "assistant") {
      lastConvRecord = parsed
      lastConvRole = role
      break
    }
  }

  const now = new Date().toISOString()

  let content = prompt
  let parentUuid = lastConvRecord && typeof lastConvRecord.uuid === "string" ? (lastConvRecord.uuid as string) : null

  if (lastConvRole === "user" && lastConvRecord) {
    const inner = isObject(lastConvRecord.message)
      ? (lastConvRecord.message as Record<string, unknown>)
      : lastConvRecord
    const existing = typeof inner.content === "string" ? inner.content : ""
    if (existing === prompt || existing.endsWith(`\n\n${prompt}`)) return
    content = existing.length > 0 ? `${existing}\n\n${prompt}` : prompt
    parentUuid = typeof lastConvRecord.parentUuid === "string" ? (lastConvRecord.parentUuid as string) : null
  }

  const record = {
    type: "user",
    message: { role: "user", content },
    uuid: randomUUID(),
    parentUuid,
    sessionId,
    cwd,
    timestamp: now,
    isSidechain: false,
    userType: "external",
    version: "1.0.0",
  }
  await appendFile(filePath, `${JSON.stringify(record)}\n`)
}

export function parseClaudeSessionModel(raw: string): string | null {
  const lines = raw.split("\n")
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (!line || !line.includes('"model"') || !isJsonlLineWithinBound(line)) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      continue
    }
    if (!isObject(parsed) || parsed.isApiErrorMessage === true) continue
    const candidate = isObject(parsed.message)
      ? parsed.message.model
      : parsed.type === "system" && parsed.subtype === "init"
        ? parsed.model
        : undefined
    if (typeof candidate === "string" && candidate && !candidate.startsWith("<")) return candidate
  }
  return null
}

export async function readSessionModel(
  sessionId: string,
  worktree?: string,
  deps: HistoryDeps = defaultDeps,
): Promise<string | null> {
  if (worktree) {
    const direct = path.join(
      deps.projectsDir(),
      encodeCwd(await realpath(worktree).catch(() => worktree)),
      `${sessionId}.jsonl`,
    )
    const raw = await deps.readFile(direct).catch(() => "")
    if (raw) return parseClaudeSessionModel(raw)
  }
  const found = await findSessionRaw(sessionId, deps)
  return found ? parseClaudeSessionModel(found.raw) : null
}

export const claudeHistoryReader: EngineHistoryReader = {
  async listSessionIdsForWorktree(worktree) {
    const files = await listSessionFilesForWorktree(worktree)
    return [...files].sort((a, b) => a.mtimeMs - b.mtimeMs).map((f) => f.sessionId)
  },
  readHistory: (sessionId) => readHistory(sessionId),
  readHistoryWindow: (id, range) => historyWindow(id, defaultDeps, range),
  readUsageSnapshot: (sessionId) => readUsageSnapshot(sessionId),
  readSessionModel: (sessionId, worktree) => readSessionModel(sessionId, worktree),
  probeContext: (sessionId) => probeSessionContext(sessionId),
  async transcriptPath(sessionId, worktree) {
    const files = await listSessionFilesForWorktree(worktree)
    return files.find((f) => f.sessionId === sessionId)?.path ?? null
  },
  transcriptFile: (sessionId, worktree, home) =>
    path.posix.join(home, ".claude", "projects", encodeCwd(worktree), `${sessionId}.jsonl`),
  latestTranscriptMtimeForWorktree: (worktree) => latestTranscriptMtimeForWorktree(worktree),
}

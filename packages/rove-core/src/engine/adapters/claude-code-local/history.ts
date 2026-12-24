import { randomUUID } from "node:crypto"
import { appendFile, mkdir, readdir, realpath, stat, unlink } from "node:fs/promises"
import path from "node:path"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { EngineContextSnapshot, Message } from "@sma1lboy/rove-core/types/engine.ts"
import type { EngineHistoryReader } from "../../core/registry.ts"
import { vendorConfigHome } from "../../core/vendor-home"
import { isJsonlLineWithinBound, readTextFileBounded } from "../../history/file-bounds"
import { type HistoryRange, fullHistory, readJsonlWindow } from "../../history/history-window.ts"
import { scanJsonlFromEnd } from "../../history/transcript-tail.ts"
import { cwdAndModelCollector, probeContext, probedContext } from "./context-probe"
import type { ProbeAsk, RunProbe } from "./context-probe-run"
import { claudeFold, lastContextTokens, parseSessionRaw } from "./history-parse"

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
  const found = await findSessionRaw(sessionId, deps)
  if (!found) return []
  if (!found.raw && deps === defaultDeps)
    return (await readJsonlWindow(found.path, claudeFold(sessionId), { limit: 50 })).messages
  return parseSessionRaw(found.path, found.raw, sessionId)
}

async function historyWindow(sessionId: string, deps: HistoryDeps, range: HistoryRange) {
  if (deps === defaultDeps) {
    const file = await findSessionPath(sessionId, deps)
    return file ? readJsonlWindow(file, claudeFold(sessionId), range) : fullHistory([], range)
  }
  const found = await findSessionRaw(sessionId, deps)
  return fullHistory(found ? parseSessionRaw(found.path, found.raw, sessionId) : [], range)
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
  deps: Pick<HistoryDeps, "projectsDir" | "readdir"> = defaultDeps,
): Promise<EngineContextSnapshot | undefined> {
  const file = await findSessionPath(sessionId, deps)
  if (!file) return undefined
  const context = (await scanJsonlFromEnd(file, lastContextTokens)).value
  if (!context) return undefined
  return { context_tokens: context, context_tokens_approximate: true, ...(await probedParts(sessionId, context)) }
}

const sessionPaths = new Map<string, string>()

async function findSessionPath(sessionId: string, deps: Pick<HistoryDeps, "projectsDir" | "readdir">) {
  const root = deps.projectsDir()
  const isFile = async (p: string) => (await stat(p).catch(() => null))?.isFile() === true
  const known = sessionPaths.get(sessionId)
  if (known?.startsWith(root) && (await isFile(known))) return known
  for (const dir of await deps.readdir(root)) {
    const candidate = path.join(root, dir, `${sessionId}.jsonl`)
    if (!(await isFile(candidate))) continue
    sessionPaths.set(sessionId, candidate)
    return candidate
  }
  return undefined
}

async function probedParts(
  sessionId: string,
  context: number,
): Promise<Partial<Omit<EngineContextSnapshot, "context_tokens">>> {
  const probe = await probedContext(sessionId)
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
    ...(probe.costs.length ? { context_costs: probe.costs } : {}),
    ...(probe.mcpMissing ? { context_mcp_missing: true } : {}),
    ...(probe.windowTokens && probe.windowTokens >= context ? { context_window_tokens: probe.windowTokens } : {}),
  }
}

export async function probeSessionContext(
  sessionId: string,
  deps: HistoryDeps = defaultDeps,
  run?: RunProbe,
  ask?: ProbeAsk,
): Promise<void> {
  await probeContext(
    sessionId,
    async () => {
      const file = await findSessionPath(sessionId, deps)
      const { found, pick } = cwdAndModelCollector()
      if (file) await scanJsonlFromEnd(file, pick)
      return found
    },
    run,
    async () => {
      const file = await findSessionPath(sessionId, deps)
      const mtime = file ? (await stat(file).catch(() => null))?.mtimeMs : undefined
      return mtime === undefined ? undefined : Math.floor(mtime)
    },
    ask,
  )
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

  const last = await scanJsonlFromEnd(filePath, lastConversationRecord).catch(async (err) => {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
    await mkdir(projectDir, { recursive: true })
    return undefined
  })
  const lastConvRecord = last?.value ?? null
  const inner = lastConvRecord && (isObject(lastConvRecord.message) ? lastConvRecord.message : lastConvRecord)
  const lastConvRole = inner?.role === "user" || inner?.role === "assistant" ? inner.role : null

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

function lastConversationRecord(record: Record<string, unknown>) {
  const inner = isObject(record.message) ? record.message : record
  return inner.role === "user" || inner.role === "assistant" ? record : undefined
}

function claudeModelOf(record: Record<string, unknown>): string | undefined {
  if (record.isApiErrorMessage === true) return undefined
  const candidate = isObject(record.message)
    ? record.message.model
    : record.type === "system" && record.subtype === "init"
      ? record.model
      : undefined
  return typeof candidate === "string" && candidate && !candidate.startsWith("<") ? candidate : undefined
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
    const model = isObject(parsed) ? claudeModelOf(parsed) : undefined
    if (model) return model
  }
  return null
}

export async function readSessionModel(
  sessionId: string,
  worktree?: string,
  deps: Pick<HistoryDeps, "projectsDir" | "readdir"> = defaultDeps,
): Promise<string | null> {
  const direct =
    worktree &&
    path.join(deps.projectsDir(), encodeCwd(await realpath(worktree).catch(() => worktree)), `${sessionId}.jsonl`)
  const file =
    direct && (await stat(direct).catch(() => null))?.isFile() ? direct : await findSessionPath(sessionId, deps)
  return file ? ((await scanJsonlFromEnd(file, claudeModelOf)).value ?? null) : null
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
  probeContext: (sessionId, ask) => probeSessionContext(sessionId, defaultDeps, undefined, ask),
  async transcriptPath(sessionId, worktree) {
    if (!worktree) return null
    const under = async (cwd: string) => {
      const file = path.join(vendorConfigHome("claude"), "projects", encodeCwd(cwd), `${sessionId}.jsonl`)
      return (await stat(file).catch(() => null))?.isFile() ? file : null
    }
    const real = async () => {
      const cwd = await realpath(worktree).catch(() => worktree)
      return cwd === worktree ? null : under(cwd)
    }
    const file = (await under(worktree)) ?? (await real())
    if (file) sessionPaths.set(sessionId, file)
    return file
  },
  transcriptFile: (sessionId, worktree, home) =>
    path.posix.join(home, ".claude", "projects", encodeCwd(worktree), `${sessionId}.jsonl`),
  latestTranscriptMtimeForWorktree: (worktree) => latestTranscriptMtimeForWorktree(worktree),
  cutter: async () => (await import("./cut.ts")).claudeCutter((id) => findSessionPath(id, defaultDeps)),
}

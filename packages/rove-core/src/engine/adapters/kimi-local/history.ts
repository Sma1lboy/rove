import { stat } from "node:fs/promises"
import path from "node:path"
import type { EngineHistoryReader } from "../../core/registry.ts"
import { vendorConfigHome } from "../../core/vendor-home"
import { EMPTY_HISTORY } from "../../history/empty-history.ts"
import { isJsonlLineWithinBound, readTextFileBounded } from "../../history/file-bounds"
import { historyWorktree } from "../../history/history-worktree"

export interface KimiHistoryDeps {
  kimiDir(): string
  readFile(p: string): Promise<string>
  stat(p: string): Promise<{ mtimeMs: number }>
}

const defaultDeps: KimiHistoryDeps = {
  kimiDir() {
    return vendorConfigHome("kimi")
  },
  async readFile(p) {
    return await readTextFileBounded(p)
  },
  stat,
}

export interface KimiSessionEntry {
  readonly sessionId: string
  readonly sessionDir: string
  readonly workDir: string
}

export function parseSessionIndex(raw: string): KimiSessionEntry[] {
  const out: KimiSessionEntry[] = []
  for (const line of raw.split("\n")) {
    if (!isJsonlLineWithinBound(line) || !line.trim()) continue
    try {
      const record: unknown = JSON.parse(line)
      if (typeof record !== "object" || record === null) continue
      if (!("sessionId" in record) || !("sessionDir" in record) || !("workDir" in record)) continue
      const { sessionId, sessionDir, workDir } = record
      if (
        typeof sessionId === "string" &&
        sessionId &&
        typeof sessionDir === "string" &&
        sessionDir &&
        typeof workDir === "string" &&
        workDir
      )
        out.push({ sessionId, sessionDir, workDir })
    } catch {}
  }
  return out
}

async function sessionIndex(deps: KimiHistoryDeps): Promise<KimiSessionEntry[]> {
  const raw = await deps.readFile(path.join(deps.kimiDir(), "session_index.jsonl")).catch(() => "")
  return parseSessionIndex(raw)
}

function wirePath(sessionDir: string): string {
  return path.join(sessionDir, "agents", "main", "wire.jsonl")
}

async function worktreeSessionFiles(
  worktree: string,
  deps: KimiHistoryDeps,
): Promise<{ id: string; mtimeMs: number }[]> {
  if (!worktree) return []
  const here = historyWorktree(worktree)
  const matches: { id: string; mtimeMs: number }[] = []
  for (const entry of await sessionIndex(deps)) {
    if (!here(entry.workDir)) continue
    const file = wirePath(entry.sessionDir)
    const info = await deps.stat(file).catch(() => null)
    if (info) matches.push({ id: entry.sessionId, mtimeMs: info.mtimeMs })
  }
  return matches.sort((a, b) => a.mtimeMs - b.mtimeMs)
}

export async function listSessionIdsForWorktree(
  worktree: string,
  deps: KimiHistoryDeps = defaultDeps,
): Promise<string[]> {
  return (await worktreeSessionFiles(worktree, deps)).map((file) => file.id)
}

export async function latestTranscriptMtimeForWorktree(
  worktree: string,
  deps: KimiHistoryDeps = defaultDeps,
): Promise<number> {
  return (await worktreeSessionFiles(worktree, deps)).at(-1)?.mtimeMs ?? 0
}

export async function transcriptPath(sessionId: string, deps: KimiHistoryDeps = defaultDeps): Promise<string | null> {
  if (!sessionId) return null
  const entry = (await sessionIndex(deps)).find((e) => e.sessionId === sessionId)
  if (!entry) return null
  const file = wirePath(entry.sessionDir)
  return await deps
    .stat(file)
    .then(() => file)
    .catch(() => null)
}

export const kimiHistoryReader: EngineHistoryReader = {
  listSessionIdsForWorktree: (worktree) => listSessionIdsForWorktree(worktree),
  readHistory: EMPTY_HISTORY.readHistory,
  transcriptPath: (sessionId) => transcriptPath(sessionId),
  latestTranscriptMtimeForWorktree: (worktree) => latestTranscriptMtimeForWorktree(worktree),
}

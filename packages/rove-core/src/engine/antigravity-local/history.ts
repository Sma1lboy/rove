import { homedir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { EMPTY_HISTORY } from "../empty-history.ts"
import { readTextFileBounded } from "../file-bounds"
import { sameHistoryWorktree } from "../history-worktree"
import type { EngineHistoryReader } from "../registry.ts"

export interface AntigravityConversation {
  readonly id: string
  readonly updatedMs: number
  readonly dirs: readonly string[]
}

function uriPath(uri: unknown): string | null {
  if (typeof uri !== "string") return null
  try {
    return fileURLToPath(uri)
  } catch {
    return null
  }
}

export function parseConversationMetadata(raw: string): AntigravityConversation[] {
  let doc: { conversations?: Record<string, { summary?: { UpdatedAt?: unknown; WorkspaceURIs?: unknown } } | null> }
  try {
    doc = JSON.parse(raw)
  } catch {
    return []
  }
  const out: AntigravityConversation[] = []
  for (const [id, entry] of Object.entries(doc?.conversations ?? {})) {
    const summary = entry?.summary
    if (!id || !summary || !Array.isArray(summary.WorkspaceURIs)) continue
    const updatedMs = typeof summary.UpdatedAt === "string" ? Date.parse(summary.UpdatedAt) : Number.NaN
    const dirs = summary.WorkspaceURIs.map(uriPath).filter((dir): dir is string => dir !== null)
    if (dirs.length > 0) out.push({ id, updatedMs: Number.isNaN(updatedMs) ? 0 : updatedMs, dirs })
  }
  return out.sort((a, b) => a.updatedMs - b.updatedMs)
}

export function antigravityMetadataPath(home: string = homedir()): string {
  return join(home, ".gemini", "antigravity-cli", "cache", "conversation_metadata.json")
}

async function worktreeConversations(
  worktree: string,
  read: (file: string) => Promise<string>,
): Promise<AntigravityConversation[]> {
  if (!worktree) return []
  const raw = await read(antigravityMetadataPath()).catch(() => "")
  return parseConversationMetadata(raw).filter((c) => c.dirs.some((dir) => sameHistoryWorktree(dir, worktree)))
}

export function antigravityHistoryReader(
  read: (file: string) => Promise<string> = readTextFileBounded,
): EngineHistoryReader {
  return {
    ...EMPTY_HISTORY,
    listSessionIdsForWorktree: async (worktree) => (await worktreeConversations(worktree, read)).map((c) => c.id),
    latestTranscriptMtimeForWorktree: async (worktree) =>
      (await worktreeConversations(worktree, read)).at(-1)?.updatedMs ?? 0,
  }
}

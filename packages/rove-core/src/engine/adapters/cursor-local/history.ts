import { createHash } from "node:crypto"
import { readdir, stat } from "node:fs/promises"
import { join } from "node:path"
import type { EngineHistoryReader } from "../../core/registry.ts"
import { userHome } from "../../core/vendor-home.ts"
import { EMPTY_HISTORY } from "../../history/empty-history.ts"
import { recordedWorktreePaths } from "../../history/history-worktree.ts"

export function cursorChatsDir(worktree: string, home: string = userHome()): string {
  return join(home, ".cursor", "chats", createHash("md5").update(worktree).digest("hex"))
}

async function worktreeChats(worktree: string, home?: string): Promise<{ id: string; mtimeMs: number }[]> {
  if (!worktree) return []
  const chats: { id: string; mtimeMs: number }[] = []
  for (const path of recordedWorktreePaths(worktree)) {
    const dir = cursorChatsDir(path, home)
    for (const id of await readdir(dir).catch(() => [] as string[])) {
      const info = await stat(join(dir, id, "store.db")).catch(() => null)
      if (info) chats.push({ id, mtimeMs: info.mtimeMs })
    }
  }
  return chats.sort((a, b) => a.mtimeMs - b.mtimeMs)
}

export function cursorHistoryReader(home?: string): EngineHistoryReader {
  return {
    ...EMPTY_HISTORY,
    listSessionIdsForWorktree: async (worktree) => (await worktreeChats(worktree, home)).map((c) => c.id),
    latestTranscriptMtimeForWorktree: async (worktree) => (await worktreeChats(worktree, home)).at(-1)?.mtimeMs ?? 0,
  }
}

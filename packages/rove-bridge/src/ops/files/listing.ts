import { isRemoteWorkspace } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { flag, taskWorktree } from "../args.ts"
import { SwrCache } from "../session/swr-cache.ts"
import type { BridgeApi } from "../types.ts"

const FRESH_MS = 10_000
const STALE_MS = 60_000

export interface Listing {
  readonly files: readonly string[]
  readonly root?: string
}

export type ListFiles = (id: string, api: BridgeApi, fresh?: boolean) => Promise<Listing>

export async function localWorktree(id: string, api: BridgeApi): Promise<string | undefined> {
  if (api.machineOf?.(id)) return undefined
  const { worktree } = await taskWorktree<{ readonly worktreePath?: string | null }>(api, id)
  return isRemoteWorkspace(worktree) ? undefined : worktree
}

export function createListing(deps: {
  readonly listFiles: (worktree: string) => Promise<string[]>
  readonly now: () => number
  readonly flags?: readonly string[]
}): ListFiles {
  const cache = new SwrCache<string, readonly string[]>({
    maxEntries: 32,
    freshMs: FRESH_MS,
    staleMs: STALE_MS,
    now: deps.now,
  })
  return async (id, api, fresh) => {
    const root = await localWorktree(id, api)
    const load = root
      ? () => deps.listFiles(root)
      : async () =>
          (await api.verb<{ files: string[] }>("worktree-files", [flag("task-id", id), ...(deps.flags ?? [])])).files
    const files = await cache.get(root ?? `far:${id}`, load, { fresh })
    return { files, ...(root ? { root } : {}) }
  }
}

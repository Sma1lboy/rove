import { readdir, stat } from "node:fs/promises"
import { dirname, join } from "node:path"
import { isRemoteWorkspace } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { folderIsGone } from "@sma1lboy/rove-core/worktree/content.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { flag, taskWorktree } from "../args.ts"
import { SwrCache } from "../session/swr-cache.ts"
import type { BridgeApi } from "../types.ts"

const FAR_FRESH_MS = 2_000
const FAR_STALE_MS = 60_000
const REREAD_MS = 60_000
const SETTLED_MS = 2_000
const MAX_NEW_FOLDERS = 200
const GONE = -1
const UNWATCHED = new Set([".git", "node_modules"])

export interface Listing {
  readonly files: readonly string[]
  readonly key: string
  readonly root?: string
}

export type ListFiles = (id: string, api: BridgeApi, read?: "current" | "fresh") => Promise<Listing>

interface Held {
  readonly files: readonly string[]
  readonly key: string
  readonly folders: ReadonlyMap<string, number>
}

export async function localWorktree(id: string, api: BridgeApi): Promise<string | undefined> {
  if (api.machineOf?.(id)) return undefined
  const { worktree } = await taskWorktree<{ readonly worktreePath?: string | null }>(api, id)
  return isRemoteWorkspace(worktree) ? undefined : worktree
}

const keyed = (files: readonly string[], root = "") => ({
  files,
  key: Bun.hash([root, ...files].join("\0")).toString(36),
})

const touchedAt = (root: string, folder: string): Promise<number> =>
  stat(join(root, folder)).then(
    (found) => found.mtimeMs,
    () => GONE,
  )

function foldersOf(files: readonly string[]): Set<string> {
  const folders = new Set(["."])
  for (const file of files)
    for (let folder = dirname(file); !folders.has(folder); folder = dirname(folder)) folders.add(folder)
  return folders
}

async function newFolders(root: string, touched: readonly string[], known: ReadonlySet<string>): Promise<string[]> {
  const found: string[] = []
  const look = [...touched]
  for (let i = 0; i < look.length && found.length < MAX_NEW_FOLDERS; i++) {
    const folder = look[i] as string
    for (const entry of await readdir(join(root, folder), { withFileTypes: true }).catch(() => [])) {
      const path = join(folder, entry.name)
      if (!entry.isDirectory() || UNWATCHED.has(entry.name) || known.has(path)) continue
      found.push(path)
      look.push(path)
    }
  }
  return found.slice(0, MAX_NEW_FOLDERS)
}

async function isCurrent(root: string, { folders }: Held): Promise<boolean> {
  const same = await Promise.all([...folders].map(async ([folder, at]) => (await touchedAt(root, folder)) === at))
  return same.every(Boolean)
}

type List = (root: string) => Promise<readonly string[]>

async function readHeld(root: string, listFiles: List, listBeside: List, was?: Held): Promise<Held> {
  const settledBefore = Date.now() - SETTLED_MS
  const [files, beside] = await Promise.all([listFiles(root), listBeside(root)])
  const known = foldersOf([...files, ...beside])
  for (const [folder, at] of was?.folders ?? []) if (at !== GONE) known.add(folder)
  const folders = new Map<string, number>()
  const note = (folder: string) =>
    touchedAt(root, folder).then((at) => folders.set(folder, at < settledBefore ? at : Number.NaN))
  await Promise.all([...known].map(note))
  const touched = was ? [...known].filter((folder) => folders.get(folder) !== was.folders.get(folder)) : []
  await Promise.all((await newFolders(root, touched, known)).map(note))
  return { ...keyed(files, root), folders }
}

export function createListing(deps: {
  readonly listFiles: (worktree: string) => Promise<string[]>
  readonly now: () => number
  readonly flags?: readonly string[]
  readonly besideFiles?: (worktree: string) => Promise<string[]>
}): ListFiles {
  const beside = deps.besideFiles ?? (async () => [])
  const near = new SwrCache<string, Held>({ maxEntries: 32, freshMs: REREAD_MS, staleMs: REREAD_MS, now: deps.now })
  const far = new SwrCache<string, Omit<Listing, "root">>({
    maxEntries: 32,
    freshMs: FAR_FRESH_MS,
    staleMs: FAR_STALE_MS,
    now: deps.now,
  })
  return async (id, api, read) => {
    const root = await localWorktree(id, api)
    const fresh = read === "fresh"
    if (!root) {
      const load = async () =>
        keyed(
          (await api.verb<{ files: string[] }>("worktree-files", [flag("task-id", id), ...(deps.flags ?? [])])).files,
        )
      if (read === "current" && !far.getFresh(id)) far.delete(id)
      return far.get(id, load, { fresh })
    }
    const held = near.getFresh(root)
    if (held && !fresh) {
      if (await isCurrent(root, held)) return { files: held.files, key: held.key, root }
      if (near.getFresh(root) === held) near.delete(root)
    }
    const { files, key } = await near
      .get(root, () => readHeld(root, deps.listFiles, beside, held), { fresh })
      .catch(async (err) => {
        if (await folderIsGone(root)) throw new BridgeError("WORKTREE_GONE", `the folder ${root} does not exist`)
        throw err
      })
    return { files, key, root }
  }
}

import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { rankFiles } from "@sma1lboy/rove-core/lib/pure/files/file-find.ts"
import {
  SEARCH_QUERY_MAX,
  type SearchEnd,
  type SearchFile,
  type SearchOptions,
} from "@sma1lboy/rove-core/lib/pure/files/text-search-result.ts"
import { existingFolder, listFolder } from "@sma1lboy/rove-core/worktree/folder.ts"
import { searchText } from "@sma1lboy/rove-core/worktree/text-search.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { flag, optText, taskId, text } from "../args.ts"
import { SwrCache } from "../session/swr-cache.ts"
import type { Args, BridgeApi, OpContext, OpTable } from "../types.ts"
import { type ListFiles, localWorktree } from "./listing.ts"
import { outsideOnOlderRove } from "./older-rove.ts"

const FIND_LIMIT = 50
const FIND_QUERY_MAX = 500
const MAX_RECENT = 20
const PATH_MAX = 4_096
const RECHECK_MS = 2_000
const CHANGED_FRESH_MS = 10_000
const CHANGED_STALE_MS = 5 * 60_000
const CHANGED_WAIT_MS = 250
const AT_ONCE = 2
const STOPPED: SearchReply = { matches: 0, files: 0, stopped: true }

function recentPaths(args: Args): string[] {
  const { recent } = args
  if (recent === undefined) return []
  if (!Array.isArray(recent) || recent.some((path) => typeof path !== "string"))
    throw new BridgeError("BAD_ARGS", "recent must be a list of paths")
  return recent.slice(0, MAX_RECENT) as string[]
}

function searchOptions(args: Args): SearchOptions {
  const on = (name: string): boolean => args[name] === true
  return {
    query: text(args, "query", SEARCH_QUERY_MAX),
    matchCase: on("matchCase"),
    wholeWord: on("wholeWord"),
    regex: on("regex"),
  }
}

function turnstile(places: number) {
  let inside = 0
  const waiting: (() => void)[] = []
  const leave = () => {
    const next = waiting.shift()
    if (next) next()
    else inside--
  }
  const enter = (signal: AbortSignal) =>
    new Promise<boolean>((resolve) => {
      if (inside < places) {
        inside++
        resolve(true)
        return
      }
      const giveUp = () => {
        waiting.splice(waiting.indexOf(admit), 1)
        resolve(false)
      }
      const admit = () => {
        signal.removeEventListener("abort", giveUp)
        resolve(true)
      }
      waiting.push(admit)
      signal.addEventListener("abort", giveUp, { once: true })
    })
  return async <T>(signal: AbortSignal, work: () => Promise<T>, stopped: T): Promise<T> => {
    if (signal.aborted || !(await enter(signal))) return stopped
    try {
      return signal.aborted ? stopped : await work()
    } finally {
      leave()
    }
  }
}

async function withCode<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (err) {
    if (err instanceof ApiError) throw new BridgeError(err.code, err.message)
    throw err
  }
}

export type SearchLocal = typeof searchText

export function createSearchOps(
  list: ListFiles,
  listIgnored: ListFiles,
  now: () => number,
  search: SearchLocal = searchText,
): OpTable {
  const changedCache = new SwrCache<string, readonly string[]>({
    maxEntries: 32,
    freshMs: CHANGED_FRESH_MS,
    staleMs: CHANGED_STALE_MS,
    now,
  })
  const checks = new Map<string, { readonly at: number; readonly list: ReturnType<ListFiles> }>()
  const running = new Map<string, AbortController>()
  const inTurn = turnstile(AT_ONCE)

  const changedFiles = (id: string, api: BridgeApi): Promise<readonly string[]> =>
    changedCache.get(id, async () => {
      const { files } = await api.verb<{ files: readonly { readonly path: string }[] }>("worktree-diff", [
        flag("task-id", id),
      ])
      return files.map((row) => row.path)
    })

  async function find(args: Args, api: BridgeApi) {
    const listed = findListed(args, api)
    const opening = args.refresh === true
    if (opening) await listed
    const load = listIgnored(taskId(args), api, opening ? "fresh" : "current").then(
      ({ files }) => files,
      (): readonly string[] => [],
    )
    const { hits, total, files } = await listed
    const room = FIND_LIMIT - hits.length
    if (room <= 0) return { hits, total }
    const query = optText(args, "query", FIND_QUERY_MAX) ?? ""
    const wait = args.ignored === true || (hits.length === 0 && query !== "")
    const ignored = await (wait ? load : Promise.race([load, Bun.sleep(0).then(() => null)]))
    if (!ignored) return { hits, total, more: true }
    const shown = new Set(hits.map((hit) => hit.path))
    const extra = rankFiles(ignored, query, { recent: recentPaths(args), limit: FIND_LIMIT })
    if (hits.length === 0 && extra.length === 0 && query)
      return {
        hits: rankFiles([...files, ...ignored], query, { recent: recentPaths(args), limit: FIND_LIMIT, loose: true }),
        total: total + ignored.length,
      }
    return {
      hits: [...hits, ...extra.filter((hit) => !shown.has(hit.path)).slice(0, room)],
      total: total + ignored.length,
    }
  }

  async function findListed(args: Args, api: BridgeApi) {
    const id = taskId(args)
    const query = optText(args, "query", FIND_QUERY_MAX) ?? ""
    const recent = recentPaths(args)
    const load = changedFiles(id, api).catch((): readonly string[] => [])
    const changed = await (query === ""
      ? load
      : Promise.race([load, Bun.sleep(CHANGED_WAIT_MS).then((): readonly string[] => [])]))
    const { files } = await list(id, api)
    const rank = (from: readonly string[]) => rankFiles(from, query, { recent, changed, limit: FIND_LIMIT })
    const hits = rank(files)
    let check = checks.get(id)
    if (args.refresh === true || (hits.length === 0 && (!check || now() - check.at >= RECHECK_MS))) {
      check = { at: now(), list: list(id, api, "fresh") }
      check.list.catch(() => {})
      checks.set(id, check)
    }
    if (hits.length > 0 || !check) return { hits, total: files.length, files }
    const fresh = (await check.list).files
    return { hits: rank(fresh), total: fresh.length, files: fresh }
  }

  async function browse(args: Args, api: BridgeApi) {
    const id = taskId(args)
    const dir = text(args, "dir", PATH_MAX)
    const root = await localWorktree(id, api)
    if (root) return { ...(await listFolder(root, dir)), root }
    return api.verb("worktree-files", [flag("task-id", id), flag("dir", dir)]).catch(outsideOnOlderRove)
  }

  async function searchHere(args: Args, ctx: OpContext) {
    const id = taskId(args)
    const token = text(args, "search", 64)
    const opts = searchOptions(args)
    const elsewhere = optText(args, "dir", PATH_MAX)
    const stop = new AbortController()
    running.get(token)?.abort()
    running.set(token, stop)
    const signal = ctx.signal ? AbortSignal.any([stop.signal, ctx.signal]) : stop.signal
    const send = (files: readonly SearchFile[]) => {
      if (!signal.aborted && files.length > 0) ctx.progress?.(JSON.stringify(files))
    }
    const work = async (): Promise<SearchReply> => {
      const root = await localWorktree(id, ctx.api)
      if (root) {
        const dir = elsewhere ? await existingFolder(root, elsewhere) : undefined
        return { ...(await search(root, dir ? { ...opts, dir } : opts, send, signal)), ...(dir ? { dir } : {}) }
      }
      const flags = [
        flag("task-id", id),
        flag("query", opts.query),
        ...(opts.matchCase ? ["--match-case"] : []),
        ...(opts.wholeWord ? ["--whole-word"] : []),
        ...(opts.regex ? ["--regex"] : []),
        ...(elsewhere ? [flag("dir", elsewhere)] : []),
      ]
      const { files, ...end } = await ctx.api.verb<{ files: readonly SearchFile[] } & SearchTotals>(
        "worktree-search",
        flags,
        undefined,
        undefined,
        signal,
        (batch) => send(batch as readonly SearchFile[]),
      )
      send(files)
      const { matches, fileCount, ...cut } = end
      return { matches, files: fileCount, ...cut }
    }
    try {
      return await inTurn(signal, work, STOPPED)
    } catch (err) {
      if (signal.aborted) return STOPPED
      throw err
    } finally {
      if (running.get(token) === stop) running.delete(token)
    }
  }

  return {
    "files.find": {
      kind: "read",
      destructive: false,
      wraps:
        "listFiles(worktree) ranked by name match, recently opened and changed files first, then Git-ignored files; `more` says the ignored ones are still being listed, and `ignored` waits for them",
      run: (args, { api }) => find(args, api),
    },
    "files.browse": {
      kind: "read",
      destructive: false,
      wraps:
        "one folder's entries anywhere on the session's computer; rove api worktree-files --dir on another machine",
      run: (args, { api }) => withCode(() => browse(args, api)),
    },
    "files.search": {
      kind: "read",
      destructive: false,
      wraps: "git grep in the worktree, streamed as op.progress batches; rove api worktree-search on another machine",
      run: (args, ctx) => withCode(() => searchHere(args, ctx)),
    },
    "files.searchStop": {
      kind: "read",
      destructive: false,
      wraps: "ends one files.search and its git process",
      async run(args) {
        const hit = running.get(text(args, "search", 64))
        hit?.abort()
        return { stopped: hit !== undefined }
      },
    },
  }
}

type SearchReply = SearchEnd & { readonly dir?: string }
type SearchTotals = Omit<SearchReply, "files" | "stopped"> & { readonly fileCount: number }

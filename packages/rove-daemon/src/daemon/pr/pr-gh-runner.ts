import { execFile, spawn } from "node:child_process"
import { existsSync } from "node:fs"
import os from "node:os"
import { decodeCapturedChunks } from "../runtime/poll-scheduling.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import { gitBinary } from "../worktree/git-binary.ts"
import { readHeadSha, resolveGitDirs } from "../worktree/worktree-probe.ts"
import {
  Lru,
  OPEN_LIST_FRESH_MS,
  type OpenListEntry,
  type OpenPr,
  PR_CACHE_MAX,
  type PrDetailEntry,
  detailReusable,
  githubRepoFromRemotes,
  githubSlugOfPr,
  listCoversAllOpen,
  openPrsFromRest,
  parseGhApiInclude,
} from "./pr-repo-cache.ts"
import type { GhPrView, PrUrlRunner, PrViewResult, PrViewRunner } from "./pr-status-collector.ts"

export const PR_VIEW_TIMEOUT_MS = 10_000
export const SLUG_TTL_MS = 10 * 60_000
export const LEGACY_RECHECK_MS = 30 * 60_000
export const LEGACY_RECHECK_MAX_MS = 4 * 60 * 60_000
export const RESTING_LIST_FRESH_MS = 5 * 60_000

const PR_STATE_RANK: Record<string, number> = { OPEN: 2, MERGED: 1, CLOSED: 1 }

export function pickPr(views: readonly GhPrView[]): GhPrView | undefined {
  let best: GhPrView | undefined
  let bestRank = -1
  for (const view of views) {
    const rank = PR_STATE_RANK[(view.state ?? "").toUpperCase()] ?? 0
    if (rank > bestRank) {
      best = view
      bestRank = rank
    }
  }
  return best
}

export interface GhSpawnResult {
  readonly status: number | null
  readonly stdout: string
  readonly stderr: string
  readonly spawnError: boolean
  readonly cwdMissing: boolean
}

export function spawnGh(args: readonly string[], cwd: string, signal: AbortSignal): Promise<GhSpawnResult> {
  return new Promise((resolve) => {
    const outChunks: (Buffer | string)[] = []
    const errChunks: (Buffer | string)[] = []
    let settled = false
    const finish = (status: number | null, spawnError: boolean): void => {
      if (settled) return
      settled = true
      const cwdMissing = spawnError && !existsSync(cwd)
      resolve({
        status,
        stdout: decodeCapturedChunks(outChunks),
        stderr: decodeCapturedChunks(errChunks),
        spawnError,
        cwdMissing,
      })
    }
    const child = spawn("gh", args.slice(), {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      signal,
      killSignal: "SIGKILL",
    })
    child.stdout?.on("data", (chunk: Buffer | string) => {
      outChunks.push(chunk)
    })
    child.stderr?.on("data", (chunk: Buffer | string) => {
      errChunks.push(chunk)
    })
    child.on("error", () => finish(null, !signal.aborted))
    child.on("close", (code) => finish(code, false))
  })
}

type GhFailureClassifier = DaemonRuntimeAdapter["prStatus"]["classify"]

async function ghJson(
  classify: GhFailureClassifier,
  args: readonly string[],
  cwd: string,
): Promise<{ json: unknown } | PrViewResult> {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, PR_VIEW_TIMEOUT_MS)
  try {
    const res = await spawnGh(args, cwd, controller.signal)
    if (res.status === 0 && !timedOut) {
      try {
        return { json: JSON.parse(res.stdout) }
      } catch {
        return classify({ parseError: true }) as PrViewResult
      }
    }
    return classify({
      spawnError: res.spawnError,
      cwdMissing: res.cwdMissing,
      timedOut,
      exitCode: res.status,
      stderr: res.stderr,
    }) as PrViewResult
  } finally {
    clearTimeout(timer)
  }
}

async function ghRaw(args: readonly string[], cwd: string): Promise<string | undefined> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PR_VIEW_TIMEOUT_MS)
  try {
    const res = await spawnGh(args, cwd, controller.signal)
    return controller.signal.aborted || res.spawnError ? undefined : res.stdout
  } finally {
    clearTimeout(timer)
  }
}

export interface PrViewRunnerOptions {
  readonly now?: () => number
  readonly cacheMax?: number
}

type RepoRemote = { readonly slug?: string; readonly none?: boolean }

interface OpenPrLookup {
  readonly remoteOf: (worktreePath: string) => Promise<RepoRemote>
  /** `null`: the repo's open list is complete and has no match. `undefined`: the list could not say. */
  readonly find: (
    slug: string,
    cwd: string,
    match: (pr: OpenPr) => boolean,
    maxAgeMs?: number,
  ) => Promise<PrViewResult | null | undefined>
}

function makeOpenPrLookup(
  classify: GhFailureClassifier,
  viewFields: string,
  opts: PrViewRunnerOptions = {},
): OpenPrLookup {
  const now = opts.now ?? Date.now
  const max = opts.cacheMax ?? PR_CACHE_MAX
  const lists = new Lru<string, OpenListEntry>(max)
  const remotes = new Lru<string, { remote: Promise<RepoRemote>; at: number }>(max)
  const details = new Lru<string, PrDetailEntry>(max)
  const inflightLists = new Map<string, Promise<OpenListEntry | undefined>>()
  const inflightDetails = new Map<string, Promise<PrViewResult>>()

  const fetchList = async (slug: string, cwd: string): Promise<OpenListEntry | undefined> => {
    const prev = lists.get(slug)
    const args = ["api", "-i", `repos/${slug}/pulls?state=open&per_page=100`]
    if (prev?.etag) args.push("-H", `If-None-Match: ${prev.etag}`)
    const res = parseGhApiInclude((await ghRaw(args, cwd)) ?? "")
    if (res?.status === 304 && prev) {
      const entry = { ...prev, fetchedAt: now() }
      lists.set(slug, entry)
      return entry
    }
    const prs = res?.status === 200 ? openPrsFromRest(res.body) : undefined
    if (!prs || res?.status !== 200) {
      lists.delete(slug)
      return undefined
    }
    const entry = { etag: res.etag, prs, fetchedAt: now() }
    lists.set(slug, entry)
    return entry
  }

  const openList = (slug: string, cwd: string, maxAgeMs: number): Promise<OpenListEntry | undefined> => {
    const cached = lists.get(slug)
    if (cached && now() - cached.fetchedAt < maxAgeMs) return Promise.resolve(cached)
    return shared(inflightLists, slug, () => fetchList(slug, cwd))
  }

  const fetchDetail = async (pr: OpenPr): Promise<PrViewResult> => {
    const res = await ghJson(classify, ["pr", "view", pr.url, "--json", viewFields], os.homedir())
    if (!("json" in res)) return res
    if (!res.json || typeof res.json !== "object" || Array.isArray(res.json)) {
      return classify({ parseError: true }) as PrViewResult
    }
    const view = res.json as GhPrView
    details.set(pr.url, { headSha: pr.headSha, updatedAt: pr.updatedAt, view, fetchedAt: now() })
    return { kind: "pr", view }
  }

  const readRemote = async (worktreePath: string): Promise<RepoRemote> => {
    const config = await remoteConfig(worktreePath)
    if (config === undefined) return {}
    if (!/^remote\..+\.url /m.test(config)) return { none: true }
    const slug = githubRepoFromRemotes(config)
    return slug ? { slug } : {}
  }

  return {
    remoteOf(worktreePath) {
      const key = resolveGitDirs(worktreePath)?.commonDir ?? worktreePath
      const hit = remotes.get(key)
      if (hit && now() - hit.at < SLUG_TTL_MS) return hit.remote
      const remote = readRemote(worktreePath)
      remotes.set(key, { remote, at: now() })
      return remote
    },
    async find(slug, cwd, match, maxAgeMs = OPEN_LIST_FRESH_MS) {
      const list = await openList(slug, cwd, maxAgeMs)
      if (!list) return undefined
      const pr = list.prs.find(match)
      if (!pr) return listCoversAllOpen(list) ? null : undefined
      const cached = details.get(pr.url)
      if (cached && detailReusable(cached, pr, now())) return { kind: "pr", view: cached.view }
      return shared(inflightDetails, pr.url, () => fetchDetail(pr))
    },
  }
}

function shared<T>(inflight: Map<string, Promise<T>>, key: string, start: () => Promise<T>): Promise<T> {
  const running = inflight.get(key)
  if (running) return running
  const p = start().finally(() => inflight.delete(key))
  inflight.set(key, p)
  return p
}

export function makeGhPrRunners(
  classify: GhFailureClassifier,
  viewFields: string,
  opts: PrViewRunnerOptions = {},
): { readonly run: PrViewRunner; readonly runUrl: PrUrlRunner } {
  const lookup = makeOpenPrLookup(classify, viewFields, opts)
  return {
    run: viewRunner(lookup, classify, viewFields, opts),
    runUrl: urlRunner(lookup, classify, viewFields),
  }
}

export function makeGhPrViewRunner(
  classify: GhFailureClassifier,
  viewFields: string,
  opts: PrViewRunnerOptions = {},
): PrViewRunner {
  return makeGhPrRunners(classify, viewFields, opts).run
}

function viewRunner(
  lookup: OpenPrLookup,
  classify: GhFailureClassifier,
  viewFields: string,
  opts: PrViewRunnerOptions,
): PrViewRunner {
  const now = opts.now ?? Date.now
  const legacy = makeLegacyGhPrViewRunner(classify, viewFields)
  const lastLegacy = new Lru<string, { head: string | null; at: number; waitMs: number }>(opts.cacheMax ?? PR_CACHE_MAX)
  return async (worktreePath, branch, pinned, pinnedOpen, resting) => {
    if (!existsSync(worktreePath)) return { kind: "error", error: "worktree-missing" }
    const remote: RepoRemote = await lookup.remoteOf(worktreePath).catch(() => ({}))
    if (remote.none) return { kind: "error", error: "no-remote" }
    const open = remote.slug
      ? await lookup
          .find(remote.slug, worktreePath, (pr) => pr.headRef === branch, resting ? RESTING_LIST_FRESH_MS : undefined)
          .catch(() => undefined)
      : undefined
    if (open) return open
    if (resting) return { kind: "empty" }
    const key = `${worktreePath}\0${branch}`
    const dirs = resolveGitDirs(worktreePath)
    const head = dirs ? readHeadSha(dirs) : null
    const last = lastLegacy.get(key)
    const unmoved = last !== undefined && last.head === head
    if (open === null && !pinnedOpen && unmoved && now() - last.at < last.waitMs) return { kind: "empty" }
    const result = await legacy(worktreePath, branch, pinned, head)
    if (result.kind !== "error") {
      const waitMs = unmoved ? Math.min(last.waitMs * 2, LEGACY_RECHECK_MAX_MS) : LEGACY_RECHECK_MS
      lastLegacy.set(key, { head, at: now(), waitMs })
    }
    return result
  }
}

function makeLegacyGhPrViewRunner(
  classify: GhFailureClassifier,
  viewFields: string,
): (
  worktreePath: string,
  branch: string,
  pinned: number | undefined,
  knownHead: string | null,
) => Promise<PrViewResult> {
  const gh = (args: readonly string[], cwd: string) => ghJson(classify, args, cwd)
  const pick = (json: unknown): PrViewResult => {
    const picked = Array.isArray(json) ? pickPr(json as GhPrView[]) : undefined
    return picked ? { kind: "pr", view: picked } : { kind: "empty" }
  }
  return async (worktreePath, branch, pinned, knownHead) => {
    const byBranch = await gh(["pr", "list", "--head", branch, "--state", "all", "--json", viewFields], worktreePath)
    if (!("json" in byBranch)) return byBranch
    const listed = pick(byBranch.json)
    if (listed.kind === "pr") return listed
    const held: GhPrView[] = []
    if (pinned !== undefined) {
      const byNumber = await gh(["pr", "view", String(pinned), "--json", viewFields], worktreePath)
      if (!("json" in byNumber)) return byNumber
      const view = byNumber.json as GhPrView
      if ((view.state ?? "").toUpperCase() === "OPEN") return pick([view])
      held.push(view)
    }
    const head = knownHead ?? (await gitHead(worktreePath))
    if (!head) return pick(held)
    const bySha = await gh(
      [
        "pr",
        "list",
        "--search",
        head,
        "--state",
        "all",
        "--json",
        viewFields.includes("headRefOid") ? viewFields : `${viewFields},headRefOid`,
      ],
      worktreePath,
    )
    if (!("json" in bySha)) return held.length > 0 ? pick(held) : bySha
    const hits = Array.isArray(bySha.json) ? bySha.json.filter((v: GhPrView) => v.headRefOid === head) : []
    return pick([...hits, ...held])
  }
}

export function makeGhPrUrlRunner(classify: GhFailureClassifier, viewFields: string): PrUrlRunner {
  return async (ref, cwd = os.homedir()) => {
    const res = await ghJson(classify, ["pr", "view", ref, "--json", viewFields], cwd)
    if (!("json" in res)) return res
    if (!res.json || typeof res.json !== "object" || Array.isArray(res.json)) {
      return classify({ parseError: true }) as PrViewResult
    }
    return { kind: "pr", view: res.json as GhPrView }
  }
}

function urlRunner(lookup: OpenPrLookup, classify: GhFailureClassifier, viewFields: string): PrUrlRunner {
  const view = makeGhPrUrlRunner(classify, viewFields)
  return async (url, cwd = os.homedir(), closed = false) => {
    const slug = githubSlugOfPr(url)
    const open = slug
      ? await lookup
          .find(
            slug,
            cwd,
            (pr) => pr.url.toLowerCase() === url.toLowerCase(),
            closed ? RESTING_LIST_FRESH_MS : undefined,
          )
          .catch(() => undefined)
      : undefined
    if (open) return open
    if (open === null && closed) return { kind: "empty" }
    return view(url, cwd)
  }
}

function remoteConfig(cwd: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      gitBinary(),
      ["config", "--get-regexp", "^remote\\..*\\.(url|gh-resolved)$"],
      { cwd, timeout: PR_VIEW_TIMEOUT_MS },
      // git exits 1 when no key matches: the repo has no remote.
      (err, stdout) => resolve(err ? (err.code === 1 ? "" : undefined) : String(stdout)),
    )
  })
}

function gitOut(cwd: string, args: readonly string[]): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(gitBinary(), args.slice(), { cwd, timeout: PR_VIEW_TIMEOUT_MS }, (err, stdout) => {
      resolve(err ? undefined : String(stdout))
    })
  })
}

async function gitHead(cwd: string): Promise<string | undefined> {
  const sha = (await gitOut(cwd, ["rev-parse", "HEAD"]))?.trim()
  return sha && /^[0-9a-f]{40,64}$/.test(sha) ? sha : undefined
}

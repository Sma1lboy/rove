import { readdir } from "node:fs/promises"
import { join } from "node:path"
import { execHostForWorktreePath } from "../exec/resolve.ts"
import { parseNumstatRows, parsePorcelainRows, unquoteGitPath } from "../lib/pure/git-parsers"
import { readLocalWorktreeHead, readWorktreeFile, runWorktreeGit, worktreeFileSizes } from "./content.ts"

export type GitScope = "working" | "branch"

export type FileStatus = "M" | "A" | "D" | "?" | "R" | "C" | "U" | "T"

export type StatusEntry = {
  path: string
  status: FileStatus
  added?: number | null
  deleted?: number | null
  children?: StatusEntry[]
}

export type NumstatEntry = {
  path: string
  added: number | null
  deleted: number | null
}

async function runGit(args: readonly string[], cwd: string, signal?: AbortSignal): Promise<string> {
  if (!cwd) throw new Error("git(): cwd is required")
  const result = await runWorktreeGit(cwd, args, { signal })
  const exitCode = result.status ?? -1
  if (exitCode !== 0) {
    const stderr = (result.stderr ?? "").trim()
    const stdout = (result.stdout ?? "").trim()
    throw new Error(
      `git ${args.join(" ")} (cwd=${cwd}) exited with code ${exitCode}: ${stderr || stdout || "(no output)"}`,
    )
  }
  return result.stdout ?? ""
}

export async function listFiles(worktreePath: string, signal?: AbortSignal): Promise<string[]> {
  let out: string
  try {
    out = await runGit(["ls-files", "--cached", "--others", "--exclude-standard"], worktreePath, signal)
  } catch (err) {
    const notRepo = err instanceof Error && err.message.includes("not a git repository")
    if (!notRepo || execHostForWorktreePath(worktreePath).isRemote) throw err
    return listFolderFiles(worktreePath, signal)
  }
  const lines = out.split("\n").map((l) => unquoteGitPath(l.replace(/\r$/, "")))
  const set = new Set<string>()
  for (const line of lines) {
    if (line.length > 0) set.add(line)
  }
  return Array.from(set).sort()
}

const FOLDER_WALK_CAP = 50_000
const FOLDER_WALK_SKIP = new Set([".git", "node_modules"])
const IGNORED_SKIP = new Set([
  ...FOLDER_WALK_SKIP,
  ...[".jj", ".next", ".nuxt", ".cache", ".vscode", ".idea", ".yarn", ".pnpm-store", ".terraform", ".docker"],
  ...[".husky", ".npm", ".npm-global", ".gvfs"],
])

export async function listIgnoredFiles(worktreePath: string, signal?: AbortSignal): Promise<string[]> {
  if (execHostForWorktreePath(worktreePath).isRemote) return []
  const args = ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"]
  const out = await runGit(args, worktreePath, signal).catch((err) => {
    if (err instanceof Error && err.message.includes("not a git repository")) return ""
    throw err
  })
  const kept = out.split("\0").filter((path) => path && !path.split("/").some((name) => IGNORED_SKIP.has(name)))
  const dirs = kept.filter((path) => path.endsWith("/")).map((path) => path.slice(0, -1))
  const files = kept.filter((path) => !path.endsWith("/"))
  const inside = await listFolderFiles(worktreePath, signal, dirs, IGNORED_SKIP)
  return [...new Set([...files, ...inside])].slice(0, FOLDER_WALK_CAP)
}

async function listFolderFiles(
  root: string,
  signal?: AbortSignal,
  dirs: string[] = [""],
  skip: ReadonlySet<string> = FOLDER_WALK_SKIP,
): Promise<string[]> {
  const files: string[] = []
  let seen = 0
  for (let i = 0; i < dirs.length && seen < FOLDER_WALK_CAP && !signal?.aborted; i++) {
    const rel = dirs[i] as string
    const entries = await readdir(rel ? join(root, rel) : root, { withFileTypes: true }).catch(() => [])
    if (skip === IGNORED_SKIP && entries.some((entry) => entry.name === ".git" && entry.isFile())) continue
    for (const entry of entries) {
      seen++
      const path = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (!skip.has(entry.name)) dirs.push(path)
      } else files.push(path)
    }
  }
  return files.sort()
}

export async function statusFiles(worktreePath: string, signal?: AbortSignal): Promise<StatusEntry[]> {
  const out = await runGit(["status", "--porcelain"], worktreePath, signal)
  const entries = parseStatusEntries(out)
  let stats: Map<string, { added: number | null; deleted: number | null }> = new Map()
  try {
    const diffOut = await runGit(["diff", "--no-color", "--numstat", "-z", "HEAD"], worktreePath, signal)
    stats = new Map(parseNumstat(diffOut).map((n) => [n.path, { added: n.added, deleted: n.deleted }]))
  } catch {
    try {
      const cachedOut = await runGit(["diff", "--no-color", "--numstat", "-z", "--cached"], worktreePath, signal)
      stats = new Map(parseNumstat(cachedOut).map((n) => [n.path, { added: n.added, deleted: n.deleted }]))
    } catch {
      stats = new Map()
    }
  }
  const merged = entries.map((e) => {
    const s = stats.get(e.path)
    if (s) return { ...e, added: s.added, deleted: s.deleted }
    return e
  })
  if (merged.some(isUntrackedDir)) {
    try {
      const others = (await runGit(["ls-files", "--others", "--exclude-standard", "--full-name"], worktreePath, signal))
        .split("\n")
        .map((l) => unquoteGitPath(l.replace(/\r$/, "")))
        .filter((l) => l.length > 0)
      attachUntrackedChildren(merged, others)
    } catch {}
  }
  const untracked: StatusEntry[] = []
  for (const e of merged) {
    if (e.status !== "?") continue
    if (e.children) untracked.push(...e.children)
    else if (e.added == null && !e.path.endsWith("/")) untracked.push(e)
  }
  await countUntracked(worktreePath, untracked, signal)
  for (const e of merged) {
    if (!e.children) continue
    let sum = 0
    let counted = false
    for (const c of e.children) {
      if (c.added != null) {
        sum += c.added
        counted = true
      }
    }
    if (counted) {
      e.added = sum
      e.deleted = 0
    }
  }
  return merged
}

function isUntrackedDir(e: StatusEntry): boolean {
  return e.status === "?" && e.path.endsWith("/")
}

export function attachUntrackedChildren(entries: StatusEntry[], others: readonly string[]): void {
  for (const e of entries) {
    if (!isUntrackedDir(e)) continue
    e.children = others.filter((p) => p.startsWith(e.path)).map((p) => ({ path: p, status: "?" as const }))
  }
}

const BASE_TTL_MS = 5 * 60_000

type ResolvedBase = {
  base: string | null
  head?: string | null
}

const baseCache = new Map<string, ResolvedBase & { at: number }>()

export function resetBaseCache(): void {
  baseCache.clear()
}

export async function resolveBase(
  worktreePath: string,
  prBaseRef?: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const named = prBaseRef?.trim()
  if (named && !named.startsWith("-")) return named
  const hit = baseCache.get(worktreePath)
  if (hit && Date.now() - hit.at < BASE_TTL_MS) {
    if (hit.head === undefined) return hit.base
    const head = readLocalWorktreeHead(worktreePath) ?? (await revParse("HEAD", worktreePath, signal))
    if (head === hit.head) return hit.base
  }
  const resolved = await resolveBaseUncached(worktreePath, signal)
  if (!signal?.aborted) baseCache.set(worktreePath, { ...resolved, at: Date.now() })
  return resolved.base
}

async function resolveBaseUncached(worktreePath: string, signal?: AbortSignal): Promise<ResolvedBase> {
  try {
    const head = (await runGit(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], worktreePath, signal)).trim()
    if (head.length > 0) return { base: head }
  } catch {}
  for (const guess of ["origin/main", "origin/master"]) {
    try {
      await runGit(["rev-parse", "--verify", "--quiet", guess], worktreePath, signal)
      return { base: guess }
    } catch {}
  }
  const head = await revParse("HEAD", worktreePath, signal)
  for (const guess of ["main", "master"]) {
    const sha = await revParse(guess, worktreePath, signal)
    if (sha != null && sha !== head) return { base: guess, head }
  }
  return { base: null, head }
}

async function revParse(ref: string, worktreePath: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const out = (await runGit(["rev-parse", "--verify", "--quiet", ref], worktreePath, signal)).trim()
    return out.length > 0 ? out : null
  } catch {
    return null
  }
}

export async function statusFilesBranch(
  worktreePath: string,
  base: string,
  signal?: AbortSignal,
): Promise<StatusEntry[]> {
  const range = `${base}...HEAD`
  const [nameStatusOut, numstatOut] = await Promise.all([
    runGit(["diff", "--no-color", "--name-status", range], worktreePath, signal),
    runGit(["diff", "--no-color", "--numstat", "-z", range], worktreePath, signal),
  ])
  const counts = new Map(parseNumstat(numstatOut).map((n) => [n.path, { added: n.added, deleted: n.deleted }]))
  const entries: StatusEntry[] = []
  for (const { status, path } of parseNameStatus(nameStatusOut)) {
    const c = counts.get(path)
    entries.push({ path, status, added: c?.added, deleted: c?.deleted })
  }
  return entries
}

export function parseNameStatus(raw: string): { status: FileStatus; path: string }[] {
  const out: { status: FileStatus; path: string }[] = []
  for (const rawLine of raw.split("\n")) {
    const line = rawLine.replace(/\r$/, "")
    if (line.length === 0) continue
    const tab1 = line.indexOf("\t")
    if (tab1 < 0) continue
    const code = line[0]
    let path: string
    if (code === "R" || code === "C") {
      const tab2 = line.indexOf("\t", tab1 + 1)
      path = unquoteGitPath(tab2 < 0 ? line.slice(tab1 + 1) : line.slice(tab2 + 1))
    } else {
      path = unquoteGitPath(line.slice(tab1 + 1))
    }
    if (path.length === 0 || path.endsWith("/")) continue
    const status: FileStatus | null =
      code === "M" || code === "A" || code === "D" || code === "T"
        ? code
        : code === "R"
          ? "R"
          : code === "C"
            ? "C"
            : null
    if (status) out.push({ status, path })
  }
  return out
}

export const COUNTED_FILE_MAX = 8 * 1024 * 1024
const COUNTED_AT_ONCE_MAX = 32 * 1024 * 1024
const COUNTED_FILES_AT_ONCE = 32

async function countUntracked(
  worktreePath: string,
  entries: readonly StatusEntry[],
  signal?: AbortSignal,
): Promise<void> {
  if (entries.length === 0) return
  const sizes = await worktreeFileSizes(
    worktreePath,
    entries.map((e) => e.path),
  )
  let batch: StatusEntry[] = []
  let bytes = 0
  const flush = async () => {
    await Promise.all(
      batch.map(async (e) => {
        const added = await countAddedLines(worktreePath, e.path, signal)
        if (added == null) return
        e.added = added
        e.deleted = 0
      }),
    )
    batch = []
    bytes = 0
  }
  for (const [i, entry] of entries.entries()) {
    const size = sizes[i]
    if (size == null || size > COUNTED_FILE_MAX) continue
    if (batch.length === COUNTED_FILES_AT_ONCE || bytes + size > COUNTED_AT_ONCE_MAX) await flush()
    batch.push(entry)
    bytes += size
  }
  await flush()
}

async function countAddedLines(worktreePath: string, relPath: string, signal?: AbortSignal): Promise<number | null> {
  if (signal?.aborted) return null
  const text = await readWorktreeFile(worktreePath, relPath, COUNTED_FILE_MAX)
  if (text == null) return null
  if (text.includes("\u0000")) return null
  if (text.length === 0) return 0
  let count = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") count++
  }
  if (!text.endsWith("\n")) count++
  return count
}

export function parseNumstat(raw: string): NumstatEntry[] {
  return parseNumstatRows(raw).map((r) => ({ path: r.path, added: r.added, deleted: r.deleted }))
}

export function parseStatusEntries(raw: string): StatusEntry[] {
  const out: StatusEntry[] = []
  for (const row of parsePorcelainRows(raw)) {
    let status: FileStatus
    if (row.x === "?" && row.y === "?") {
      status = "?"
    } else if (row.x === "U" || (row.x === row.y && (row.x === "A" || row.x === "D"))) {
      status = "U"
    } else {
      const candidate = row.y !== " " ? row.y : row.x
      if (
        candidate === "M" ||
        candidate === "A" ||
        candidate === "D" ||
        candidate === "R" ||
        candidate === "C" ||
        candidate === "U" ||
        candidate === "T"
      ) {
        status = candidate
      } else {
        continue
      }
    }
    const path = row.path
    if (path.length === 0) continue
    if (path.endsWith("/") && status !== "?") continue
    out.push({ path, status })
  }
  return out
}

import { execFile, spawnSync } from "node:child_process"
import { existsSync, readFileSync, statSync } from "node:fs"
import { stat } from "node:fs/promises"
import { join, resolve } from "node:path"
import { promisify } from "node:util"
import { writeJsonAtomic } from "./daemon/infra/json-file.ts"

export function normalizeRemoteUrl(url: string): string {
  let u = url.trim()
  u = u.replace(/^[a-z+]+:\/\//i, "")
  u = u.replace(/^[^@/]+@/, "")
  u = u.replace(/^([^/:]+):(?!\d+\/)/, "$1/")
  u = u.replace(/^([^/:]+):\d+\//, "$1/")
  u = u.replace(/\/+$/, "").replace(/\.git$/i, "")
  u = u.replace(/^ssh\.github\.com\//i, "github.com/")
  return u.toLowerCase()
}

const GIT_OPTS = { encoding: "utf8", timeout: 5000, windowsHide: true } as const

function git(cwd: string, args: readonly string[]): string | null {
  const res = spawnSync("git", ["-C", cwd, ...args], { ...GIT_OPTS, env: process.env })
  return res.status === 0 ? res.stdout.trim() : null
}

const execFileAsync = promisify(execFile)
async function gitAsync(cwd: string, args: readonly string[]): Promise<string | null> {
  try {
    return (await execFileAsync("git", ["-C", cwd, ...args], GIT_OPTS)).stdout.trim()
  } catch {
    return null
  }
}

export const REMOTE_WORKSPACE_FILE = ".rove-remote.json"

function readLink(path: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(readFileSync(join(path, REMOTE_WORKSPACE_FILE), "utf8")) as Record<string, unknown>
  } catch {
    return undefined
  }
}

function linkedRepoId(path: string): string | undefined {
  const id = readLink(path)?.repoId
  return typeof id === "string" && id ? id : undefined
}

export function linkedWorkspace(path: string): { machine: string; path: string } | undefined {
  const link = readLink(path)
  return typeof link?.machine === "string" && typeof link.path === "string"
    ? { machine: link.machine, path: link.path }
    : undefined
}

const ORIGIN_ARGS = ["remote", "get-url", "origin"]
const ROOTS_ARGS = ["rev-list", "--max-parents=0", "HEAD"]
const rootId = (roots: string | null) => {
  const root = roots?.split("\n").filter(Boolean).sort()[0]
  return root ? `root:${root}` : undefined
}

export function computeRepoId(path: string): string | undefined {
  const linked = linkedRepoId(path)
  if (linked) return linked
  const origin = git(path, ORIGIN_ARGS)
  if (origin) return normalizeRemoteUrl(origin)
  return rootId(git(path, ROOTS_ARGS))
}

async function computeRepoIdAsync(path: string): Promise<string | undefined> {
  const linked = linkedRepoId(path)
  if (linked) return linked
  const origin = await gitAsync(path, ORIGIN_ARGS)
  if (origin) return normalizeRemoteUrl(origin)
  return rootId(await gitAsync(path, ROOTS_ARGS))
}

const memo = new Map<string, { readonly id: string | undefined; readonly at: number; readonly stamp?: string }>()
export const NO_ID_TTL_MS = 5 * 60_000

export function repoIdOf(path: string, now = Date.now()): string | undefined {
  if (!path) return undefined
  const hit = memo.get(path)
  if (hit?.id !== undefined) return hit.id
  if (hit) {
    const stamp = configuredOrigin(path)
    if (now - hit.at >= NO_ID_TTL_MS || stamp !== hit.stamp) {
      memo.set(path, { id: undefined, at: now, stamp })
      void computeRepoIdAsync(path).then((id) => memo.set(path, { id, at: now, stamp }))
    }
    return undefined
  }
  if (!existsSync(path)) return undefined
  const id = computeRepoId(path)
  memo.set(path, { id, at: now, stamp: configuredOrigin(path) })
  return id
}

function gitConfigPath(path: string): string {
  const dotGit = join(path, ".git")
  if (statSync(dotGit).isDirectory()) return join(dotGit, "config")
  const gitDir = resolve(
    path,
    readFileSync(dotGit, "utf8")
      .replace(/^gitdir:\s*/, "")
      .trim(),
  )
  const commonDir = join(gitDir, "commondir")
  return join(existsSync(commonDir) ? resolve(gitDir, readFileSync(commonDir, "utf8").trim()) : gitDir, "config")
}

function configuredOrigin(path: string): string | undefined {
  try {
    let inOrigin = false
    for (const raw of readFileSync(gitConfigPath(path), "utf8").split("\n")) {
      const line = raw.trim()
      if (line.startsWith("[")) inOrigin = /^\[remote\s+"origin"\]$/.test(line)
      else if (inOrigin && /^url\s*=/.test(line)) return line.replace(/^url\s*=\s*/, "")
    }
    return ""
  } catch {
    return undefined
  }
}

interface CachedRepoId {
  readonly id?: string
  readonly stamp?: string
}

function readRepoIdCache(cachePath: string): Record<string, CachedRepoId> {
  try {
    const parsed = JSON.parse(readFileSync(cachePath, "utf8"))
    return parsed && typeof parsed === "object" ? parsed : {}
  } catch {
    return {}
  }
}

export async function warmRepoIds(
  paths: Iterable<string>,
  cachePath?: string,
  waiting: Set<string> = new Set(),
): Promise<void> {
  const cache = cachePath ? readRepoIdCache(cachePath) : {}
  const stamps = new Map<string, string | undefined>()
  const todo: string[] = []
  const unknown = [...new Set(paths)].filter((path) => path && !memo.has(path))
  const reachable = await Promise.all(
    unknown.map(async (path) => {
      waiting.add(path)
      const there = await stat(path).then(
        () => true,
        () => false,
      )
      waiting.delete(path)
      return there
    }),
  )
  for (const path of unknown.filter((_, i) => reachable[i])) {
    const stamp = configuredOrigin(path)
    stamps.set(path, stamp)
    const hit = cache[path]
    if (hit && hit.stamp === stamp) {
      memo.set(path, { id: hit.id, at: Date.now() })
    } else todo.push(path)
  }
  const worker = async () => {
    for (let path = todo.pop(); path !== undefined; path = todo.pop()) {
      memo.set(path, { id: await computeRepoIdAsync(path), at: Date.now() })
    }
  }
  const computed = [...todo]
  await Promise.all(Array.from({ length: Math.min(16, todo.length) }, worker))
  if (!cachePath || computed.length === 0) return
  const next: Record<string, CachedRepoId> = {}
  for (const [path, stamp] of stamps) {
    const id = memo.get(path)?.id
    if (id === undefined || stamp !== undefined) next[path] = { id, stamp }
  }
  await writeJsonAtomic(cachePath, next).catch(() => {})
}

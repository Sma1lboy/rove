import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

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

function git(cwd: string, args: readonly string[]): string | null {
  const res = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", timeout: 5000, windowsHide: true })
  return res.status === 0 ? res.stdout.trim() : null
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

export function computeRepoId(path: string): string | undefined {
  const linked = linkedRepoId(path)
  if (linked) return linked
  const origin = git(path, ["remote", "get-url", "origin"])
  if (origin) return normalizeRemoteUrl(origin)
  const root = git(path, ["rev-list", "--max-parents=0", "HEAD"])?.split("\n").filter(Boolean).sort()[0]
  return root ? `root:${root}` : undefined
}

const memo = new Map<string, { readonly id: string | undefined; readonly at: number }>()
const NO_ID_TTL_MS = 30_000

export function repoIdOf(path: string, now = Date.now()): string | undefined {
  if (!path) return undefined
  const hit = memo.get(path)
  if (hit && (hit.id !== undefined || now - hit.at < NO_ID_TTL_MS)) return hit.id
  if (!existsSync(path)) return undefined
  const id = computeRepoId(path)
  memo.set(path, { id, at: now })
  return id
}

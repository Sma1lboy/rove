import { execFile, spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { promisify } from "node:util"
import { normalizeRemoteUrl } from "@sma1lboy/rove-daemon/repo-id.ts"
import { probeGitWorktree } from "../state/repos/git-root-fs.ts"

export { normalizeRemoteUrl }

export interface RepoIdentity {
  readonly origin?: string
  readonly root?: string
}

function git(cwd: string, args: readonly string[]): string | null {
  const res = spawnSync("git", ["-C", cwd, ...args], { env: process.env, encoding: "utf8", timeout: 5000 })
  return res.status === 0 ? res.stdout.trim() : null
}

export function repoIdentity(path: string): RepoIdentity | null {
  if (!existsSync(path) || git(path, ["rev-parse", "--git-dir"]) === null) return null
  const origin = git(path, ["remote", "get-url", "origin"])
  return identityOf(origin, git(path, ["rev-list", "--max-parents=0", "HEAD"]))
}

function identityOf(origin: string | null, roots: string | null): RepoIdentity {
  const root = roots?.split("\n").filter(Boolean).sort()[0]
  return { ...(origin ? { origin: normalizeRemoteUrl(origin) } : {}), ...(root ? { root } : {}) }
}

const execFileAsync = promisify(execFile)
async function gitAsync(cwd: string, args: readonly string[]): Promise<string | null> {
  try {
    return (await execFileAsync("git", ["-C", cwd, ...args], { encoding: "utf8", timeout: 5000 })).stdout.trim()
  } catch {
    return null
  }
}

export async function repoIdentities(
  paths: readonly string[],
  rootEvenWithOrigin: boolean,
): Promise<Array<{ readonly path: string; readonly identity: RepoIdentity }>> {
  const found = new Map<string, RepoIdentity>()
  const todo = paths.filter((path) => probeGitWorktree(path).kind !== "not-git")
  const worker = async () => {
    for (let path = todo.pop(); path !== undefined; path = todo.pop()) {
      const origin = await gitAsync(path, ["remote", "get-url", "origin"])
      const roots = rootEvenWithOrigin || !origin ? await gitAsync(path, ["rev-list", "--max-parents=0", "HEAD"]) : null
      if (origin || roots || (await gitAsync(path, ["rev-parse", "--git-dir"])) !== null) {
        found.set(path, identityOf(origin, roots))
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(16, todo.length) }, worker))
  return paths.flatMap((path) => {
    const identity = found.get(path)
    return identity ? [{ path, identity }] : []
  })
}

export function isLocalCheckout(path: string): boolean {
  return existsSync(join(path, ".git")) || (existsSync(path) && git(path, ["rev-parse", "--git-dir"]) !== null)
}

export function matchRepo(
  want: RepoIdentity,
  candidates: ReadonlyArray<{ readonly path: string; readonly identity: RepoIdentity }>,
): string | null {
  if (want.root) {
    const byRoot = candidates.find((c) => c.identity.root === want.root)
    if (byRoot) return byRoot.path
  }
  if (want.origin) {
    const byOrigin = candidates.find((c) => c.identity.origin === want.origin)
    if (byOrigin) return byOrigin.path
  }
  return null
}

export function unpushedCommits(path: string, ref: string): number | null {
  if (git(path, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]) === null) return null
  const ahead = git(path, ["rev-list", "--count", `${ref}@{upstream}..${ref}`])
  if (ahead !== null) return Number.parseInt(ahead, 10) || 0
  const lone = git(path, ["rev-list", "--count", ref, "--not", "--remotes"])
  return lone === null ? null : Number.parseInt(lone, 10) || 0
}

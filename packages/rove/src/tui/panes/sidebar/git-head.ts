import { readFile, stat } from "node:fs/promises"
import { join, resolve } from "node:path"
import { createBackgroundPoller, spawnCapture } from "@sma1lboy/rove-core/lib/node/process/background-poll.ts"
import { readOnlyGitProcessEnv } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { recordSpawn } from "@sma1lboy/rove-core/lib/node/process/spawn-profile.ts"

const BRANCH_POLL_TIMEOUT_MS = 2_000
const BRANCH_SLOW_RETRY_MS = 30_000
const BRANCH_MIN_POLL_INTERVAL_MS = 1_500

const headCache = new Map<string, { fingerprint: string; value: string }>()

export const NO_GIT_RECHECK_MS = 60_000

async function headFingerprint(repo: string, now: number): Promise<string | null> {
  const dotGit = join(repo, ".git")
  const st = await stat(dotGit).catch(() => null)
  if (!st) return `no-git:${Math.floor(now / NO_GIT_RECHECK_MS)}`
  try {
    const gitDir = st.isDirectory()
      ? dotGit
      : resolve(repo, (await readFile(dotGit, "utf8")).replace(/^gitdir:\s*/, "").trim())
    const head = await stat(join(gitDir, "HEAD"))
    return `${head.mtimeMs}:${head.size}`
  } catch {
    return null
  }
}

export async function resolveBranchHead(
  repo: string,
  signal: AbortSignal,
  spawn: typeof spawnCapture = spawnCapture,
  now: number = Date.now(),
): Promise<string> {
  const fingerprint = await headFingerprint(repo, now)
  if (fingerprint !== null) {
    const cached = headCache.get(repo)
    if (cached && cached.fingerprint === fingerprint) return cached.value
  }
  let value = ""
  let resolved = false
  recordSpawn("sidebar.gitHead", ["git", "symbolic-ref", "--short", "HEAD"], repo)
  const ref = await spawn("git", ["symbolic-ref", "--short", "HEAD"], {
    cwd: repo,
    env: readOnlyGitProcessEnv(),
    signal,
  })
  const name = ref.status === 0 ? ref.stdout.trim() : ""
  if (name && name !== "HEAD") {
    value = name
    resolved = true
  } else {
    const head = await spawn("git", ["rev-parse", "--verify", "HEAD"], {
      cwd: repo,
      env: readOnlyGitProcessEnv(),
      signal,
    })
    if (head.status === 0) {
      value = "(detached)"
      resolved = true
    }
  }
  if ((resolved || fingerprint?.startsWith("no-git:")) && fingerprint !== null)
    headCache.set(repo, { fingerprint, value })
  return value
}

const poller = createBackgroundPoller<string>({
  initial: "",
  timeoutMs: BRANCH_POLL_TIMEOUT_MS,
  slowRetryMs: BRANCH_SLOW_RETRY_MS,
  minIntervalMs: BRANCH_MIN_POLL_INTERVAL_MS,
  run: (repo, signal) => resolveBranchHead(repo, signal),
})

export function currentBranch(repo: string): string {
  return poller.read(repo)
}

export function pollCurrentBranch(repo: string): void {
  poller.poll(repo)
}

export function resetGitHeadPoller(): void {
  poller.reset()
  headCache.clear()
}

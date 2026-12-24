import type { ExecHost } from "../exec/exec-host.ts"
import { READ_ONLY_GIT_ENV } from "../lib/node/process/git-env.ts"
import { recordSpawn } from "../lib/node/process/spawn-profile.ts"
import { SEARCH_FILE_MAX_MB } from "../lib/pure/files/text-search-result.ts"

const LOOK_MS = 3_000
const FRESH_MS = 5_000
const STALE_MS = 60_000
const KEPT = 64

const LOOK = [
  "if git rev-parse --git-dir >/dev/null 2>&1; then",
  "git ls-files -z -c -o --exclude-standard | xargs -0 ls -lnd -- 2>/dev/null |",
  `awk '/^-/ && $5 > ${SEARCH_FILE_MAX_MB * 1024 * 1024}' | sed -E 's/^([^ ]+ +){7}[^ ]+ //'`,
  "else",
  `exec find . -name node_modules -prune -o -type f -size +${SEARCH_FILE_MAX_MB * 1024}k -print`,
  "fi",
].join("\n")

interface Known {
  paths: Promise<readonly string[]>
  at: number
  looking: boolean
}
const known = new Map<string, Known>()

async function look(exec: ExecHost, cwd: string): Promise<readonly string[]> {
  recordSpawn("worktree.largeFiles", ["sh", "-c", "large files"], cwd)
  const env = { ...READ_ONLY_GIT_ENV, LC_ALL: "C" }
  const found = await exec.run(["sh", "-c", LOOK], { cwd, env, signal: AbortSignal.timeout(LOOK_MS) }).catch(() => null)
  return (found?.stdout.split("\n") ?? []).filter(Boolean).map((path) => path.replace(/^\.\//, ""))
}

function knownIn(exec: ExecHost, worktreePath: string, cwd: string): Promise<readonly string[]> {
  const key = `${worktreePath}\0${cwd}`
  const hit = known.get(key)
  const age = hit ? Date.now() - hit.at : Number.POSITIVE_INFINITY
  if (!hit || (age > STALE_MS && !hit.looking)) {
    const paths = look(exec, cwd)
    known.delete(key)
    known.set(key, { paths, at: Date.now(), looking: false })
    for (const old of [...known.keys()].slice(0, -KEPT)) known.delete(old)
    return paths
  }
  if (age > FRESH_MS && !hit.looking) {
    hit.looking = true
    void look(exec, cwd).then((paths) =>
      Object.assign(hit, { paths: Promise.resolve(paths), at: Date.now(), looking: false }),
    )
  }
  return hit.paths
}

export async function largeFiles(
  exec: ExecHost,
  worktreePath: string,
  cwd: string,
  signal?: AbortSignal,
): Promise<readonly string[]> {
  if (signal?.aborted) return []
  const paths = knownIn(exec, worktreePath, cwd)
  if (!signal) return paths
  const stopped = new Promise<readonly string[]>((resolve) =>
    signal.addEventListener("abort", () => resolve([]), { once: true }),
  )
  return Promise.race([paths, stopped])
}

export const leaveOut = (paths: readonly string[]): string[] => paths.map((path) => `:(exclude,literal)${path}`)

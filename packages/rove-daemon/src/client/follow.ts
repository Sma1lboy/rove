import { readRoveEnv } from "../compat-env.ts"
import { resolveDaemonHomeDir } from "../daemon/infra/paths.ts"
import { type DaemonCore, isSourceCore, newestCore, versionOnDisk } from "../daemon/runtime/daemon-core.ts"
import { CURRENT_VERSION, isNewerSemver } from "../version.ts"
import { resolveRoveSpawn } from "./daemon-process.ts"
import { ownCore, restartDeps } from "./daemon-restart.ts"

const FOLLOWED = "ROVE_FOLLOWED"

export interface FollowDeps {
  readonly own: () => DaemonCore
  readonly running: () => Promise<{ readonly version?: string; readonly invocation?: readonly string[] } | null>
}

export async function coreToFollow(mine: string = CURRENT_VERSION, given: Partial<FollowDeps> = {}) {
  const deps: FollowDeps = { own: () => ownCore(resolveRoveSpawn), running: restartDeps().running, ...given }
  if (readRoveEnv("NO_FOLLOW") === "1") return null
  const own = deps.own()
  if (isSourceCore(own.invocation)) return null
  const running = await deps.running()
  const theirs = running ?? newestCore(own, resolveDaemonHomeDir())
  if (!theirs?.version || !theirs.invocation?.length || theirs.invocation.at(-1)?.endsWith(".ts")) return null
  if (!isNewerSemver(theirs.version, mine) || versionOnDisk(theirs.invocation) !== theirs.version) return null
  return { version: theirs.version, invocation: theirs.invocation }
}

export function alreadyFollowed(env: NodeJS.ProcessEnv = process.env): boolean {
  const followed = env[FOLLOWED] === "1"
  Reflect.deleteProperty(env, FOLLOWED)
  return followed
}

export function followedBy(core: Pick<DaemonCore, "invocation">, args: readonly string[]) {
  const [execPath = "", ...rest] = core.invocation
  return {
    proc: { execPath, execArgv: [], argv: [execPath, ...rest, ...args] },
    env: { ...process.env, [FOLLOWED]: "1" },
  }
}

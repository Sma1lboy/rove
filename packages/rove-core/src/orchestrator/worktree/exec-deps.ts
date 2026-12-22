import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { execHostForRepo, execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { getRemoteRepoConfig } from "@sma1lboy/rove-core/state/repos/repos.ts"

export interface WorktreeExecDeps {
  execForRepo(repoKey: string): ExecHost
  execForPath(worktreePath: string): ExecHost
  remoteBasePath(repoKey: string): string | null
}

export const defaultExecDeps: WorktreeExecDeps = {
  execForRepo: execHostForRepo,
  execForPath: execHostForWorktreePath,
  remoteBasePath(repoKey) {
    return getRemoteRepoConfig(repoKey)?.basePath ?? null
  },
}

export interface ExecCtx {
  readonly exec: ExecHost
  readonly dir: string
  readonly remote: boolean
}

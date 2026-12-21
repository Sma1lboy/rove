import { WORKSPACE_CAPABILITIES } from "@sma1lboy/rove-daemon/workspace.ts"
import type { GitWorktreeManager } from "../worktree/manager.ts"
import type { DisposeTarget, MaterializeSpec, WorkspaceBackend, WorkspaceHandle } from "./types.ts"

export class GitWorktreeBackend implements WorkspaceBackend {
  readonly id = "git-worktree"
  readonly capabilities = WORKSPACE_CAPABILITIES["git-worktree"]

  constructor(protected readonly worktrees: GitWorktreeManager) {}

  async materialize(spec: MaterializeSpec): Promise<WorkspaceHandle> {
    const info = await this.worktrees.createForTask({
      repo: spec.repo,
      slug: spec.slug,
      branch: spec.branch,
      baseRef: spec.baseRef,
      onProgress: spec.onProgress,
      pooled: spec.pooled,
      root: spec.root,
    })
    return { backend: this.id, path: info.path }
  }

  async dispose(target: DisposeTarget, opts: Parameters<WorkspaceBackend["dispose"]>[1]): Promise<void> {
    await this.worktrees.remove(target.path, { ...opts, repo: target.repo, branch: target.branch })
  }
}

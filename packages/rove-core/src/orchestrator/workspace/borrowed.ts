import { restoreSessionFolder } from "@sma1lboy/rove-daemon/daemon/worktree/session-folder.ts"
import { WORKSPACE_CAPABILITIES } from "@sma1lboy/rove-daemon/workspace.ts"
import { repoWorkingDir } from "../core-helpers.ts"
import type { MaterializeSpec, WorkspaceBackend, WorkspaceHandle } from "./types.ts"

export class BorrowedBackend implements WorkspaceBackend {
  readonly id = "borrowed"
  readonly capabilities = WORKSPACE_CAPABILITIES.borrowed

  async materialize(spec: MaterializeSpec): Promise<WorkspaceHandle> {
    if (spec.path) await restoreSessionFolder(spec.path)
    return { backend: this.id, path: spec.path ?? repoWorkingDir(spec.repo) }
  }

  async dispose(): Promise<void> {}
}

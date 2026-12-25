export type WorkspaceBackendId = "git-worktree" | "borrowed" | "cow-clone" | "layerfs" | "remote"

export const WORKSPACE_BACKEND_IDS: readonly WorkspaceBackendId[] = [
  "git-worktree",
  "borrowed",
  "cow-clone",
  "layerfs",
  "remote",
]

export function isWorkspaceBackendId(value: unknown): value is WorkspaceBackendId {
  return typeof value === "string" && (WORKSPACE_BACKEND_IDS as readonly string[]).includes(value)
}

export interface TaskWorkspace {
  readonly backend: WorkspaceBackendId
  readonly ref?: string
}

export interface WireWorkspace extends TaskWorkspace {
  readonly machine?: string
  readonly path?: string
}

export interface WorkspaceRemount {
  readonly checkpoint?: number
}

export interface WorkspaceCapabilities {
  readonly fork: "committed" | "with-uncommitted"
  readonly checkpoint: boolean
  readonly cheapClone: boolean
  readonly ownsBranch: boolean
  readonly ownsDirectory: boolean
  readonly interactive: boolean
  readonly mounted: boolean
}

const GIT_WORKTREE: WorkspaceCapabilities = {
  fork: "committed",
  checkpoint: true,
  cheapClone: false,
  ownsBranch: true,
  ownsDirectory: true,
  interactive: true,
  mounted: false,
}

export const WORKSPACE_CAPABILITIES: Readonly<Record<WorkspaceBackendId, WorkspaceCapabilities>> = {
  "git-worktree": GIT_WORKTREE,
  borrowed: {
    fork: "committed",
    checkpoint: false,
    cheapClone: false,
    ownsBranch: false,
    ownsDirectory: false,
    interactive: true,
    mounted: false,
  },
  "cow-clone": { ...GIT_WORKTREE, fork: "with-uncommitted", cheapClone: true },
  layerfs: { ...GIT_WORKTREE, cheapClone: true, ownsBranch: false, interactive: false, mounted: true },
  remote: {
    fork: "committed",
    checkpoint: false,
    cheapClone: false,
    ownsBranch: false,
    ownsDirectory: true,
    interactive: false,
    mounted: false,
  },
}

type WorkspaceTask = { readonly kind?: "task" | "dir"; readonly workspace?: TaskWorkspace }

export function workspaceBackendId(task: WorkspaceTask): WorkspaceBackendId {
  if (task.workspace) return task.workspace.backend
  return task.kind === "dir" ? "borrowed" : "git-worktree"
}

export function workspaceCapabilities(task: WorkspaceTask): WorkspaceCapabilities {
  return WORKSPACE_CAPABILITIES[workspaceBackendId(task)]
}

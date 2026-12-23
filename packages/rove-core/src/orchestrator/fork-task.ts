import { gitRepoOf } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { isRemoteRepoKey } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type { Task, TaskId } from "@sma1lboy/rove-core/types/task.ts"
import type { CheckpointRecord } from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"
import { folderOf } from "./checkpoints.ts"
import { type CreateDeps, createTaskRow } from "./core-create.ts"
import type { CreateTaskInput } from "./create-task-input.ts"
import { ForkUnsupportedError, TaskDeletingError, TaskNotFoundError } from "./errors.ts"
import type { TaskIndexStore } from "./index/store.ts"
import { type WorkspaceRegistry, workspaceBackendId, workspaceCapabilities } from "./workspace/index.ts"
import { headCommit } from "./worktree/git.ts"

export interface ForkTaskDeps {
  readonly store: TaskIndexStore
  readonly createRow: (input: CreateTaskInput) => Promise<Task>
  readonly ensureWorktree: (id: TaskId) => Promise<string>
  readonly cloneInto: (child: Task, parentPath: string) => Promise<string>
  readonly workspaces: Pick<WorkspaceRegistry, "get">
  readonly listCheckpoints: (id: TaskId) => Promise<CheckpointRecord[]>
  readonly ownerOf: (id: TaskId) => string
  readonly layOut: (dir: string, checkpoint: CheckpointRecord) => Promise<void>
}

export async function createOrForkTask(
  deps: CreateDeps & Omit<ForkTaskDeps, "createRow">,
  input: CreateTaskInput,
): Promise<Task> {
  if (input.workspace) await deps.workspaces.get(input.workspace.backend).preflight?.()
  const createRow = (row: CreateTaskInput): Promise<Task> => createTaskRow(deps, row)
  const { forkFrom, forkAt } = input
  if (!forkFrom) return createRow(input)
  const forking = { ...deps, createRow }
  return forkAt === undefined
    ? forkTaskRow(forking, { ...input, forkFrom })
    : forkAtCheckpoint(forking, { ...input, forkFrom, forkAt })
}

function parentOf(deps: ForkTaskDeps, id: TaskId): Task {
  const parent = deps.store.get(id)
  if (!parent) throw new TaskNotFoundError(id)
  if (parent.deletion) throw new TaskDeletingError(String(parent.id))
  if (parent.extraRepos?.length) {
    throw new ForkUnsupportedError("a multi-repo task cannot be forked: only its primary repo would be cloned")
  }
  return parent
}

async function forkAtCheckpoint(
  deps: ForkTaskDeps,
  input: CreateTaskInput & { readonly forkFrom: TaskId; readonly forkAt: number },
): Promise<Task> {
  const parent = parentOf(deps, input.forkFrom)
  const owner = parentOf(deps, deps.ownerOf(parent.id) as TaskId)
  if (owner.kind !== "task") throw new ForkUnsupportedError("the session this worktree was made for is gone")
  if (deps.workspaces.get(workspaceBackendId(owner)).checkpoints)
    throw new ForkUnsupportedError("this workspace keeps its own snapshots, which no other folder can open")
  const checkpoint = (await deps.listCheckpoints(parent.id)).find((c) => c.n === input.forkAt)
  if (!checkpoint) throw new Error(`CHECKPOINT_NOT_FOUND: task ${parent.id} has no checkpoint ${input.forkAt}`)
  if (!checkpoint.head) throw new ForkUnsupportedError("that snapshot was taken before the first commit")
  const title = input.title ?? `${parent.title} (fork)`
  const cwdSubpath =
    parent.cwdSubpath ?? (pathWithin(folderOf(owner)?.path ?? "", folderOf(parent)?.path ?? "") || undefined)
  const row = { ...input, title, baseRef: checkpoint.head }
  return fillChild(deps, { ...owner, cwdSubpath }, row, async (child) =>
    deps.layOut(await deps.ensureWorktree(child.id), checkpoint),
  )
}

export async function forkTaskRow(
  deps: ForkTaskDeps,
  input: CreateTaskInput & { readonly forkFrom: TaskId },
): Promise<Task> {
  const parent = parentOf(deps, input.forkFrom)
  if (!workspaceCapabilities(parent).ownsDirectory) {
    throw new ForkUnsupportedError("a directory task has no Rove-created worktree to clone")
  }
  if (isRemoteRepoKey(parent.repo)) throw new ForkUnsupportedError("a remote project's worktree cannot be cloned")

  const parentPath = await deps.ensureWorktree(parent.id)
  const baseRef = headCommit(parentPath)
  const workspace = { backend: "cow-clone", ref: String(parent.id) } as const
  return fillChild(deps, parent, { ...input, baseRef, workspace }, (child) => deps.cloneInto(child, parentPath))
}

async function fillChild(
  deps: ForkTaskDeps,
  parent: Task,
  input: CreateTaskInput,
  fill: (child: Task) => Promise<unknown>,
): Promise<Task> {
  const child = await deps.createRow({
    ...input,
    repo: gitRepoOf(parent),
    title: input.title ?? `${parent.title} (fork)`,
    ...(parent.cwdSubpath ? { cwdSubpath: parent.cwdSubpath } : {}),
  })
  if (parent.gitRepo) await deps.store.update(child.id, { repo: parent.repo, gitRepo: parent.gitRepo })
  try {
    await fill(child)
  } catch (err) {
    await discard(deps, child).catch((cleanup) =>
      console.error(`[rove] fork rollback failed for ${child.id}:`, cleanup),
    )
    await deps.store.remove(child.id)
    throw err
  }
  return deps.store.get(child.id) ?? child
}

async function discard(deps: ForkTaskDeps, child: Task): Promise<void> {
  const row = deps.store.get(child.id)
  if (!row?.worktreePath) return
  await deps.workspaces
    .get(workspaceBackendId(row))
    .dispose({ path: row.worktreePath, repo: gitRepoOf(row), branch: row.branch }, { force: true, deleteBranch: true })
}

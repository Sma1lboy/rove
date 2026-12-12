import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { isRemoteRepoKey } from "@sma1lboy/rove-core/state/repos.ts"
import { resolvePtyOwner } from "@sma1lboy/rove-daemon/daemon/cwd-task"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import { samePath } from "@sma1lboy/rove-daemon/path-identity"
import { lineageRootId } from "@sma1lboy/rove-daemon/task-tree"
import { verifiedSelfSession } from "./dispatcher.ts"
import { ApiError, type VerbContext, helpStep } from "./types.ts"

export interface ParentFlags {
  readonly parent?: string
  readonly noParent: boolean
  readonly noWorktree: boolean
  readonly isolateIn?: string
  readonly takesParentRepo: boolean
}

export type Placement =
  | { readonly kind: "top" }
  | { readonly kind: "nested"; readonly parentId: string }
  | { readonly kind: "cut"; readonly parentId: string; readonly isolateIn?: string }
  | { readonly kind: "shared"; readonly parentId: string }

export function parentFlags(ctx: VerbContext): ParentFlags {
  const { args } = ctx
  const parent = args.str("parent")
  const noParent = args.bool("no-parent") === true
  const noWorktree = args.bool("no-worktree") === true
  const isolateIn = args.str("isolate-in")
  const has = (flag: string) => args.str(flag) !== undefined || args.bool(flag) === true
  const conflict = (a: string, b: string): never => {
    throw new ApiError(`--${a} and --${b} conflict`, "CONFLICTING_FLAGS", helpStep("add"))
  }
  if (parent && noParent) conflict("parent", "no-parent")
  if (noWorktree && isolateIn) conflict("no-worktree", "isolate-in")
  for (const [flag, on] of [
    ["no-worktree", noWorktree],
    ["isolate-in", isolateIn !== undefined],
  ] as const) {
    if (!on) continue
    if (noParent) conflict(flag, "no-parent")
    for (const other of ["repo", "fork", "base-for", "workspace"]) if (has(other)) conflict(flag, other)
  }
  if (noWorktree) {
    for (const other of ["base-branch", "branch", "worktree-name", "count", "agents"]) {
      if (has(other)) conflict("no-worktree", other)
    }
  }
  return { parent, noParent, noWorktree, isolateIn, takesParentRepo: noWorktree || isolateIn !== undefined }
}

export async function resolveAddParent(
  ctx: VerbContext,
  daemon: DaemonRpc,
  flags: ParentFlags,
  repo: string | undefined,
): Promise<SerializedTask | null> {
  if (flags.parent) return await getLivePlace(daemon, flags.parent)
  if (flags.noParent) return null
  if (!ctx.caller.cli || ctx.caller.forwarded) return requireOrNull(flags)
  const self = await verifiedSelfSession()
  if (!self) return requireOrNull(flags)
  const { tasks } = await daemon.request<{ tasks: SerializedTask[] }>("task.list", {}).catch(() => ({ tasks: [] }))
  const caller = tasks.find((task) => task.id === resolvePtyOwner(tasks, self.taskId, self.tabId))
  if (!caller) return requireOrNull(flags)
  // An archived tree hides whatever nests under it: implicit nesting falls back to top level.
  if ([caller, tasks.find((task) => task.id === lineageRootId(tasks, caller.id))].some((t) => t?.archived)) {
    return requireOrNull(flags)
  }
  if (flags.takesParentRepo) return caller
  const root = tasks.find((task) => task.id === lineageRootId(tasks, caller.id))
  if (!root || root.routine || isRemoteRepoKey(root.repo) || repo === undefined) return null
  return samePath(await ctx.runtime.resolveRepoRoot(root.repo), repo) ? caller : null
}

function requireOrNull(flags: ParentFlags): null {
  if (!flags.takesParentRepo) return null
  const flag = flags.noWorktree ? "--no-worktree" : "--isolate-in"
  throw new ApiError(
    `${flag} needs a parent and the caller is not a verified rove session — pass --parent ID`,
    "MISSING_TARGET",
    helpStep("add"),
  )
}

async function getLivePlace(daemon: DaemonRpc, taskId: string): Promise<SerializedTask> {
  const parent = await getParent(daemon, taskId)
  // Children are stored under the top-level ancestor, so one hop reaches the root.
  const root = parent.parentTaskId ? await getParent(daemon, parent.parentTaskId) : parent
  const archived = [parent, root].find((t) => t.archived)
  if (archived) {
    throw new ApiError(
      `"${archived.title}" (${archived.id}) is archived, so its subtree is hidden — unarchive it or omit --parent`,
      "PARENT_ARCHIVED",
      { hint: `rove api unarchive --task-id ${archived.id}`, nextCommandArgs: ["api", "unarchive", "--task-id", archived.id] },
    )
  }
  return parent
}

async function getParent(daemon: DaemonRpc, taskId: string): Promise<SerializedTask> {
  try {
    return (await daemon.request<{ task: SerializedTask }>("task.get", { taskId })).task
  } catch {
    throw new ApiError(`no task ${taskId} on this machine — a parent must live beside its child`, "PARENT_NOT_FOUND", {
      hint: "list the ids with `rove api list`",
      nextCommandArgs: ["api", "list"],
    })
  }
}

export async function placeAdd(
  ctx: VerbContext,
  parent: SerializedTask | null,
  flags: ParentFlags,
  create: { repo: string; fork: boolean; baseRef?: string; multiRepo: boolean; ownWorkspace?: boolean },
): Promise<Placement> {
  if (!parent) return { kind: "top" }
  const parentId = parent.id
  if (flags.noWorktree) return { kind: "shared", parentId }
  if (flags.isolateIn) return { kind: "cut", parentId, isolateIn: flags.isolateIn }
  const tip =
    !create.fork &&
    !create.ownWorkspace &&
    !create.baseRef &&
    !create.multiRepo &&
    !isRemoteRepoKey(parent.repo) &&
    samePath(await ctx.runtime.resolveRepoRoot(parent.repo), create.repo)
  return tip ? { kind: "cut", parentId } : { kind: "nested", parentId }
}

export function placedRequest(
  placement: Placement,
  create: Record<string, unknown>,
): { method: "task.create" | "task.spawn"; payload: Record<string, unknown> } {
  if (placement.kind === "top") return { method: "task.create", payload: create }
  if (placement.kind === "nested") {
    return { method: "task.create", payload: { ...create, parentTaskId: placement.parentId } }
  }
  const { repo: _repo, extraRepos: _extra, forkFrom: _fork, ...rest } = create
  const payload = { ...rest, parentTaskId: placement.parentId }
  if (placement.kind === "shared") return { method: "task.spawn", payload: { ...payload, worktree: false } }
  return {
    method: "task.spawn",
    payload: {
      ...payload,
      worktree: true,
      lazy: true,
      ...(placement.isolateIn ? { isolateIn: placement.isolateIn } : {}),
    },
  }
}

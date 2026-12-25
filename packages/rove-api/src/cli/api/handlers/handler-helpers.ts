import { type BotLook, newLook } from "@sma1lboy/rove-core/bots/look.ts"
import { type DaemonRpc, resolveActiveTaskId } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { taskArchivedError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { DaemonRequestName, SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { ApiError, type PromptTarget, type VerbContext, type VerbSpec, helpStep } from "../verbs/types.ts"

export function daemonOf(ctx: VerbContext): DaemonRpc {
  if (!ctx.client) throw new ApiError("daemon required", "BAD_DAEMON")
  return ctx.client
}

export function parseJsonFlag<T = unknown>(raw: string, flag: string, verb: string): T {
  try {
    return JSON.parse(raw) as T
  } catch (err) {
    throw new ApiError(`--${flag} must be valid JSON: ${errorMessage(err)}`, "BAD_FLAG", helpStep(verb))
  }
}

export function lookFlag(ctx: VerbContext, verb: string): BotLook | undefined {
  const raw = ctx.args.str("look")
  if (raw === undefined) return undefined
  try {
    return newLook(JSON.parse(raw))
  } catch (err) {
    throw new ApiError(`--look: ${err instanceof Error ? err.message : err}`, "BAD_BOT", helpStep(verb))
  }
}

export async function requireTargetTaskId(ctx: VerbContext): Promise<string> {
  const taskId = ctx.args.str("task-id") ?? process.env.ROVE_TASK_ID ?? (await resolveActiveTaskId(daemonOf(ctx)))
  if (!taskId) {
    throw new ApiError("no target task: pass --task-id (no $ROVE_TASK_ID, no active task)", "MISSING_TARGET")
  }
  return taskId
}

export function promptTargetOf(
  task: SerializedTask,
  opts?: { worktreePath?: string; vendor?: VendorId; multiRepo?: boolean; newTask?: boolean },
): PromptTarget {
  return {
    id: task.id,
    worktreePath: opts?.worktreePath ?? taskCwd(task),
    kind: task.kind,
    vendor: opts?.vendor ?? (task.vendor as VendorId | undefined),
    command: task.command,
    modelEffort: task.modelEffort,
    model: task.model,
    ...(task.profile ? { profile: task.profile } : {}),
    repo: task.repo,
    ...(opts?.multiRepo ? { multiRepo: true } : {}),
    ...(opts?.newTask ? { newTask: true } : {}),
  }
}

export async function taskToActOn(daemon: DaemonRpc, taskId: string): Promise<SerializedTask> {
  const { task } = await daemon.request<{ task: SerializedTask }>("task.get", { taskId })
  if (task.archived === true) throw taskArchivedError(taskId)
  return task
}

export async function repoFilter(
  runtime: VerbContext["runtime"],
  repoFlag: string,
  repos: Iterable<string>,
): Promise<{
  readonly target: string
  readonly matches: (repo: string) => boolean
  readonly unresolvableRepos: readonly string[]
}> {
  const probe = await runtime.inspectRepo(repoFlag)
  const target = probe.root
  if (!probe.usable) {
    throw new ApiError(
      `--repo ${repoFlag} is not a readable git repository (resolved to ${target}) — the project may have moved or been deleted; \`rove api list\` still shows its tasks`,
      "REPO_UNRESOLVABLE",
    )
  }
  const resolved = new Map<string, string>()
  const unresolvable = new Set<string>()
  await Promise.all(
    [...new Set(repos)].map(async (repo) => {
      if (samePath(repo, target)) {
        resolved.set(repo, target)
        return
      }
      const { root, usable } = await runtime.inspectRepo(repo)
      resolved.set(repo, root)
      if (!samePath(root, target) && !usable) unresolvable.add(repo)
    }),
  )
  return {
    target,
    matches: (repo) => samePath(resolved.get(repo), target),
    unresolvableRepos: [...unresolvable].sort(),
  }
}

export async function simpleRpc<T = unknown>(
  ctx: VerbContext,
  name: string,
  payload: Record<string, unknown>,
): Promise<T> {
  const request = name as DaemonRequestName
  return daemonOf(ctx).request<T>(request, payload)
}

export async function handlePtyList(): Promise<unknown> {
  const [{ RoveDaemonClient }, { defaultPtyHostSocketPath }] = await Promise.all([
    import("@sma1lboy/rove-daemon/client/index.ts"),
    import("@sma1lboy/rove-daemon/daemon/infra/paths.ts"),
  ])
  const client = new RoveDaemonClient(defaultPtyHostSocketPath())
  try {
    await client.connect()
    return await client.request("pty.list", {})
  } catch {
    return { sessions: null }
  } finally {
    client.close()
  }
}

export const PTY_LIST_VERB: VerbSpec = {
  name: "pty-list",
  group: "read",
  summary:
    "List hosted PTY sessions (key, alive, pid, command, live OSC window title). Returns { sessions }: `[]` = a live pty host with nothing running (the fleet IS idle); `null` = no pty host to ask, so this is `couldn't look` and says NOTHING about what is running.",
  flags: [],
  offline: true,
  handler: handlePtyList,
}

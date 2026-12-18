import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import type { AttentionInboxItem, Gate } from "@sma1lboy/rove-daemon/daemon/contracts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import {
  type ActivityEntry,
  CONTEXT_TASK_LIMIT,
  type ContextNote,
  type ContextPayload,
  buildContext,
  renderContext,
} from "../tabs/context-view.ts"
import { F } from "../verbs/flags.ts"
import type { ApiRuntime, VerbContext, VerbSpec } from "../verbs/types.ts"
import { daemonOf, repoFilter } from "./handler-helpers.ts"

async function tryRead<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read()
  } catch {
    return null
  }
}

export interface LoadContextOptions {
  readonly repo: string | null
  readonly limit: number
}

export async function loadContext(
  daemon: DaemonRpc,
  runtime: ApiRuntime,
  opts: LoadContextOptions,
): Promise<{ payload: ContextPayload; unresolvableRepos: readonly string[]; gatesUnreadable: boolean }> {
  const { tasks: allTasks } = await daemon.request<{ tasks: SerializedTask[] }>("task.list")
  const filter =
    opts.repo === null
      ? null
      : await repoFilter(
          runtime,
          opts.repo,
          allTasks.map((t) => t.repo),
        )
  const inScope = (repo: string): boolean => filter === null || filter.matches(repo)

  const repoTaskIds = new Set(allTasks.filter((task) => inScope(task.repo)).map((task) => task.id))

  const tasks = allTasks.filter(
    (task) =>
      (task.kind ?? "task") === "task" &&
      task.archived !== true &&
      inScope(task.repo) &&
      task.deletion?.phase !== "queued" &&
      task.deletion?.phase !== "running",
  )

  const [inspect, inbox, gates, notes, liveTaskIds] = await Promise.all([
    tryRead(() => daemon.request<{ activity?: { tasks?: Record<string, ActivityEntry> } }>("debug.inspect")),
    tryRead(() => daemon.request<{ items: AttentionInboxItem[] }>("attention.list")),
    tryRead(() => daemon.request<{ gates: Gate[] }>("gate.list")),
    filter ? tryRead(() => daemon.request<{ notes: ContextNote[] }>("note.list", { repo: filter.target })) : null,
    tryRead(() => runtime.liveTaskIds(allTasks)),
  ])

  const payload = buildContext({
    repo: filter?.target ?? "*",
    tasks,
    activity: inspect?.activity?.tasks ?? null,
    liveTaskIds: liveTaskIds ?? null,
    attention: (inbox?.items ?? []).filter(
      (item) => item.state !== "decision_needed" && (item.taskId === null || repoTaskIds.has(item.taskId)),
    ),
    gates: (gates?.gates ?? []).filter((gate) => repoTaskIds.has(gate.taskId)),
    notes: notes?.notes ?? [],
    now: Date.now(),
    limit: opts.limit,
  })
  return { payload, unresolvableRepos: filter?.unresolvableRepos ?? [], gatesUnreadable: gates === null }
}

async function context(ctx: VerbContext): Promise<unknown> {
  const { args, runtime } = ctx
  const { payload, unresolvableRepos } = await loadContext(daemonOf(ctx), runtime, {
    repo: args.str("repo") === undefined ? null : args.requireRepo("repo"),
    limit: args.int("limit") ?? CONTEXT_TASK_LIMIT,
  })
  if (args.bool("text")) return { text: renderContext(payload) }
  return {
    ...payload,
    ...(unresolvableRepos.length > 0 ? { unresolvableRepos } : {}),
  }
}

export const CONTEXT_VERB: VerbSpec = {
  name: "context",
  brief: "Orientation read: a repo's tasks by group, what waits on you, and its newest notes.",
  group: "read",
  summary:
    "The coordinator's orientation read (session start, or whenever you lack the state): one composed snapshot of a repo — every unarchived worktree task with its DERIVED group (waiting-on-you|landing|ready-for-review|working|idle|unknown, sorted by rank so the first row is what needs a person next), title, branch, live engine activity + how long, `.checkState` (Rove's own CI truth), the worker's `.report` claim; plus the unhandled attention inbox and the repo's newest field notes (the same ones injected into fresh sessions here). The group is DERIVED from report/PR/activity/liveness — it is not the declared `status`, which a crashed worker leaves lying. `--text` renders it compactly instead of as structured JSON.",
  flags: [
    {
      ...F.repo(false),
      description:
        "Repo root (git toplevel). Relative paths resolve against $PWD. Omitted = every workspace on this machine, without field notes (a bot's home, or any place that is not one repo).",
    },
    {
      name: "limit",
      type: "int",
      default: String(CONTEXT_TASK_LIMIT),
      placeholder: "N",
      description: "Max tasks to include. Sorted by rank, so the cap drops the quiet tail; `omittedTasks` reports it.",
    },
    {
      name: "text",
      type: "bool",
      description: "Return { text } — one compact line per task instead of the structured rows.",
    },
  ],
  handler: context,
}

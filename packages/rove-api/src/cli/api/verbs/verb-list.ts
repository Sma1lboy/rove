import { TASK_ACTIVITY_STATES } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import {
  HEAVY_FIELDS,
  LIST_FIELDS,
  SLIM_TASK_FIELDS,
  filterTaskList,
  isTaskField,
  listFields,
  listFilters,
  projectTasks,
  slimTasks,
} from "../review/list-filter.ts"
import { TASK_STATUSES } from "../tabs/task-statuses.ts"
import { F } from "./flags.ts"
import type { VerbContext, VerbSpec } from "./types.ts"

export async function list(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const named = listFields(ctx)
  const fields = named?.fields
  const wire = ctx.args.bool("full")
    ? undefined
    : [...new Set([...SLIM_TASK_FIELDS, ...(fields ?? []).filter(isTaskField)])]
  const local = await daemon.request<{ tasks: SerializedTask[] }>("task.list", wire && { fields: wire })
  const { mergeTaskList } = await import("@sma1lboy/rove-core/machines/api-merge.ts")
  const all = ctx.caller.cli ? await mergeTaskList(local, {}, wire) : local
  const wantArchived = ctx.args.bool("archived") ?? false
  const merged = { ...all, tasks: (all.tasks ?? []).filter((task) => (task.archived === true) === wantArchived) }
  const filters = listFilters(ctx)
  const result = filters ? { ...merged, ...(await filterTaskList(ctx, daemon, merged.tasks ?? [], filters)) } : merged
  if (!result.tasks) return result
  const tasks = result.tasks.map((t) => (t.extraRepos?.length ? { ...t, repoCount: t.extraRepos.length + 1 } : t))
  const skipped = named?.unknown.length ? { unknownFields: named.unknown, knownFields: LIST_FIELDS } : {}
  if (fields) return { ...result, tasks: projectTasks(tasks, fields), ...skipped }
  if (ctx.args.bool("full")) return { ...result, tasks }
  return { ...result, tasks: slimTasks(tasks), omittedFields: HEAVY_FIELDS }
}

export const LIST_VERB: VerbSpec = {
  name: "list",
  group: "read",
  summary:
    "List all tasks. Returns { tasks, activeTaskId } — `activeTaskId` is the shared focus verbs default to when --task-id is omitted (null = no active task), the audit read for any implicit-target delivery. Archived tasks are left out unless --archived. Filters AND together: --repo, --status, --activity (comma lists match any value). Rows leave out `prompt`, `prStatus` and `sessionPrs` (named in `omittedFields`) unless --full; --fields id,title,status trims each row to those keys, and may name the three. With --activity each task carries the `.activity` it matched; a task whose state Rove cannot read never matches. `unresolvableRepos` beside `tasks` names task repos --repo could not compare. `unreachableMachines` names registered machines that did not answer within 3s, now or within the last hour; their tasks are missing from this reply. One that failed is asked again in the background, and skipped without waiting until then, so it is back in a later list once it answers.",
  flags: [
    F.repo(false),
    {
      name: "status",
      type: "csv",
      placeholder: "S1,S2",
      description: `Only tasks in these lifecycle statuses (${TASK_STATUSES.join(", ")}).`,
    },
    {
      name: "activity",
      type: "csv",
      placeholder: "A1,A2",
      description: `Only tasks whose engine is in these states (${TASK_ACTIVITY_STATES.join(", ")}). \`permission_needed,error\` = tasks waiting on you.`,
    },
    {
      name: "archived",
      type: "bool",
      description:
        "List ONLY archived tasks (`archive` hides a task from the default list; `unarchive` brings it back).",
    },
    {
      name: "full",
      type: "bool",
      description:
        "Keep every key on each task, `prompt`, `prStatus` and `sessionPrs` included. Those three are most of a large fleet's list, so name them in --fields when one is all you need.",
    },
    {
      name: "fields",
      type: "csv",
      placeholder: "F1,F2",
      description:
        "Keep only these keys on each task (e.g. `id,title,status,branch`), so a large fleet reads short; a key a task does not carry stays absent. `activeTaskId` and `unresolvableRepos` are unaffected. An unknown name is skipped and named in `unknownFields`, beside `knownFields`; BAD_FLAG only when none is known.",
    },
  ],
  handler: list,
}

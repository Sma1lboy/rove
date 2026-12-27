import type { ArchivePreflightRow } from "@sma1lboy/rove-daemon/daemon/contracts/archive-contracts.ts"
import { BridgeError, optBool, str } from "../../transport/protocol.ts"
import { bool, flag, taskId } from "../args.ts"
import type { Args, OpContext, OpTable } from "../types.ts"

const MAX_IDS = 500

function taskIds(args: Args, name: string): string[] {
  const ids = args[name]
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_IDS)
    throw new BridgeError("BAD_ARGS", `${name} is not a list of task ids`)
  return ids.map((id) => taskId({ taskId: id }))
}

async function archive(args: Args, ctx: OpContext): Promise<unknown> {
  const id = taskId(args)
  const archived = bool(args, "archived")
  const argv = [flag("task-id", id)]
  if (archived && optBool(args, "force")) argv.push(flag("force", "true"))
  if (archived && optBool(args, "promote")) argv.push(flag("promote-children", "true"))
  if (!archived && args.only !== undefined) argv.push(flag("only", taskIds(args, "only").join(",")))
  if (!archived && args.adopt !== undefined) argv.push(flag("adopt", taskIds(args, "adopt").join(",")))
  const res = await ctx.api.verb<{ ids?: string[]; changed?: string[]; promoted?: string[] }>(
    archived ? "archive" : "unarchive",
    argv,
  )
  return {
    ids: res.ids ?? [],
    ...(res.changed ? { changed: res.changed } : {}),
    ...(res.promoted ? { promoted: res.promoted } : {}),
  }
}

type Preflight = { readonly tasks: readonly ArchivePreflightRow[] }

async function preflight(args: Args, { api }: OpContext): Promise<Preflight> {
  const ids = taskIds(args, "taskIds")
  const away = ids.filter((id) => api.machineOf?.(id) !== undefined)
  const here = ids.filter((id) => !away.includes(id))
  const local = here.length > 0 ? await api.rpc<Preflight>("task.archivePreflight", { taskIds: here }) : { tasks: [] }
  const remote = await Promise.allSettled(
    away.map((id) => api.verb<Preflight>("archive", [flag("task-id", id), flag("dry-run", "true")])),
  )
  const far = remote.flatMap((res) => (res.status === "fulfilled" ? res.value.tasks : []))
  return { tasks: [...new Map([...local.tasks, ...far].map((row) => [row.taskId, row])).values()] }
}

async function archiveFar(args: Args, { api }: OpContext): Promise<unknown> {
  const on = (name: "promote" | "force" | "sure") => (optBool(args, name) ? { [name]: true } : {})
  return api.rpc("task.archiveFar", {
    id: str(args, "once"),
    machine: str(args, "machine"),
    taskIds: taskIds(args, "taskIds"),
    ...on("promote"),
    ...on("force"),
    ...on("sure"),
  })
}

export const ARCHIVE_OPS: OpTable = {
  "task.archiveFar": {
    kind: "write",
    destructive: false,
    wraps: "rpc task.archiveFar: the daemon archives sessions of one other machine in the background",
    run: archiveFar,
  },
  "task.deleteFar": {
    kind: "write",
    destructive: true,
    wraps: "rpc task.deleteFar: the daemon removes sessions of one other machine in the background",
    run: (args, { api }) =>
      api.rpc("task.deleteFar", {
        id: str(args, "once"),
        machine: str(args, "machine"),
        taskIds: taskIds(args, "taskIds"),
        ...(optBool(args, "force") ? { force: true } : {}),
        ...(optBool(args, "cascade") ? { cascade: true } : {}),
      }),
  },
  "task.archiveFarEnd": {
    kind: "write",
    destructive: false,
    wraps: "rpc task.archiveFarEnd: undo a background archive, or mark its problem as seen",
    run: (args, { api }) =>
      api.rpc("task.archiveFarEnd", { id: str(args, "id"), ...(optBool(args, "undo") ? { undo: true } : {}) }),
  },
  "task.archive": {
    kind: "write",
    destructive: false,
    wraps: "verb archive|unarchive --task-id [--force] [--promote-children] [--only] [--adopt]",
    run: archive,
  },
  "task.archivePreflight": {
    kind: "read",
    destructive: false,
    wraps: "rpc task.archivePreflight; verb archive --dry-run for a task on another machine",
    run: preflight,
  },
}

import { sep } from "node:path"
import { taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { ListeningSocket } from "../../tabs/listening-ports.ts"
import { F } from "../../verbs/flags.ts"
import { ApiError, type VerbContext, type VerbSpec, helpStep } from "../../verbs/types.ts"
import { daemonOf } from "../handler-helpers.ts"

export interface PortRow extends ListeningSocket {
  readonly url: string
  readonly taskId?: string | null
}

type RootedTask = Pick<SerializedTask, "id" | "worktreePath" | "extraRepos">

function taskRoots(task: RootedTask): string[] {
  const extras = (task.extraRepos ?? []).map((r) => r.worktreePath)
  return [task.worktreePath, ...extras].filter((p): p is string => typeof p === "string" && p.length > 0)
}

function under(cwd: string, root: string): boolean {
  const trimmed = root.endsWith(sep) ? root.slice(0, -1) : root
  return cwd === trimmed || cwd.startsWith(trimmed + sep)
}

function urlOf(host: string, port: number): string {
  const local = ["*", "0.0.0.0", "::", "127.0.0.1", "::1", "::ffff:127.0.0.1", "localhost"].includes(host)
  if (local) return `http://localhost:${port}`
  return host.includes(":") ? `http://[${host}]:${port}` : `http://${host}:${port}`
}

export function owningTaskIds(tasks: readonly RootedTask[], cwd: string | null): string[] {
  if (!cwd) return []
  let depth = 0
  let ids: string[] = []
  for (const task of tasks) {
    for (const root of taskRoots(task)) {
      if (!under(cwd, root) || root.length < depth) continue
      if (root.length > depth) ids = []
      depth = root.length
      if (!ids.includes(task.id)) ids.push(task.id)
    }
  }
  return ids
}

async function handlePorts(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const all = ctx.args.bool("all")
  const taskId = ctx.args.str("task-id")
  if (all && taskId !== undefined) {
    throw new ApiError("pass --task-id or --all, not both", "BAD_FLAG", helpStep("ports"))
  }
  if (!all && taskId === undefined) throw new ApiError("--task-id is required (or pass --all)", "MISSING_FLAG")
  if (!all) await daemon.request("task.get", { taskId })
  const tasks = await taskRows(daemon, ["id", "worktreePath", "extraRepos"])
  const sockets = await ctx.runtime.listeningPorts()
  if (!sockets) return all ? { ports: null } : { taskId, ports: null }
  const rows: PortRow[] = []
  for (const s of sockets) {
    const owners = owningTaskIds(tasks, s.cwd)
    if (all) rows.push({ ...s, url: urlOf(s.host, s.port), taskId: owners[0] ?? null })
    else if (taskId !== undefined && owners.includes(taskId)) rows.push({ ...s, url: urlOf(s.host, s.port) })
  }
  return all ? { ports: rows } : { taskId, ports: rows }
}

export const PORTS_VERB: VerbSpec = {
  name: "ports",
  brief: "List the TCP ports a task's processes listen on.",
  group: "read",
  summary:
    "List the TCP ports a task's processes listen on (a dev server, a preview, a debugger), on this machine. A listener belongs to the task whose checkout holds its process's cwd. Returns { taskId, ports: [{ port, host, url, pid, command, cwd }] }; --all lists every listener with its owning `taskId` (null = no task). `ports: null` = the scan could not run, which says nothing about what is listening.",
  flags: [
    F.taskId(false),
    { name: "all", type: "bool", description: "Every listener on this machine, each tagged with its owning task." },
  ],
  handler: handlePorts,
}

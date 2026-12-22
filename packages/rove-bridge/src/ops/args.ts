import { transcriptOrigin } from "@sma1lboy/rove-core/client/daemon-session.ts"
import type { TranscriptOrigin } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { BridgeError } from "../transport/protocol.ts"
import type { Args, BridgeApi } from "./types.ts"

export function flag(name: string, value: string | number): string {
  return `--${name}=${value}`
}

export function oneOf<const T extends string>(args: Args, name: string, values: readonly T[]): T {
  const v = args[name]
  if (typeof v !== "string" || !(values as readonly string[]).includes(v)) {
    throw new BridgeError("BAD_ARGS", `${name} must be one of ${values.join("|")}`)
  }
  return v as T
}

export function optOneOf<const T extends string>(args: Args, name: string, values: readonly T[]): T | undefined {
  const v = args[name]
  if (v === undefined || v === null || v === "") return undefined
  return oneOf(args, name, values)
}

export function bool(args: Args, name: string): boolean {
  const v = args[name]
  if (typeof v !== "boolean") throw new BridgeError("BAD_ARGS", `${name} must be a boolean`)
  return v
}

export function text(args: Args, name: string, max: number): string {
  const v = args[name]
  if (typeof v !== "string" || v.trim().length === 0)
    throw new BridgeError("BAD_ARGS", `${name} must be non-empty text`)
  if (v.length > max) throw new BridgeError("BAD_ARGS", `${name} is longer than ${max} characters`)
  return v
}

export function optText(args: Args, name: string, max: number): string | undefined {
  const v = args[name]
  if (v === undefined || v === null || v === "") return undefined
  return text(args, name, max)
}

export function sendReason(reason: unknown): string | undefined {
  if (reason === undefined || reason === null || reason === "") return undefined
  return typeof reason === "string" ? reason : JSON.stringify(reason)
}

export function taskId(args: Args, name = "taskId"): string {
  const v = args[name]
  if (typeof v !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v))
    throw new BridgeError("BAD_ARGS", `${name} is not a task id`)
  return v
}

export function tabId(args: Args, name = "tabId"): string {
  const v = args[name]
  if (typeof v !== "string" || !/^tab-\d{1,6}$/.test(v)) throw new BridgeError("BAD_ARGS", `${name} is not a tab id`)
  return v
}

export function readTabId(args: Args, name = "tab"): string {
  const v = args[name]
  return typeof v === "string" && /^grp-[0-9a-f-]{36}$/.test(v) ? v : tabId(args, name)
}

export function isAbsPath(v: string, platform: string = process.platform): boolean {
  return v.startsWith("/") || (platform === "win32" && /^(?:[A-Za-z]:[\\/]|\\\\[^\\/])/.test(v))
}

export function absPath(args: Args, name: string): string {
  const v = args[name]
  if (typeof v !== "string" || !isAbsPath(v) || v.includes("\0")) {
    throw new BridgeError("BAD_ARGS", `${name} must be an absolute path`)
  }
  return v
}

export function optShellLine(args: Args, name: string): string | undefined {
  const line = optText(args, name, 2000)?.trim()
  if (!line) return undefined
  if ([...line].some((ch) => ch < " " || ch === "\x7f")) throw new BridgeError("BAD_ARGS", `${name} must be one line`)
  return line
}

export const taskOrigin = (api: Pick<BridgeApi, "rpc">, task: SerializedTask): TranscriptOrigin =>
  transcriptOrigin({ request: api.rpc.bind(api) }, task)

export async function codeWorktree<T extends { readonly worktreePath?: string | null }>(
  api: BridgeApi,
  id: string,
): Promise<{ readonly task: T; readonly worktree: string; readonly away: boolean }> {
  const code = api.codeOf?.(id)
  if (!code) return { ...(await taskWorktree<T>(api, id)), away: api.machineOf?.(id) !== undefined }
  const { task } = await api.verb<{ task: T }>("get-task", [flag("task-id", code.taskId)], code.machine)
  if (!task.worktreePath) throw new BridgeError("NO_WORKTREE", `task ${id} has no worktree yet`)
  return { task, worktree: task.worktreePath, away: true }
}

export async function taskWorktree<T extends { readonly worktreePath?: string | null }>(
  api: Pick<BridgeApi, "verb"> & Partial<Pick<BridgeApi, "rpc" | "localTask" | "machineOf">>,
  id: string,
): Promise<{ readonly task: T; readonly worktree: string }> {
  let task: T | undefined
  if (api.localTask && api.machineOf?.(id) === undefined) {
    const cached = api.localTask(id)
    if (cached) task = cached as unknown as T
    else if (api.rpc) task = (await api.rpc<{ readonly task: T }>("task.get", { taskId: id })).task
  }
  if (!task) {
    const res = await api.verb<{ readonly task: T }>("get-task", [flag("task-id", id)])
    task = res.task
  }
  const worktree = task.worktreePath
  if (!worktree) throw new BridgeError("NO_WORKTREE", `task ${id} has no worktree yet`)
  return { task, worktree }
}

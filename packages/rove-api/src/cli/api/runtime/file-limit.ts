import { dirname, isAbsolute } from "node:path"
import { type ExecHost, LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { realOn } from "@sma1lboy/rove-core/worktree/file-on.ts"
import { filePath, folderPath } from "@sma1lboy/rove-core/worktree/folder.ts"
import {
  type ApiParams,
  INSIDE_WORKTREE,
  type SerializedTask,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { ApiError, type VerbContext, type VerbSpec } from "../verbs/types.ts"

export function limitFiles(verb: VerbSpec, params: ApiParams, limit: string): ApiParams {
  const named = verb.flags.some((flag) => flag.file && params[flag.name] !== undefined)
  return named ? { ...params, [INSIDE_WORKTREE]: limit } : params
}

export function takeFileLimit(params: ApiParams): { readonly params: ApiParams; readonly limit?: string } {
  const { [INSIDE_WORKTREE]: limit, ...rest } = params
  return limit === undefined ? { params } : { params: rest, limit: String(limit) }
}

async function realOrParent(exec: ExecHost, path: string): Promise<string> {
  const real = await realOn(exec, path)
  if (real !== null) return real
  const parent = dirname(path)
  return parent === path ? path : realOrParent(exec, parent)
}

export type ResolvedFiles = ReadonlyMap<string, string | null>

export async function refuseFilesOutside(ctx: VerbContext, worktree: string): Promise<ResolvedFiles> {
  const limit = ctx.caller.insideWorktree
  const resolved = new Map<string, string | null>()
  if (limit === undefined) return resolved
  const exec = execHostForWorktreePath(worktree)
  const named = ctx.args.files(true).map((file) => ({ file, path: filePath(worktree, file) }))
  for (const file of ctx.args.files("folder")) named.push({ file, path: await folderPath(exec, worktree, file) })
  for (const { file, path } of named) {
    const found = await inside(exec, worktree, path)
    if (!found) throw refused(`${file} is outside the task's worktree`, limit)
    resolved.set(file, found.real)
  }
  return resolved
}

export async function refusePathOutside(worktree: string, path: string, limit: string): Promise<void> {
  if (!(await holds(new LocalExecHost(), worktree, path)))
    throw refused(`${path} is outside the task's worktree`, limit)
}

export async function refuseSentFilesOutside(ctx: VerbContext): Promise<void> {
  const limit = ctx.caller.insideWorktree
  if (limit === undefined) return
  const files = ctx.args.files("sent")
  if (files.length === 0) return
  const taskId = ctx.args.targetTask()
  const worktree = taskId
    ? (await daemonOf(ctx).request<{ task: SerializedTask }>("task.get", { taskId })).task.worktreePath
    : undefined
  const here = new LocalExecHost()
  for (const file of files) {
    if (!worktree) throw refused(`${file} cannot be read: this call names no task whose worktree holds it`, limit)
    if (!(await holds(here, worktree, expandTilde(file))))
      throw refused(`${file} is outside the task's worktree`, limit)
  }
}

export function refuseCommands(ctx: VerbContext, verb: VerbSpec): void {
  const limit = ctx.caller.insideWorktree
  const command = limit === undefined ? undefined : verb.flags.find((f) => f.runs && ctx.args.present(f.name))
  if (limit === undefined || !command) return
  const who = limit.slice(limit.indexOf(":") + 1)
  throw new ApiError(
    `${verb.name} --${command.name} can run a command, and ${who} denies terminals to other machines`,
    "INBOUND_DENIED",
    {
      hint: `on ${who}: rove machine inbound allow terminals`,
    },
  )
}

const holds = async (...at: Parameters<typeof inside>): Promise<boolean> => (await inside(...at)) !== null

async function inside(
  exec: ExecHost,
  worktree: string,
  path: string,
): Promise<{ readonly real: string | null } | null> {
  if (path.includes("\0") || !isAbsolute(path) || path.split(/[\\/]/).includes("..")) return null
  try {
    const root = isAbsolute(worktree) ? await realOn(exec, worktree) : null
    if (root === null) return null
    const real = await realOn(exec, path)
    return pathWithin(root, real ?? (await realOrParent(exec, dirname(path)))) === null ? null : { real }
  } catch {
    return null
  }
}

function refused(why: string, limit: string): ApiError {
  const colon = limit.indexOf(":")
  const by = limit.slice(0, colon)
  const who = limit.slice(colon + 1)
  if (by === "mcp") {
    return new ApiError(`${why}, and a ${who} MCP client can only use files inside one`, "MCP_FORBIDDEN", {
      hint: "to let MCP clients read any file, switch the server to full mode: rove mcp enable --mode full",
    })
  }
  return new ApiError(
    `${why}, and ${who} denies terminals to other machines, so they can only use files inside one`,
    "INBOUND_DENIED",
    { hint: `on ${who}: rove machine inbound allow terminals` },
  )
}

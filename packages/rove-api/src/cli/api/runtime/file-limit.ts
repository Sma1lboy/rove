import { realpath } from "node:fs/promises"
import { dirname, isAbsolute, resolve } from "node:path"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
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

async function realOrParent(path: string): Promise<string> {
  try {
    return await realpath(path)
  } catch {
    const parent = dirname(path)
    return parent === path ? path : realOrParent(parent)
  }
}

export async function refuseFilesOutside(ctx: VerbContext, worktree: string): Promise<void> {
  const limit = ctx.caller.insideWorktree
  if (limit === undefined) return
  for (const file of ctx.args.files(true)) {
    if (!(await holds(worktree, resolve(worktree, file))))
      throw refused(`${file} is outside the task's worktree`, limit)
  }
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
  for (const file of files) {
    if (!worktree) throw refused(`${file} cannot be read: this call names no task whose worktree holds it`, limit)
    const path = expandTilde(file)
    if (!(await holds(worktree, path)) || !(await holds(worktree, resolve(path))))
      throw refused(`${file} is outside the task's worktree`, limit)
  }
}

async function holds(worktree: string, path: string): Promise<boolean> {
  if (path.includes("\0") || !isAbsolute(path)) return false
  return pathWithin(await realOrParent(worktree), await realOrParent(path)) !== null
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

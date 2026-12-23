import { realpath } from "node:fs/promises"
import { dirname, isAbsolute, resolve } from "node:path"
import { type ExecHost, LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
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

async function realOn(exec: ExecHost, path: string): Promise<string | null> {
  if (exec.isRemote) {
    const { exitCode, stdout } = await exec.run(["realpath", path])
    if (exitCode === 1) return null
    if (exitCode !== 0) throw new Error(`cannot resolve ${path}`)
    return stdout.trim()
  }
  return realpath(path).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT" || err.code === "ENOTDIR") return null
    throw err
  })
}

async function realOrParent(exec: ExecHost, path: string): Promise<string> {
  const real = await realOn(exec, path)
  if (real !== null) return real
  const parent = dirname(path)
  return parent === path ? path : realOrParent(exec, parent)
}

export async function refuseFilesOutside(ctx: VerbContext, worktree: string): Promise<void> {
  const limit = ctx.caller.insideWorktree
  if (limit === undefined) return
  const exec = execHostForWorktreePath(worktree)
  const named = ctx.args.files(true).map((file) => ({ file, path: filePath(worktree, file) }))
  for (const file of ctx.args.files("folder")) named.push({ file, path: await folderPath(exec, worktree, file) })
  for (const { file, path } of named) {
    if (!(await holds(exec, worktree, path))) throw refused(`${file} is outside the task's worktree`, limit)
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
  const here = new LocalExecHost()
  for (const file of files) {
    if (!worktree) throw refused(`${file} cannot be read: this call names no task whose worktree holds it`, limit)
    const path = expandTilde(file)
    if (!(await holds(here, worktree, path)) || !(await holds(here, worktree, resolve(path))))
      throw refused(`${file} is outside the task's worktree`, limit)
  }
}

async function holds(exec: ExecHost, worktree: string, path: string): Promise<boolean> {
  if (path.includes("\0") || !isAbsolute(path)) return false
  try {
    const root = exec.isRemote ? await realOn(exec, worktree) : await realOrParent(exec, worktree)
    return root !== null && pathWithin(root, await realOrParent(exec, path)) !== null
  } catch {
    return false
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

import { dirname, isAbsolute, resolve } from "node:path"
import { type ExecHost, LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { realOn } from "@sma1lboy/rove-core/worktree/file-on.ts"
import { filePath, folderPath } from "@sma1lboy/rove-core/worktree/folder.ts"
import { readInside } from "@sma1lboy/rove-core/worktree/limited/read-inside.ts"
import {
  type ApiParams,
  INSIDE_WORKTREE,
  type SerializedTask,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { OutsideError, enter } from "@sma1lboy/rove-daemon/daemon/infra/held-folder.ts"
import { pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { ApiError, type FlagSpec, type VerbContext, type VerbSpec } from "../verbs/types.ts"

export function limitFiles(verb: VerbSpec, params: ApiParams, limit: string): ApiParams {
  const limits = (file: FlagSpec["file"]) => file && (file !== "project" || limit === "mcp:readonly")
  const reads = verb.readsWorktree || verb.flags.some((flag) => limits(flag.file) && params[flag.name] !== undefined)
  return reads ? { ...params, [INSIDE_WORKTREE]: limit } : params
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

const SENT_MAX_BYTES = 64 * 1024 * 1024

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
  const found = await inside(new LocalExecHost(), worktree, path)
  if (!found) throw refused(`${path} is outside the task's worktree`, limit)
  try {
    enter(worktree, found.real ?? path).close()
  } catch (err) {
    if (err instanceof OutsideError) throw refused(err.message, limit)
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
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
    const found = await inside(here, worktree, expandTilde(file))
    if (!found) throw refused(`${file} is outside the task's worktree`, limit)
    if (found.real === null) throw new ApiError(`${file} does not exist`, "BAD_FLAG")
    const range = { wholeUpTo: SENT_MAX_BYTES }
    const { size, bytes } = await within(limit, () => readInside(here, worktree, found.real as string, file, range))
    if (size > SENT_MAX_BYTES) throw new ApiError(`${file} is over ${SENT_MAX_BYTES} bytes`, "BAD_FLAG")
    ctx.args.sent.set(resolve(expandTilde(file)), bytes.toString("utf8"))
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

export async function within<T>(limit: string | undefined, work: () => T | Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (err) {
    if (limit !== undefined && err instanceof OutsideError) throw refused(err.message, limit)
    throw err
  }
}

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

export function refused(
  why: string,
  limit: string,
  only = "use files inside one",
  allow = "read any file, switch the server to full mode: rove mcp enable --mode full",
): ApiError {
  const colon = limit.indexOf(":")
  const by = limit.slice(0, colon)
  const who = limit.slice(colon + 1)
  if (by === "mcp") {
    return new ApiError(`${why}, and a ${who} MCP client can only ${only}`, "MCP_FORBIDDEN", {
      hint: `to let MCP clients ${allow}`,
    })
  }
  return new ApiError(
    `${why}, and ${who} denies terminals to other machines, so they can only ${only}`,
    "INBOUND_DENIED",
    { hint: `on ${who}: rove machine inbound allow terminals` },
  )
}

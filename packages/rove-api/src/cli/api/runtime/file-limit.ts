import { realpath } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { type ApiParams, INSIDE_WORKTREE } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"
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
  const root = await realOrParent(worktree)
  for (const file of ctx.args.files()) {
    if (file.includes("\0") || pathWithin(root, await realOrParent(resolve(worktree, file))) === null)
      throw outside(file, limit)
  }
}

function outside(file: string, limit: string): ApiError {
  const colon = limit.indexOf(":")
  const by = limit.slice(0, colon)
  const who = limit.slice(colon + 1)
  if (by === "mcp") {
    return new ApiError(
      `${file} is outside the task's worktree, and a ${who} MCP client can only read files inside it`,
      "MCP_FORBIDDEN",
      { hint: "to let MCP clients read any file, switch the server to full mode: rove mcp enable --mode full" },
    )
  }
  return new ApiError(
    `${file} is outside the task's worktree, and ${who} denies terminals to other machines, so they can only read files inside it`,
    "INBOUND_DENIED",
    { hint: `on ${who}: rove machine inbound allow terminals` },
  )
}

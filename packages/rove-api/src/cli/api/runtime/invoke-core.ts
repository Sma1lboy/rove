import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { REPO_HAS_NO_COMMITS_CODE, REPO_HAS_NO_COMMITS_HINT } from "@sma1lboy/rove-core/orchestrator/errors.ts"
import {
  type ApiEnvelope,
  type ApiErrorBody,
  type ApiParams,
  ROVE_API_VERSION,
  type SerializedTask,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { REPEAT_SEP, VerbArgs } from "../verbs/flags.ts"
import {
  type ApiCaller,
  ApiError,
  type ApiRuntime,
  type FlagSpec,
  type Flags,
  type VerbSpec,
  cliCaller,
  requireVerbInstalled,
  splitDaemonCode,
} from "../verbs/types.ts"
import { refuseCommands, refuseSentFilesOutside } from "./file-limit.ts"
import { lazyApiRuntime } from "./runtime-lazy.ts"

export type VerbInput = { readonly argv: readonly string[] } | { readonly params: ApiParams }

export interface VerbDeps {
  readonly client: DaemonRpc | null
  readonly runtime?: ApiRuntime
  readonly caller?: ApiCaller
  readonly once?: string
  readonly signal?: AbortSignal
  readonly progress?: (batch: unknown) => void | Promise<void>
}

export const DAEMON_UNREACHABLE_MESSAGE =
  "the rove daemon is not answering (restarting or stopped); nothing was changed, try again in a moment"

export function isDaemonUnreachable(err: unknown): boolean {
  if (!err || typeof err !== "object" || !("code" in err)) return false
  if (err.code === "DAEMON_UNREACHABLE") return true
  return "syscall" in err && err.syscall === "connect" && (err.code === "ENOENT" || err.code === "ECONNREFUSED")
}

export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err
  if (isDaemonUnreachable(err)) return new ApiError(DAEMON_UNREACHABLE_MESSAGE, "DAEMON_UNREACHABLE")
  const message = errorMessage(err)
  if (/task not found/i.test(message)) {
    return new ApiError(message, "TASK_NOT_FOUND", {
      hint: "that task id does not exist (deleted or mistyped) — list live tasks and retry with a real id",
      nextCommandArgs: ["api", "list"],
    })
  }
  if (/unknown daemon request:/i.test(message)) return versionSkewError(message)
  const coded = splitDaemonCode(message)
  if (coded?.code === REPO_HAS_NO_COMMITS_CODE) {
    return new ApiError(coded.rest, coded.code, { hint: REPO_HAS_NO_COMMITS_HINT })
  }
  if (coded) return new ApiError(coded.rest, coded.code)
  return new ApiError(message, "RPC_ERROR")
}

function versionSkewError(message: string): ApiError {
  return new ApiError(message, "DAEMON_VERSION_SKEW", {
    hint: "the running daemon is a different build than this CLI, so it does not serve this verb — restart the daemon to pick up this build, then retry (if the verb is gone for good, `rove api schema` lists what this daemon actually serves)",
    nextCommandArgs: ["daemon", "restart"],
  })
}

export function reportsFailure(verb: string, result: unknown): boolean {
  const { failures, status } = (result ?? {}) as { failures?: unknown; status?: unknown }
  return (typeof failures === "number" && failures > 0) || (verb === "delete" && status === "failed")
}

export function errorBody(err: ApiError): ApiErrorBody {
  return { message: err.message, code: err.code, ...err.data }
}

export function successEnvelope(result: unknown): ApiEnvelope {
  return { apiVersion: ROVE_API_VERSION, ok: true, result }
}

export function errorEnvelope(err: unknown): ApiEnvelope {
  return { apiVersion: ROVE_API_VERSION, ok: false, error: errorBody(toApiError(err)) }
}

function flagText(name: string, spec: FlagSpec | undefined, value: ApiParams[string]): string {
  const type = spec?.type
  if (typeof value === "string") return value
  if (spec?.repeatable && Array.isArray(value) && value.every((item) => typeof item === "string")) {
    return value.join(REPEAT_SEP)
  }
  if (typeof value === "boolean" && (type === "bool" || type === undefined)) return String(value)
  if (typeof value === "number" && (type === "int" || type === "uint" || type === undefined)) return String(value)
  if (Array.isArray(value) && (type === "csv" || type === undefined)) {
    if (!value.every((item) => typeof item === "string" && !item.includes(","))) {
      throw new ApiError(`param ${name} must be a list of strings without ","`, "BAD_FLAG")
    }
    return value.join(",")
  }
  throw new ApiError(`param ${name} does not fit its ${type} flag`, "BAD_FLAG")
}

export function paramsToFlags(verb: VerbSpec, params: ApiParams): Flags {
  const flags: Flags = new Map()
  for (const [name, value] of Object.entries(params)) {
    flags.set(
      name,
      flagText(
        name,
        verb.flags.find((f) => f.name === name),
        value,
      ),
    )
  }
  return flags
}

export function booleanFlagsOf(verb: VerbSpec): ReadonlySet<string> {
  return new Set(verb.flags.filter((f) => f.type === "bool").map((f) => f.name))
}

export function repeatableFlagsOf(verb: VerbSpec): ReadonlySet<string> {
  return new Set(verb.flags.filter((f) => f.repeatable).map((f) => f.name))
}

export function knownFlagsOf(verb: VerbSpec): ReadonlySet<string> {
  return new Set(verb.flags.map((f) => f.name))
}

export async function callVerb(verb: VerbSpec, flags: Flags, deps: VerbDeps): Promise<unknown> {
  requireVerbInstalled(verb)
  const caller = deps.caller ?? cliCaller()
  try {
    const ctx = {
      args: new VerbArgs(verb, flags, caller),
      caller,
      client: deps.client,
      runtime: deps.runtime ?? lazyApiRuntime,
      ...(deps.once ? { once: deps.once } : {}),
      ...(deps.signal ? { signal: deps.signal } : {}),
      ...(deps.progress ? { progress: deps.progress } : {}),
    }
    refuseCommands(ctx, verb)
    await refuseSentFilesOutside(ctx)
    return await verb.handler(ctx)
  } catch (err) {
    throw await namingTheSession(toApiError(err), flags.get("task-id"), deps.client)
  }
}

async function namingTheSession(err: ApiError, given: string | undefined, client: DaemonRpc | null): Promise<ApiError> {
  if (err.code !== "TASK_NOT_FOUND" || !given || !client) return err
  const listed = await client
    .request<{ tasks?: readonly Pick<SerializedTask, "id" | "branch" | "title">[] }>("task.list", {
      fields: ["id", "branch", "title"],
    })
    .catch(() => null)
  const meant = (listed?.tasks ?? []).filter((row) => row.branch === given).slice(0, 3)
  if (meant.length === 0) return err
  const ids = meant.map((row) => `${row.id} ("${row.title}")`).join(", ")
  return new ApiError(err.message, err.code, {
    hint: `"${given}" is a branch name, and --task-id takes a session's id: ${ids}`,
    nextCommandArgs: ["api", "get-task", "--task-id", meant[0]?.id],
  })
}

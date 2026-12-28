import { ApiError } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { readOutputFromDaemon } from "@sma1lboy/rove-api/cli/api/tabs/read-output.ts"
import { vendorsWithTurnReader } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { searchOtherMachines } from "@sma1lboy/rove-core/engine/history/search/other-machines.ts"
import { withCursorImages } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { BridgeError, optInt } from "../../transport/protocol.ts"
import { absPath, flag, optOneOf, optText, readTabId, taskId } from "../args.ts"
import type { Args, BridgeApi, OpTable } from "../types.ts"
import { tracePerf } from "./swr-cache.ts"

const SESSION = /^[A-Za-z0-9._-]{1,128}$/
const CURSOR = /^[A-Za-z0-9._~=-]{1,1024}$/

function given(args: Args, name: string): boolean {
  const v = args[name]
  return v !== undefined && v !== null && v !== ""
}

function optCursor(args: Args): string | undefined {
  const raw = optText(args, "cursor", 1024)
  if (raw === undefined) return undefined
  if (!CURSOR.test(raw)) throw new BridgeError("BAD_ARGS", "cursor is not a read-output cursor")
  return raw
}

function optSession(args: Args): string | undefined {
  const raw = optText(args, "session", 128)
  if (raw !== undefined && !SESSION.test(raw)) throw new BridgeError("BAD_ARGS", "session is not a conversation id")
  return raw
}

function asked(args: Args): { query: string; repo?: string; limit?: number } {
  const query = optText(args, "query", 200)?.trim()
  if (!query) throw new BridgeError("BAD_ARGS", "query is required")
  const limit = optInt(args, "limit", 1, 100)
  return {
    query,
    ...(given(args, "repo") ? { repo: absPath(args, "repo") } : {}),
    ...(limit === undefined ? {} : { limit }),
  }
}

export async function readBridgeOutput<T = unknown>(
  api: BridgeApi,
  opts: {
    readonly taskId: string
    readonly tab?: string
    readonly session?: string
    readonly source?: "auto" | "history" | "terminal"
    readonly cursor?: string
    readonly limit?: number
    readonly visitor?: boolean
  },
): Promise<T> {
  const trace = process.env.ROVE_PERF_TRACE === "1"
  const t0 = trace ? performance.now() : 0
  if (api.localTask && api.machineOf?.(opts.taskId) === undefined) {
    try {
      const task = api.localTask(opts.taskId)
      const allTasks = api.localTasks?.()
      const res = (await withCursorImages(() =>
        readOutputFromDaemon(
          { request: (name, payload) => api.rpc(name as never, payload) },
          {
            taskId: opts.taskId,
            ...(task ? { task } : {}),
            ...(allTasks ? { allTasks } : {}),
            ...(opts.tab ? { tab: opts.tab } : {}),
            ...(opts.session ? { session: opts.session } : {}),
            ...(opts.source ? { source: opts.source } : {}),
            ...(opts.cursor ? { cursor: opts.cursor } : {}),
            ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
            ...(opts.visitor ? { visitor: true } : {}),
            skipLiveness: true,
          },
        ),
      )) as T
      if (trace) tracePerf("output.read", "local", t0)
      return res
    } catch (err) {
      if (err instanceof BridgeError) throw err
      if (err instanceof ApiError) throw new BridgeError(err.code, err.message, err.data)
      throw new BridgeError("RPC_ERROR", err instanceof Error ? err.message : String(err))
    }
  }
  const argv = [flag("task-id", opts.taskId)]
  if (opts.tab) argv.push(flag("tab", opts.tab))
  if (opts.session) argv.push(flag("session", opts.session))
  if (opts.visitor) argv.push(flag("source", "history"))
  else if (opts.source) argv.push(flag("source", opts.source))
  if (opts.cursor) argv.push(flag("cursor", opts.cursor))
  if (opts.limit !== undefined) argv.push(flag("limit", opts.limit))
  const res = await api.verb<T>("read-output", argv)
  if (trace) tracePerf("output.read", "verb", t0)
  return res
}

export const insightOps: OpTable = {
  "output.read": {
    kind: "read",
    destructive: false,
    wraps: "rove api read-output (structured engine history, else a labeled terminal tail)",
    run(args, { api }) {
      const id = taskId(args)
      const tab = given(args, "tab") ? readTabId(args) : undefined
      const source = optOneOf(args, "source", ["auto", "history", "terminal"] as const)
      const cursor = optCursor(args)
      const limit = optInt(args, "limit", 1, 50)
      const visitor = args.visitor === true
      return readBridgeOutput(api, { taskId: id, tab, session: optSession(args), source, cursor, limit, visitor })
    },
  },
  "repo.digest": {
    kind: "read",
    destructive: false,
    wraps: "rove api digest",
    run(args, { api }) {
      const argv = given(args, "repo") ? [flag("repo", absPath(args, "repo"))] : []
      const days = optInt(args, "sinceDays", 1, 365)
      if (days !== undefined) argv.push(flag("since-days", days))
      return api.verb("digest", argv)
    },
  },
  "turns.list": {
    kind: "read",
    destructive: false,
    wraps: "rove api agent-turns",
    async run(args, { api }) {
      const argv: string[] = []
      if (given(args, "taskId")) argv.push(flag("task-id", taskId(args)))
      if (given(args, "repo")) argv.push(flag("repo", absPath(args, "repo")))
      const days = optInt(args, "sinceDays", 1, 365)
      if (days !== undefined) argv.push(flag("since-days", days))
      const limit = optInt(args, "limit", 1, 500)
      if (limit !== undefined) argv.push(flag("limit", limit))
      const res = await api.verb<Record<string, unknown>>("agent-turns", argv)
      return { ...res, readers: vendorsWithTurnReader() }
    },
  },
  "sessions.search": {
    kind: "read",
    destructive: false,
    wraps: "rove api search (user and assistant prose in every task's engine history)",
    run(args, { api }) {
      const { query, repo, limit } = asked(args)
      const argv = [flag("query", query)]
      if (repo) argv.push(flag("repo", repo))
      if (limit !== undefined) argv.push(flag("limit", limit))
      return api.verb("search", argv)
    },
  },
  "sessions.searchElsewhere": {
    kind: "read",
    destructive: false,
    wraps: "core searchOtherMachines (the same search on every registered machine, 3 seconds each)",
    run: (args) => searchOtherMachines(asked(args)),
  },
}

import { conversationLinks } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { PER_SESSION, type SearchResult, searchTasks } from "@sma1lboy/rove-core/engine/history/session-search.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { ApiError, type VerbContext, type VerbSpec } from "../../verbs/types.ts"
import { daemonOf, repoFilter } from "../handler-helpers.ts"

const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100

async function search(ctx: VerbContext): Promise<SearchResult> {
  const query = (ctx.args.str("query") ?? "").trim()
  if (!query) throw new ApiError("search needs a non-empty --query", "MISSING_FLAG")
  const limit = Math.min(MAX_LIMIT, Math.max(1, ctx.args.int("limit") ?? DEFAULT_LIMIT))
  const daemon = daemonOf(ctx)
  const [{ tasks: all }, links] = await Promise.all([
    daemon.request<{ tasks: SerializedTask[] }>("task.list"),
    conversationLinks(daemon),
  ])
  const repoFlag = ctx.args.str("repo")
  let tasks = all
  if (repoFlag) {
    const filter = await repoFilter(
      ctx.runtime,
      ctx.args.requireRepo("repo"),
      all.map((t) => t.repo),
    )
    tasks = all.filter((t) => filter.matches(t.repo))
  }
  return searchTasks(tasks, query, limit, { links })
}

export const SEARCH_VERB: VerbSpec = {
  name: "search",
  brief: "Search every task's engine conversations, earlier ones and closed tabs too.",
  group: "read",
  summary:
    "Search every task's engine conversations (user and assistant prose, not tool output), including earlier conversations and closed tabs. A message matches when it holds every word of the query, in any order; messages with the exact phrase come first, then newest first. Returns {query, matches:[{taskId, title, tabId?, sessionId?, role, at, snippet}], skipped:[{taskId, reason}], truncated}; reason is other-machine or engine-unsupported (an engine with no history reader). A match with sessionId is in an earlier conversation: read it with `read-output --session`.",
  flags: [
    {
      name: "query",
      type: "string",
      required: true,
      placeholder: "TEXT",
      description: "Words to find, case-insensitive, in any order.",
    },
    {
      name: "repo",
      type: "string",
      required: false,
      placeholder: "PATH",
      description: "Only this repo's tasks. Relative paths resolve against $PWD.",
    },
    {
      name: "limit",
      type: "int",
      default: String(DEFAULT_LIMIT),
      placeholder: "N",
      description: `Stop after N matches (max ${MAX_LIMIT}); at most ${PER_SESSION} per conversation.`,
    },
  ],
  handler: search,
}

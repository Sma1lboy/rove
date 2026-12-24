import { conversationLinks } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { searchOtherMachines } from "@sma1lboy/rove-core/engine/history/search/other-machines.ts"
import { PER_SESSION, type SearchResult, searchTasks } from "@sma1lboy/rove-core/engine/history/session-search.ts"
import { type NotSearched, withOtherMachines } from "@sma1lboy/rove-core/lib/pure/display/search-merge.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { ApiError, type VerbContext, type VerbSpec } from "../../verbs/types.ts"
import { daemonOf, repoFilter } from "../handler-helpers.ts"

const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100

async function search(ctx: VerbContext): Promise<SearchResult & { readonly notSearched?: readonly NotSearched[] }> {
  const query = (ctx.args.str("query") ?? "").trim()
  if (!query) throw new ApiError("search needs a non-empty --query", "MISSING_FLAG")
  const limit = Math.min(MAX_LIMIT, Math.max(1, ctx.args.int("limit") ?? DEFAULT_LIMIT))
  const daemon = daemonOf(ctx)
  const repo = ctx.args.str("repo") ? ctx.args.requireRepo("repo") : undefined
  const elsewhere = ctx.caller.cli ? searchOtherMachines({ query, limit, ...(repo ? { repo } : {}) }) : null
  const [{ tasks: all }, links] = await Promise.all([
    daemon.request<{ tasks: SerializedTask[] }>("task.list"),
    conversationLinks(daemon),
  ])
  let tasks = all
  if (repo) {
    const filter = await repoFilter(
      ctx.runtime,
      repo,
      all.map((t) => t.repo),
    )
    tasks = all.filter((t) => filter.matches(t.repo))
  }
  const here = await searchTasks(tasks, query, limit, { links })
  return elsewhere ? withOtherMachines(query, here, await elsewhere, limit) : here
}

export const SEARCH_VERB: VerbSpec = {
  name: "search",
  brief: "Search every task's engine conversations, on other machines too.",
  group: "read",
  summary:
    "Search every task's engine conversations (user and assistant prose, not tool output), including earlier conversations and closed tabs. A message matches when it holds every word of the query, in any order; messages with the exact phrase come first, then newest first. Registered machines are searched at the same time, each given 3 seconds. Returns {query, matches:[{taskId, title, tabId?, sessionId?, machine?, role, at, snippet}], skipped:[{taskId, reason}], truncated, notSearched:[{machine, reason}]}; notSearched names a machine whose sessions were not searched, reason no-answer or too-old; a skipped reason is other-machine or engine-unsupported (an engine with no history reader). A match with sessionId is in an earlier conversation: read it with `read-output --session`.",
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

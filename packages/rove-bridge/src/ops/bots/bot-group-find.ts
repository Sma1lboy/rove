import { SEARCH_QUERY, searchGroup, turnsAround } from "@sma1lboy/rove-core/bots/group-search.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { text } from "../args.ts"
import type { Args, OpTable } from "../types.ts"
import { ref } from "./bot-groups.ts"

function seq(args: Args, key: string): number | undefined {
  const n = args[key]
  if (n === undefined || n === null) return undefined
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n <= 0) throw new BridgeError("BAD_ARGS", key)
  return n
}

function known<T>(run: () => T): T {
  try {
    return run()
  } catch (err) {
    throw new BridgeError("NOT_FOUND", err instanceof Error ? err.message : String(err))
  }
}

export const findOps: OpTable = {
  "bots.groupSearch": {
    kind: "read",
    destructive: false,
    wraps:
      "searchGroup: this one group's own messages and finished replies that contain every word, newest first, read from its turn files for a bounded time; `next` says the scan stopped early and where to go on from",
    async run(args) {
      const id = text(args, "id", 36)
      const query = text(args, "q", SEARCH_QUERY)
      return known(() => searchGroup(id, query, seq(args, "before")))
    },
  },
  "bots.groupAround": {
    kind: "read",
    destructive: false,
    wraps:
      "turnsAround: the main-conversation turns around one message of a group, or the thread it belongs to; `before` and `after` page from there",
    async run(args) {
      const id = text(args, "id", 36)
      const before = seq(args, "before")
      const after = seq(args, "after")
      const at = before ? { before } : after ? { after } : { ref: ref(args, "ref") ?? "" }
      const found = known(() => turnsAround(id, at))
      if (!found) throw new BridgeError("NOT_FOUND", "Message not found")
      return found
    },
  },
}

import path from "node:path"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import { type JsonlUsageLog, type UsageEntry, finite } from "../../../usage-stats/types.ts"
import { userHome, vendorConfigHome, xdgConfigHome } from "../../core/vendor-home.ts"
import { listProfilesForVendor } from "../../routing/profiles.ts"
import { encodeCwd } from "./history.ts"

export function parseClaudeUsageLine(line: string): UsageEntry | null {
  const record: unknown = JSON.parse(line)
  if (!isObject(record) || record.type !== "assistant" || !isObject(record.message)) return null
  const message = record.message
  const usage = message.usage
  if (!isObject(usage) || message.model === "<synthetic>") return null
  const at = typeof record.timestamp === "string" ? Date.parse(record.timestamp) : Number.NaN
  if (!Number.isFinite(at)) return null
  const id = typeof message.id === "string" ? message.id : ""
  const requestId = typeof record.requestId === "string" ? record.requestId : ""
  const write = finite(usage.cache_creation_input_tokens)
  const split = isObject(usage.cache_creation) ? usage.cache_creation : {}
  return {
    at,
    model: typeof message.model === "string" && message.model ? message.model : "unknown",
    input: finite(usage.input_tokens),
    output: finite(usage.output_tokens),
    cacheRead: finite(usage.cache_read_input_tokens),
    cacheWrite: write,
    cacheWrite1h: Math.min(write, finite(split.ephemeral_1h_input_tokens)),
    ...(id || requestId ? { key: `${id}:${requestId}` } : {}),
  }
}

export const claudeUsageLog: JsonlUsageLog = {
  kind: "jsonl",
  needles: ['"usage"'],
  roots: () => [
    path.join(vendorConfigHome("claude"), "projects"),
    path.join(xdgConfigHome(userHome()), "claude", "projects"),
    ...listProfilesForVendor("claude").flatMap((profile) => (profile.dir ? [path.join(profile.dir, "projects")] : [])),
  ],
  folderOf: encodeCwd,
  parse: (line) => parseClaudeUsageLine(line),
}

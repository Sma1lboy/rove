import path from "node:path"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import { type JsonlUsageLog, type UsageEntry, finite } from "../../../usage-stats/types.ts"
import { type AgentDirVendor, vendorAgentDir } from "../../core/vendor-home.ts"

export function parsePiUsageLine(line: string): UsageEntry | null {
  const record: unknown = JSON.parse(line)
  if (!isObject(record) || record.type !== "message" || !isObject(record.message)) return null
  const message = record.message
  if (message.role !== "assistant" || !isObject(message.usage)) return null
  const usage = message.usage
  const at =
    typeof record.timestamp === "string"
      ? Date.parse(record.timestamp)
      : typeof message.timestamp === "number"
        ? message.timestamp
        : Number.NaN
  if (!Number.isFinite(at)) return null
  return {
    at,
    model: typeof message.model === "string" && message.model ? message.model : "unknown",
    input: finite(usage.input ?? usage.input_tokens),
    output: finite(usage.output ?? usage.output_tokens),
    cacheRead: finite(usage.cacheRead ?? usage.cache_read_input_tokens),
    cacheWrite: finite(usage.cacheWrite ?? usage.cache_creation_input_tokens),
    ...(typeof record.id === "string" && record.id ? { key: record.id } : {}),
  }
}

export function piUsageLog(vendor: AgentDirVendor): JsonlUsageLog {
  return {
    kind: "jsonl",
    needles: ['"usage"'],
    roots: () => [path.join(vendorAgentDir(vendor), "sessions")],
    parse: (line) => parsePiUsageLine(line),
  }
}

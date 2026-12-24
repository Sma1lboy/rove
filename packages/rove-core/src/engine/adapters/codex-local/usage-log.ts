import path from "node:path"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import { type JsonlUsageLog, type ParseState, type UsageEntry, finite } from "../../../usage-stats/types.ts"
import { vendorConfigHome } from "../../core/vendor-home.ts"
import { listProfilesForVendor } from "../../routing/profiles.ts"

type Counts = readonly [input: number, cached: number, written: number, output: number]

function counts(v: unknown): Counts | null {
  if (!isObject(v)) return null
  return [
    finite(v.input_tokens),
    finite(v.cached_input_tokens),
    finite(v.cache_write_input_tokens),
    finite(v.output_tokens),
  ]
}

const same = (a: Counts, b: unknown) => Array.isArray(b) && a.every((n, i) => n === b[i])

export function parseCodexUsageLine(line: string, state: ParseState): UsageEntry | null {
  const record: unknown = JSON.parse(line)
  if (!isObject(record) || !isObject(record.payload)) return null
  const payload = record.payload
  if (record.type === "turn_context") {
    if (typeof payload.model === "string" && payload.model) state.model = payload.model
    return null
  }
  if (record.type !== "event_msg" || payload.type !== "token_count" || !isObject(payload.info)) return null
  const at = typeof record.timestamp === "string" ? Date.parse(record.timestamp) : Number.NaN
  if (!Number.isFinite(at)) return null
  const total = counts(payload.info.total_token_usage)
  if (total && same(total, state.total)) return null
  const before = Array.isArray(state.total) ? (state.total as unknown as Counts) : null
  if (total) state.total = [...total]
  const last =
    counts(payload.info.last_token_usage) ??
    (total ? (total.map((n, i) => Math.max(0, n - (before?.[i] ?? 0))) as unknown as Counts) : null)
  if (!last) return null
  const [input, cached, written, output] = last
  return {
    at,
    model: typeof state.model === "string" ? state.model : "unknown",
    input: Math.max(0, input - cached - written),
    output,
    cacheRead: Math.min(cached, input),
    cacheWrite: Math.min(written, Math.max(0, input - cached)),
    key: `${record.timestamp}:${(total ?? last).join(",")}`,
  }
}

export const codexUsageLog: JsonlUsageLog = {
  kind: "jsonl",
  needles: ["token_count", "turn_context"],
  roots: () =>
    [vendorConfigHome("codex"), ...listProfilesForVendor("codex").flatMap((p) => (p.dir ? [p.dir] : []))].flatMap(
      (home) => [path.join(home, "sessions"), path.join(home, "archived_sessions")],
    ),
  parse: parseCodexUsageLine,
}

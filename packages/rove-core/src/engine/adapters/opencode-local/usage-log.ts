import { readdir } from "node:fs/promises"
import path from "node:path"
import { type QueryUsageLog, type UsageEntry, finite } from "../../../usage-stats/types.ts"
import { xdgDataHome } from "../../core/vendor-home.ts"
import { querySqlite } from "../../history/sqlite-readonly.ts"

const DB_FILE = /^opencode(-[\w.-]+)?\.db$/

const SQL = `select id, created, model, input, output, reasoning, cacheRead, cacheWrite, cost from (
  select id, time_created as created,
    json_extract(d, '$.role') as role,
    json_extract(d, '$.modelID') as model,
    json_extract(d, '$.tokens.input') as input,
    json_extract(d, '$.tokens.output') as output,
    json_extract(d, '$.tokens.reasoning') as reasoning,
    json_extract(d, '$.tokens.cache.read') as cacheRead,
    json_extract(d, '$.tokens.cache.write') as cacheWrite,
    json_extract(d, '$.cost') as cost
  from (select id, time_created, case when json_valid(data) then data end as d from message where time_created >= ?)
) where role = 'assistant'`

interface Row {
  readonly id: string
  readonly created: number
  readonly model: unknown
  readonly input: unknown
  readonly output: unknown
  readonly reasoning: unknown
  readonly cacheRead: unknown
  readonly cacheWrite: unknown
  readonly cost: unknown
}

export function opencodeUsageEntry(
  id: string,
  at: number,
  model: unknown,
  t: { input?: unknown; output?: unknown; reasoning?: unknown; cacheRead?: unknown; cacheWrite?: unknown },
  cost: unknown,
): UsageEntry {
  const recorded = finite(cost)
  return {
    at,
    model: typeof model === "string" && model ? model : "unknown",
    input: finite(t.input),
    output: finite(t.output) + finite(t.reasoning),
    cacheRead: finite(t.cacheRead),
    cacheWrite: finite(t.cacheWrite),
    key: id,
    ...(recorded > 0 ? { cost: recorded } : {}),
  }
}

export const opencodeUsageLog: QueryUsageLog = {
  kind: "query",
  async read(since) {
    const root = path.join(xdgDataHome(), "opencode")
    const out: UsageEntry[] = []
    let names: string[] = []
    try {
      names = await readdir(root)
    } catch {}
    for (const name of names.filter((n) => DB_FILE.test(n)).sort()) {
      const rows = await querySqlite<Row>(path.join(root, name), SQL, [since])
      for (const r of rows) out.push(opencodeUsageEntry(r.id, r.created, r.model, r, r.cost))
    }
    return out
  },
}

type Row = { [key: string]: unknown }

const query = new URLSearchParams(globalThis.location?.search ?? "")
const bare = query.has("bare")
const empty = query.has("empty")
const rows = (list: unknown): Row[] => (Array.isArray(list) ? (list as Row[]) : [])

export function demoNoBoard(op: string, args: Row): Row | null {
  if ((bare || empty) && (op === "repos.list" || op === "issue.repos")) return { repos: [] }
  if (empty && op === "issue.list") return { repoRoot: String(args.repo), nextId: 1, issues: [] }
  return null
}

export function demoNoWorkspace(payload: Row): Row {
  if (!bare) return payload
  const bot = (row: Row) => row.connector === "bot"
  const tasks = rows(payload.tasks).filter(bot)
  const ids = new Set(tasks.map((row) => row.id))
  const kept = (row: Row) => ids.has(row.taskId)
  return {
    ...payload,
    tasks,
    archived: rows(payload.archived).filter(bot),
    attention: rows(payload.attention).filter(kept),
    gates: rows(payload.gates).filter(kept),
  }
}

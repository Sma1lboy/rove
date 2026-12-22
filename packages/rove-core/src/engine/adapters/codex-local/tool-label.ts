type Json = Record<string, unknown>

export function toolOf(item: Json): string | null {
  if (item.type === "commandExecution") return `Bash ${String(item.command ?? "").slice(0, 160)}`
  if (item.type === "fileChange") {
    const paths = Array.isArray(item.changes) ? (item.changes as { path?: string }[]).map((c) => c.path) : []
    return `Edit ${paths.filter(Boolean).join(", ")}`.trim()
  }
  if (item.type === "mcpToolCall") return `${String(item.server)}.${String(item.tool)}`
  if (item.type === "webSearch") return `WebSearch ${String(item.query ?? "")}`.trim()
  return null
}

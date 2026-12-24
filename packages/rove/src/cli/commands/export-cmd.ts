import { displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { DEFAULT_TASK_VENDOR } from "@sma1lboy/rove-core/types/task.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

type ExportFormat = "json" | "csv" | "table"

export const EXPORT_USAGE = [
  `Usage: ${CLI_NAME} export [--json | --csv | --format <json|csv|table>]`,
  "",
  "Print the task list (from ~/.rove/tasks.json) to stdout. Read-only and",
  "daemon-free — works with the Rove daemon down.",
  "",
  "Options:",
  "  --json                  JSON array of tasks (default)",
  "  --csv                   CSV with a header row",
  "  --format <fmt>          One of: json, csv, table",
  "  -h, --help              Print this help",
  "",
].join("\n")

const COLUMNS = ["id", "title", "status", "vendor", "branch", "repo", "worktreePath"] as const
type Column = (typeof COLUMNS)[number]

function toRow(task: Task): Record<Column, string> {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    vendor: task.vendor ?? DEFAULT_TASK_VENDOR,
    branch: task.branch,
    repo: task.repo,
    worktreePath: task.worktreePath,
  }
}

function usageError(message: string): never {
  process.stderr.write(`${CLI_NAME} export: ${message}\n\n${EXPORT_USAGE}\n`)
  process.exit(2)
}

function parseFormat(args: readonly string[]): ExportFormat {
  let format: ExportFormat = "json"
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === "--json") format = "json"
    else if (a === "--csv") format = "csv"
    else if (a === "--format") {
      const v = args[++i]
      if (v === undefined) usageError("--format requires a value (json, csv, or table)")
      format = coerceFormat(v)
    } else if (a.startsWith("--format=")) {
      format = coerceFormat(a.slice("--format=".length))
    } else {
      usageError(`unexpected argument "${a}"`)
    }
  }
  return format
}

function coerceFormat(value: string): ExportFormat {
  if (value === "json" || value === "csv" || value === "table") return value
  usageError(`unknown format "${value}" (expected json, csv, or table)`)
}

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`
  return value
}

function renderCsv(rows: readonly Record<Column, string>[]): string {
  const lines = [COLUMNS.join(",")]
  for (const row of rows) {
    lines.push(COLUMNS.map((c) => csvCell(row[c])).join(","))
  }
  return lines.join("\n")
}

function padCell(cell: string, width: number): string {
  return cell + " ".repeat(Math.max(0, width - displayWidth(cell)))
}

function renderTable(rows: readonly Record<Column, string>[]): string {
  const widths = {} as Record<Column, number>
  for (const c of COLUMNS) widths[c] = Math.max(displayWidth(c), ...rows.map((r) => displayWidth(r[c])))
  const line = (cells: Record<Column, string>) =>
    COLUMNS.map((c) => padCell(cells[c], widths[c]))
      .join("  ")
      .trimEnd()
  const header = {} as Record<Column, string>
  for (const c of COLUMNS) header[c] = c
  return [line(header), ...rows.map(line)].join("\n")
}

export function renderExport(tasks: readonly Task[], format: ExportFormat): string {
  const rows = tasks.map(toRow)
  if (format === "json") {
    return JSON.stringify(rows, null, 2)
  }
  if (format === "csv") return renderCsv(rows)
  return renderTable(rows)
}

export async function runExportSubcommand(args: readonly string[]): Promise<void> {
  if (args.includes("--help") || args.includes("-h") || args.includes("help")) {
    process.stdout.write(`${EXPORT_USAGE}\n`)
    return
  }
  const format = parseFormat(args)

  const { TaskIndexStore } = await import("@sma1lboy/rove-core/orchestrator/index/store.ts")
  const store = new TaskIndexStore()
  await store.load()
  const tasks = store.list()

  if (tasks.length === 0 && format === "table") {
    process.stdout.write("no tasks\n")
    return
  }
  process.stdout.write(`${renderExport(tasks, format)}\n`)
}

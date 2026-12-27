import type { Request } from "../transport/protocol.ts"

interface AuditSink {
  readonly log?: (line: string) => void
  readonly who: string
}

export const DESTRUCTIVE_CORE: Readonly<Record<string, true>> = {
  "task.delete": true,
  "task.land": true,
  "tab.close": true,
  "phone.forget": true,
  "pairing.decide": true,
}

export const DESTRUCTIVE_VERBS: Readonly<Record<string, true>> = {
  batch: true,
  delete: true,
  land: true,
  "remove-worktree": true,
  "tab-close": true,
  "issue-delete": true,
  "routine-delete": true,
  "note-delete": true,
}

export function logDestructiveVerb(sink: AuditSink, verb: string, params: Record<string, unknown>): void {
  const ids = ["task-id", "task-ids", "group", "tab", "id"]
    .filter((key) => typeof params[key] === "string" || typeof params[key] === "number" || Array.isArray(params[key]))
    .map((key) => `${key}=${Array.isArray(params[key]) ? params[key].join(",") : String(params[key])}`)
  audit(sink, `api.invoke ${verb}`, ids)
}

export function logDestructive(sink: AuditSink, req: Request): void {
  const ids = ["taskId", "taskIds", "tabId", "path", "device", "machine"]
    .filter((key) => typeof req.args[key] === "string" || Array.isArray(req.args[key]))
    .map((key) => `${key}=${String(req.args[key])}`)
  audit(sink, req.op, ids)
}

function audit(sink: AuditSink, what: string, ids: readonly string[]): void {
  const line = `[rove-bridge] ${new Date().toISOString()} ${what} ${ids.join(" ")}`.trimEnd()
  ;(sink.log ?? ((l: string) => console.error(l)))(`${line} ${sink.who}`)
}

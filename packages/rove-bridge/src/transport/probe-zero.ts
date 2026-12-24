import { appendFileSync, existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"

const NEXT = "/tmp/walk-zero"
const DONE = "/tmp/walk-zeroed"
const ids = new WeakMap<object, Set<number>>()
const want = () => (existsSync(NEXT) ? readFileSync(NEXT, "utf8") : "")

function used(line: string): void {
  const [times, ...rest] = line.split(" ")
  if (Number(times) > 1) writeFileSync(NEXT, `${Number(times) - 1} ${rest.join(" ")}`)
  else unlinkSync(NEXT)
  appendFileSync(DONE, `${line}\n`)
}

export function askedFor(ws: object, req: { readonly id: number; readonly op: string; readonly args: Readonly<Record<string, unknown>> }): void {
  const line = want()
  const [, kind, op, more] = line.split(" ")
  if (kind !== "op" || op !== req.op || (more === "more") !== (req.args.more === true)) return
  ids.set(ws, (ids.get(ws) ?? new Set()).add(req.id))
  used(line)
}

export function zero(ws: object, data: string | Uint8Array): boolean {
  if (typeof data !== "string") return false
  const [, id, at] = /^(?:\{"id":|~)(\d+)(?: (\d+))?/.exec(data) ?? []
  if (id && at !== "0" && ids.get(ws)?.delete(Number(id))) return true
  const line = want()
  const [, kind, name] = line.split(" ")
  if (kind !== "event" || !data.startsWith(`{"event":"${name}"`)) return false
  used(line)
  return true
}

export function noted(ws: unknown, data: string | Uint8Array, send: () => unknown): unknown {
  const log = process.env.ROVE_SEND_LOG
  if (zero(ws as object, data)) return 0
  if (!log || typeof data !== "string") return send()
  const line = ws as { getBufferedAmount?(): number }
  const before = line.getBufferedAmount?.() ?? 0
  const result = send()
  appendFileSync(log, `${JSON.stringify({ t: Date.now(), head: data.slice(0, 60), chars: data.length, result, before, after: line.getBufferedAmount?.() ?? 0 })}\n`)
  return result
}

import { appendFileSync, existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"

const NEXT = "/tmp/walk-zero"
const DONE = "/tmp/walk-zeroed"
const ids = new Set<number>()
const seen = new WeakMap<object, number>()
let conns = 0
export function mark(ws: unknown, what: string): void {
  const n = seen.get(ws as object) ?? ++conns
  seen.set(ws as object, n)
  appendFileSync("/tmp/walk-drops", `${Date.now()} BRIDGE conn ${n} ${what.replace(/\n/g, " ")}\n`)
}
const want = () => (existsSync(NEXT) ? readFileSync(NEXT, "utf8") : "")

function used(line: string): void {
  const [times, ...rest] = line.split(" ")
  if (Number(times) > 1) writeFileSync(NEXT, `${Number(times) - 1} ${rest.join(" ")}`)
  else unlinkSync(NEXT)
  appendFileSync(DONE, `${line}\n`)
}

export function askedFor(ws: unknown, req: { readonly id: number; readonly op: string; readonly args: Readonly<Record<string, unknown>> }): void {
  if (req.op === "diff.file" || req.op === "hello") mark(ws, `asked ${req.op} #${req.id} ${JSON.stringify(req.args).slice(0, 200)}`)
  const line = want()
  const [, kind, op, more] = line.split(" ")
  if (kind !== "op" || op !== req.op || (more === "more") !== (req.args.more === true)) return
  ids.add(req.id)
  mark(ws, `will drop #${req.id}`)
  used(line)
}

export function zero(data: string | Uint8Array): boolean {
  if (typeof data !== "string") return false
  const [, id, at] = /^(?:\{"id":|~)(\d+)(?: (\d+))?/.exec(data) ?? []
  if (id && at !== "0" && ids.delete(Number(id))) return true
  const line = want()
  const [, kind, name] = line.split(" ")
  if (kind !== "event" || !data.startsWith(`{"event":"${name}"`)) return false
  used(line)
  return true
}

export function noted(ws: unknown, data: string | Uint8Array, send: () => unknown): unknown {
  const log = process.env.ROVE_SEND_LOG
  if (zero(data)) {
    mark(ws, `PROBE ZERO for ${String(data).slice(0, 80)}, still to drop: ${[...ids]}`)
    return 0
  }
  if (!log || typeof data !== "string") return send()
  const line = ws as { getBufferedAmount?(): number }
  const before = line.getBufferedAmount?.() ?? 0
  const result = send()
  appendFileSync(log, `${JSON.stringify({ t: Date.now(), head: data.slice(0, 60), chars: data.length, result, before, after: line.getBufferedAmount?.() ?? 0 })}\n`)
  return result
}

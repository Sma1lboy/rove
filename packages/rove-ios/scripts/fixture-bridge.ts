import fixture from "../Sources/RoveMobile/Demo/demo-fixture.json"

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Obj = { [key: string]: Json }

const ops = fixture as Obj

function resolve(value: Json, now: number): Json {
  if (Array.isArray(value)) return value.map((v) => resolve(v, now))
  if (value === null || typeof value !== "object") return value
  const minutes = value.$ago_min ?? value.$in_min
  if (typeof minutes === "number") {
    const at = now + (value.$ago_min === undefined ? 1 : -1) * minutes * 60_000
    return value.$as === "ms" ? at : new Date(at).toISOString()
  }
  if (typeof value.$b64 === "string") return Buffer.from(value.$b64, "utf8").toString("base64")
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, now)]))
}

export function answer(op: string, args: Obj = {}, now = Date.now()): Json {
  let entry: Json = ops[op] ?? {}
  if (entry !== null && typeof entry === "object" && !Array.isArray(entry) && typeof entry.$same_as === "string") {
    entry = ops[entry.$same_as] ?? {}
  }
  if (entry !== null && typeof entry === "object" && !Array.isArray(entry) && entry.$by !== undefined) {
    const fields = Array.isArray(entry.$by) ? entry.$by : [entry.$by]
    const key = fields.map((f) => String(args[String(f)] ?? "")).join(":")
    entry = entry[key] ?? entry["*"] ?? {}
  }
  const result = resolve(entry, now)
  return op === "tasks.subscribe" || op === "tasks.list"
    ? { ...(result as Obj), tasks: [...((result as Obj).tasks as Json[]), failingChecksRow(now), laterRow(now)] }
    : result
}

function failingChecksRow(now: number): Obj {
  const pr = { number: 240, lifecycle: "open", checkState: "failing", url: "https://example.test/pull/240" }
  const at = resolve({ $ago_min: 30 }, now)
  return {
    id: "T-FAIL",
    kind: "task",
    status: "in_review",
    repo: "/work/marketing-site",
    deleting: false,
    pinned: false,
    pr,
    report: null,
    title: "Compress hero images",
    branch: "chore/hero-images",
    group: "other",
    rank: 9,
    order: 9,
    activity: null,
    engine: { id: "claude", name: "Claude" },
    changes: { added: 3, deleted: 3, ahead: 1, behind: 0 },
    createdAt: at,
    updatedAt: at,
  }
}

function laterRow(now: number): Obj {
  const at = resolve({ $ago_min: 50 }, now)
  const pr = (number: number, checkState: string, title: string) => ({
    number,
    title,
    lifecycle: "open",
    checkState,
    url: `https://example.test/docs/pull/${number}`,
  })
  return {
    id: "T-LATER",
    kind: "task",
    status: "todo",
    repo: "/work/marketing-site",
    deleting: false,
    pinned: false,
    pr: null,
    report: null,
    title: "Refresh pricing copy",
    branch: "copy/pricing",
    group: "idle",
    rank: 10,
    order: 10,
    activity: null,
    engine: { id: "claude", name: "Claude" },
    startsAt: resolve({ $in_min: 90 }, now),
    sessionPrs: [pr(31, "passing", "Pricing table"), pr(32, "pending", "FAQ wording")],
    createdAt: at,
    updatedAt: at,
  }
}

if (import.meta.main) {
  const log: { op: string; args: Obj }[] = []
  Bun.serve({
    port: 7896,
    fetch(req, server) {
      if (req.headers.get("authorization") !== "Bearer fixture") return new Response("no", { status: 401 })
      if (new URL(req.url).pathname === "/log") {
        if (req.method === "DELETE") log.length = 0
        return Response.json(log)
      }
      return server.upgrade(req) ? undefined : new Response("ws", { status: 426 })
    },
    websocket: {
      message(ws, raw) {
        const { id, op, args } = JSON.parse(String(raw))
        log.push({ op, args: args ?? {} })
        ws.send(JSON.stringify({ id, ok: true, result: answer(op, args ?? {}) }))
      },
    },
  })
  console.log("fixture bridge on :7896")
}

import { afterAll, afterEach, expect, setSystemTime, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { EngineUse } from "@sma1lboy/rove-core/usage-stats/by-session.ts"
import type { UsageRow } from "@sma1lboy/rove-core/usage-stats/ledger.ts"
import { AREA_OPS } from "../src/ops/index.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

const ENV = ["HOME", "USERPROFILE", "ROVE_HOME", "ROVE_HOME_DIR", "CLAUDE_CONFIG_DIR", "CODEX_HOME"] as const
const XDG = ["XDG_CONFIG_HOME", "XDG_DATA_HOME"] as const
const before = new Map([...ENV, ...XDG].map((name) => [name, process.env[name]]))
const homes: string[] = []

afterEach(stopServers)
afterAll(async () => {
  setSystemTime()
  for (const [name, value] of before) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  for (const home of homes) await rm(home, { recursive: true, force: true })
})

const SECRET = "secret-client"
const LIVE = "00000000-0000-4000-8000-000000000001"
const GONE = "00000000-0000-4000-8000-000000000002"
const REMOTE = { ...AUTH, "cf-connecting-ip": "203.0.113.9" }
const NOON = new Date(2026, 11, 15, 12).getTime()
const DAY = 86_400_000

const claude = (id: string, at: number, output: number, model = "claude-opus-5-5") =>
  `${JSON.stringify({
    type: "assistant",
    timestamp: new Date(at).toISOString(),
    requestId: id,
    message: { id, model, usage: { input_tokens: 10, output_tokens: output, cache_read_input_tokens: 100 } },
  })}\n`

const strings = (value: unknown): string[] =>
  typeof value === "string"
    ? [value]
    : value && typeof value === "object"
      ? Object.entries(value).flatMap(([key, inner]) => [key, ...strings(inner)])
      : []

test("a relayed usage page gets sums that match Stats, and no path, title, conversation id or raw error", async () => {
  const home = await mkdtemp(join(tmpdir(), `${SECRET}-`))
  homes.push(home)
  for (const name of [...ENV, ...XDG]) delete process.env[name]
  Object.assign(process.env, { HOME: home, USERPROFILE: home, ROVE_HOME: home, ROVE_HOME_DIR: home })
  const project = join(home, ".claude", "projects", `-w-${SECRET}`)
  await mkdir(project, { recursive: true })
  setSystemTime(NOON)
  await writeFile(
    join(project, `${LIVE}.jsonl`),
    claude("a", NOON, 5) + claude("b", NOON - 3 * DAY, 7) + claude("future", NOON + DAY, 900),
  )
  await writeFile(
    join(project, `${GONE}.jsonl`),
    claude("c", NOON, 11, "claude-unpriced") + claude("d", NOON - 10 * DAY, 13),
  )

  const turn = {
    id: "t",
    taskId: "T1",
    vendor: "claude",
    model: `claude/file:///w/${SECRET}/llama.gguf`,
    sessionId: LIVE,
    repo: `/w/${SECRET}`,
    startedAt: NOON - 60_000,
    endedAt: NOON,
    usage: { input_tokens: 10, output_tokens: 5 },
    usd: 0.5,
  }
  let broken = true
  const answer = (name: string): unknown => {
    if (broken) throw new Error(`ENOENT /w/${SECRET}/${LIVE}.jsonl`)
    return {
      "task.list": { tasks: [{ id: "T1", title: SECRET, repo: `/w/${SECRET}`, worktreePath: `/w/${SECRET}/tree` }] },
      "agentTurn.list": { turns: [turn] },
      "tabs.list": { tasks: { T1: { tabs: [{ sessionId: LIVE, title: SECRET }] } } },
      "agent-turns": { since: "x", totals: {}, turns: [turn] },
      digest: { repo: `/w/${SECRET}`, unresolvableRepos: [`/w/${SECRET}`], outcomes: { merged: 1 } },
    }[name]
  }
  const api: BridgeApi = {
    verb: async (name) => answer(name) as never,
    rpc: async (name) => answer(name) as never,
  }
  const h = start({ areaOps: AREA_OPS, api })
  const phone = await connect(h.url, REMOTE)
  const local = await connect(h.url, AUTH)
  const ops = ["usage.sessions", "usage.receipt", "usage.outcomes"]
  const private_ = [SECRET, LIVE, GONE, "/w/", home]
  const ask = async () => {
    const replies = await Promise.all(ops.map((op) => phone.call(op)))
    const sent = strings(replies).join("\n")
    for (const text of private_) expect(sent).not.toContain(text)
    return replies
  }

  const [cold, receipt, outcomes] = await ask()
  expect(cold).toMatchObject({ ok: true, result: { sessions: null, failed: true } })
  expect(receipt).toMatchObject({ ok: false, error: { code: "USAGE_UNREADABLE" } })
  expect(outcomes).toMatchObject({ ok: false, error: { code: "USAGE_UNREADABLE" } })

  broken = false
  type Sessions = Record<"today" | "week", EngineUse[]>
  const [warm, summed, ended] = await ask()
  const { sessions, ...rest } = warm?.result as { sessions: Sessions }
  expect(Object.keys(rest).sort()).toEqual(["failed", "readers", "scanning"])
  expect(summed?.result).toMatchObject({ models: [{ model: "llama.gguf", tokens: 15, turns: 1, usd: 0.5 }] })
  expect(Object.keys(summed?.result as object).sort()).toEqual(["cutoff", "days", "models", "readers"])
  expect(ended?.result).toEqual({ outcomes: { merged: 1 } })

  const stats = (await local.call("usage.stats")).result as { tokens: { rows: UsageRow[] } }
  for (const [period, since] of [
    ["today", "2026-12-15"],
    ["week", "2026-12-09"],
  ] as const) {
    const rows = stats.tokens.rows.filter((row) => row.day >= since)
    const sum = (of: (row: UsageRow) => number) => rows.reduce((n, row) => n + of(row), 0)
    const [engine] = sessions[period]
    expect(engine?.total).toMatchObject({
      tokens: sum((row) => row.input + row.output + row.cacheRead + row.cacheWrite),
      cost: sum((row) => row.cost),
      unpricedTokens: sum((row) => row.unpricedTokens),
    })
    expect(engine?.sessions.map((row) => [row.taskId, row.own.tokens])).toEqual([
      ["T1", period === "today" ? 115 : 232],
    ])
    expect(engine?.untied?.tokens).toBe(121)
  }

  broken = true
  setSystemTime(NOON + 120_000)
  await ask()
  await new Promise((resolve) => setImmediate(resolve))
  const [late] = await ask()
  expect(late).toMatchObject({ result: { sessions: { today: [{ engine: "claude" }] }, failed: true } })

  setSystemTime(NOON + DAY)
  const [nextDay] = await ask()
  expect(nextDay).toMatchObject({ result: { sessions: null, failed: true } })
})

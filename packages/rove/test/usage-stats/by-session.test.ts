import { mkdir, mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import {
  claudeUsageLog,
  parseClaudeUsageLine,
} from "@sma1lboy/rove-core/engine/adapters/claude-code-local/usage-log.ts"
import { parseCodexUsageLine } from "@sma1lboy/rove-core/engine/adapters/codex-local/usage-log.ts"
import { type SessionTask, sessionResolver, usageBySession } from "@sma1lboy/rove-core/usage-stats/by-session.ts"
import { UsageLedger } from "@sma1lboy/rove-core/usage-stats/ledger.ts"
import type { EngineUsageLog } from "@sma1lboy/rove-core/usage-stats/types.ts"
import { expect, test } from "vitest"

const NOW = new Date(2026, 11, 15, 12).getTime()
const TODAY = "2026-12-15"
const at = (day: number) => new Date(2026, 11, day, 10).toISOString()
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`

let requests = 0
const claude = (day: number, output: number) => {
  const id = `m${++requests}`
  const line = JSON.stringify({
    type: "assistant",
    timestamp: at(day),
    requestId: id,
    message: {
      id,
      model: "claude-opus-5-5",
      usage: { input_tokens: 10, output_tokens: output, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 },
    },
  })
  return `${line}\n${line}\n`
}

const codex = (day: number, input: number, cached: number, output: number) =>
  [
    { timestamp: at(day), type: "turn_context", payload: { model: "gpt-6.3-astra" } },
    {
      timestamp: at(day),
      type: "event_msg",
      payload: {
        type: "token_count",
        info: {
          total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output },
          last_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output },
        },
      },
    },
  ]
    .map((line) => `${JSON.stringify(line)}\n`)
    .join("")

const task = (id: string, extra: Partial<SessionTask> = {}): SessionTask => ({
  id,
  repo: "/w/app",
  kind: "task",
  worktreePath: `/w/trees/${id}`,
  createdAt: at(1),
  ...extra,
})

test("every logged token lands on one session, its parent, or the unmatched line", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "usage-by-session-"))
  const put = async (file: string, body: string) => {
    const full = path.join(dir, file)
    await mkdir(path.dirname(full), { recursive: true })
    await writeFile(full, body)
  }
  await put(`claude/-w-app/${uuid(1)}.jsonl`, claude(15, 5) + claude(12, 7) + claude(16, 900))
  await put(`claude/-w-app/${uuid(1)}/subagents/agent-a1.jsonl`, claude(15, 3))
  await put(`claude/-w-trees-child/${uuid(2)}.jsonl`, claude(15, 11))
  await put(`claude/-w-trees-reused/${uuid(3)}.jsonl`, claude(12, 13) + claude(15, 2))
  await put(`claude/-w-app/${uuid(4)}.jsonl`, claude(15, 17))
  await put(`claude/-home--rove-bots-helper/${uuid(5)}.jsonl`, claude(15, 19))
  await put(`codex/2026/12/15/rollout-2026-12-15T10-00-00-${uuid(6)}.jsonl`, codex(15, 100, 60, 4))
  await put(`codex/2026/12/15/rollout-2026-12-15T10-00-00-${uuid(7)}.jsonl`, codex(15, 50, 0, 1))

  const logs = new Map<string, EngineUsageLog>([
    [
      "claude",
      { kind: "jsonl", needles: ['"usage"'], roots: () => [path.join(dir, "claude")], parse: parseClaudeUsageLine },
    ],
    [
      "codex",
      {
        kind: "jsonl",
        needles: ["token_count", "turn_context"],
        roots: () => [path.join(dir, "codex")],
        parse: parseCodexUsageLine,
      },
    ],
  ])
  const ledger = new UsageLedger({ cachePath: path.join(dir, "cache.json"), logs, now: () => NOW })
  const stats = await ledger.scan()

  const tasks = [
    task("lead"),
    task("child", { parentTaskId: "lead" }),
    task("grandchild", { parentTaskId: "child" }),
    task("reused", { createdAt: at(14) }),
    task("main", { kind: "dir", worktreePath: "/w/app" }),
    task("helper", { kind: "dir", repo: "/home/.rove/bots/helper", worktreePath: "/home/.rove/bots/helper" }),
  ]
  const links = [
    { taskId: "lead", sessionId: uuid(1) },
    { taskId: "grandchild", sessionId: uuid(6) },
    { taskId: "deleted", sessionId: uuid(4) },
  ]
  const resolve = sessionResolver(
    tasks,
    links,
    (engine, cwd) => (engine === "claude" ? claudeUsageLog.folderOf?.(cwd) : undefined),
    "/home/.rove",
  )
  const read = (since: string) =>
    usageBySession(ledger.fileRows(since, TODAY), since, tasks, resolve).map(({ engine, total, untied, sessions }) => ({
      engine,
      total: total.tokens,
      untied: untied?.tokens ?? 0,
      sessions: sessions.map((s) => [s.taskId, s.own.tokens, s.total.tokens, s.children.map((c) => c.taskId)]),
    }))

  expect(read("2026-12-15")).toEqual([
    {
      engine: "claude",
      total: 130 * 6 + 5 + 3 + 11 + 2 + 17 + 19,
      untied: 147,
      sessions: [
        ["lead", 268, 409, ["child"]],
        ["helper", 149, 149, []],
        ["reused", 132, 132, []],
      ],
    },
    { engine: "codex", total: 155, untied: 51, sessions: [["lead", 0, 104, ["grandchild"]]] },
  ])
  const week = read("2026-12-09")[0]
  expect(week?.sessions[0]).toEqual(["lead", 405, 546, ["child"]])
  expect(week?.untied).toBe(147 + 143)
  for (const since of [TODAY, "2026-12-09"])
    for (const { engine, total } of usageBySession(ledger.fileRows(since, TODAY), since, tasks, resolve)) {
      const rows = stats.rows.filter((row) => row.engine === engine && row.day >= since)
      const sum = (of: (row: (typeof rows)[number]) => number) => rows.reduce((n, row) => n + of(row), 0)
      expect(total.tokens).toBe(sum((row) => row.input + row.output + row.cacheRead + row.cacheWrite))
      expect(total.cost).toBeCloseTo(sum((row) => row.cost))
      expect(total.unpricedTokens).toBe(sum((row) => row.unpricedTokens))
    }
})

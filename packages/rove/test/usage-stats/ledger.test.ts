import { appendFile, mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { parseClaudeUsageLine } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/usage-log.ts"
import { parseCodexUsageLine } from "@sma1lboy/rove-core/engine/adapters/codex-local/usage-log.ts"
import { UsageLedger, type UsageRow, localDay } from "@sma1lboy/rove-core/usage-stats/ledger.ts"
import type { EngineUsageLog, JsonlUsageLog } from "@sma1lboy/rove-core/usage-stats/types.ts"
import { describe, expect, test } from "vitest"

const NOW = new Date(2026, 11, 15, 12, 0, 0).getTime()
const SENTINEL = "SENTINEL-PRIVATE-PROMPT-7f3a"

const iso = (d: Date) => d.toISOString()
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m)

function claude(
  id: string,
  req: string,
  when: Date,
  u: { i?: number; o?: number; r?: number; w?: number; w1h?: number },
) {
  return `${JSON.stringify({
    type: "assistant",
    timestamp: iso(when),
    requestId: req,
    message: {
      id,
      model: "claude-opus-5-5",
      content: [{ type: "text", text: SENTINEL }],
      usage: {
        input_tokens: u.i ?? 0,
        output_tokens: u.o ?? 0,
        cache_read_input_tokens: u.r ?? 0,
        cache_creation_input_tokens: u.w ?? 0,
        cache_creation: { ephemeral_1h_input_tokens: u.w1h ?? 0 },
      },
    },
  })}\n`
}

const userLine = `${JSON.stringify({ type: "user", timestamp: iso(at(15, 9)), message: { role: "user", content: SENTINEL } })}\n`

async function setup() {
  const dir = await mkdtemp(path.join(tmpdir(), "usage-ledger-"))
  const root = path.join(dir, "claude")
  const codex = path.join(dir, "codex")
  await mkdir(root, { recursive: true })
  await mkdir(codex, { recursive: true })
  const claudeLog: JsonlUsageLog = {
    kind: "jsonl",
    needles: ['"usage"'],
    roots: () => [root, path.join(dir, "claude-link")],
    parse: (line) => parseClaudeUsageLine(line),
  }
  const codexLog: JsonlUsageLog = {
    kind: "jsonl",
    needles: ["token_count", "turn_context"],
    roots: () => [codex],
    parse: parseCodexUsageLine,
  }
  const logs = new Map<string, EngineUsageLog>([
    ["claude", claudeLog],
    ["codex", codexLog],
  ])
  const cachePath = path.join(dir, "state", "usage-stats.json")
  const ledger = () => new UsageLedger({ cachePath, logs, now: () => NOW })
  return { dir, root, codex, cachePath, ledger }
}

const sum = (rows: readonly UsageRow[], engine?: string) =>
  rows
    .filter((r) => !engine || r.engine === engine)
    .reduce(
      (a, r) => ({
        input: a.input + r.input,
        output: a.output + r.output,
        cacheRead: a.cacheRead + r.cacheRead,
        cacheWrite: a.cacheWrite + r.cacheWrite,
        entries: a.entries + r.entries,
      }),
      { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, entries: 0 },
    )

async function touch(file: string, ms: number) {
  await utimes(file, ms / 1000, ms / 1000)
}

describe("UsageLedger", () => {
  test("streamed lines of one message count once with their final numbers, across scans and appends", async () => {
    const { root, ledger } = await setup()
    const file = path.join(root, "a.jsonl")
    await writeFile(file, userLine + claude("m1", "r1", at(15, 9, 1), { i: 10, o: 1, r: 100, w: 20, w1h: 5 }))
    const first = ledger()
    expect(sum((await first.scan()).rows)).toMatchObject({
      input: 10,
      output: 1,
      cacheRead: 100,
      cacheWrite: 20,
      entries: 1,
    })
    await appendFile(file, claude("m1", "r1", at(15, 9, 1), { i: 10, o: 50, r: 100, w: 20, w1h: 5 }))
    expect(sum((await first.scan()).rows)).toMatchObject({ output: 50, entries: 1 })
    await appendFile(file, claude("m2", "r2", at(15, 9, 2), { i: 1, o: 2 }))
    const again = await ledger().scan()
    expect(sum(again.rows)).toMatchObject({ input: 11, output: 52, entries: 2 })
  })

  test("a line still being written is not read until its newline lands", async () => {
    const { root, ledger } = await setup()
    const file = path.join(root, "a.jsonl")
    const line = claude("m1", "r1", at(15, 9), { i: 7, o: 3 })
    await writeFile(file, line.slice(0, 40))
    expect((await ledger().scan()).rows).toEqual([])
    await appendFile(file, line.slice(40))
    expect(sum((await ledger().scan()).rows)).toMatchObject({ input: 7, output: 3, entries: 1 })
  })

  test("a rewrite of the same length is read again from the start, not added on top", async () => {
    const { root, ledger } = await setup()
    const file = path.join(root, "a.jsonl")
    await writeFile(file, claude("m1", "r1", at(15, 9), { i: 100, o: 100 }))
    await touch(file, NOW - 60_000)
    expect(sum((await ledger().scan()).rows)).toMatchObject({ input: 100 })
    await writeFile(file, claude("m9", "r9", at(15, 9), { i: 300, o: 100 }))
    await touch(file, NOW - 30_000)
    expect(sum((await ledger().scan()).rows)).toMatchObject({ input: 300, output: 100, entries: 1 })
  })

  test("a same-length rewrite in the middle of a long file is caught even when both ends are unchanged", async () => {
    const { root, ledger } = await setup()
    const file = path.join(root, "a.jsonl")
    const pad = `${JSON.stringify({ type: "user", text: "x".repeat(9000) })}\n`
    await writeFile(file, pad + claude("m1", "r1", at(15, 9), { i: 111 }) + pad)
    await touch(file, NOW - 60_000)
    expect(sum((await ledger().scan()).rows)).toMatchObject({ input: 111 })
    await writeFile(file, pad + claude("m1", "r1", at(15, 9), { i: 999 }) + pad)
    await touch(file, NOW - 30_000)
    expect(sum((await ledger().scan()).rows)).toMatchObject({ input: 999, entries: 1 })
  })

  test("a fork copying earlier messages counts them once, and keeps them when the source goes", async () => {
    const { root, ledger } = await setup()
    const shared = claude("m1", "r1", at(15, 9), { i: 5, o: 5 })
    await writeFile(path.join(root, "a.jsonl"), shared)
    await writeFile(path.join(root, "b.jsonl"), shared + claude("m2", "r2", at(15, 10), { i: 1, o: 1 }))
    expect(sum((await ledger().scan()).rows)).toMatchObject({ input: 6, entries: 2 })
    await rm(path.join(root, "a.jsonl"))
    expect(sum((await ledger().scan()).rows)).toMatchObject({ input: 6, entries: 2 })
  })

  test("the same directory reached through a symlinked root is read once", async () => {
    const { dir, root, ledger } = await setup()
    await symlink(root, path.join(dir, "claude-link"))
    await writeFile(path.join(root, "a.jsonl"), claude("m1", "r1", at(15, 9), { i: 4 }))
    expect(sum((await ledger().scan()).rows)).toMatchObject({ input: 4, entries: 1 })
  })

  test("entries land on their local calendar day; days before the window or after today drop out", async () => {
    const { root, ledger } = await setup()
    await writeFile(
      path.join(root, "a.jsonl"),
      claude("m1", "r1", at(14, 23, 59), { i: 1 }) +
        claude("m2", "r2", at(15, 0, 1), { i: 2 }) +
        claude("m3", "r3", new Date(2026, 9, 1), { i: 1000 }) +
        claude("m4", "r4", at(16, 0, 1), { i: 5000 }),
    )
    const rows = (await ledger().scan()).rows
    expect(rows.map((r) => [r.day, r.input])).toEqual([
      [localDay(at(14, 23, 59).getTime()), 1],
      [localDay(at(15, 0, 1).getTime()), 2],
    ])
  })

  test("the cache holds no log text, only counts and digests", async () => {
    const { root, cachePath, ledger } = await setup()
    await writeFile(path.join(root, "a.jsonl"), userLine + claude("msg_secretid", "req_secret", at(15, 9), { i: 1 }))
    await ledger().scan()
    const cache = await readFile(cachePath, "utf8")
    expect(cache).not.toContain(SENTINEL)
    expect(cache).not.toContain("msg_secretid")
    const strings = cache.match(/"[^"]{8,}"/g) ?? []
    for (const s of strings) {
      const raw = s.slice(1, -1)
      for (const enc of ["base64", "base64url", "hex"] as const)
        expect(Buffer.from(raw, enc).toString("latin1")).not.toContain("SENTINEL")
    }
  })

  test("codex: repeated totals skip, missing last uses the delta, cached and written input are carved out", async () => {
    const { codex, ledger } = await setup()
    const tc = (ts: Date, total: number[] | null, last: number[] | null) =>
      `${JSON.stringify({
        timestamp: iso(ts),
        type: "event_msg",
        payload: {
          type: "token_count",
          info: {
            ...(total
              ? {
                  total_token_usage: {
                    input_tokens: total[0],
                    cached_input_tokens: total[1],
                    cache_write_input_tokens: total[2],
                    output_tokens: total[3],
                  },
                }
              : {}),
            ...(last
              ? {
                  last_token_usage: {
                    input_tokens: last[0],
                    cached_input_tokens: last[1],
                    cache_write_input_tokens: last[2],
                    output_tokens: last[3],
                  },
                }
              : {}),
          },
        },
      })}\n`
    const ctx = `${JSON.stringify({ timestamp: iso(at(15, 8)), type: "turn_context", payload: { model: "gpt-6.3-astra" } })}\n`
    const body =
      ctx +
      tc(at(15, 9), [100, 60, 10, 5], [100, 60, 10, 5]) +
      tc(at(15, 9, 1), [100, 60, 10, 5], [100, 60, 10, 5]) +
      tc(at(15, 9, 2), [300, 160, 10, 25], null)
    await writeFile(path.join(codex, "rollout-a.jsonl"), body)
    await writeFile(path.join(codex, "rollout-fork.jsonl"), body)
    const rows = (await ledger().scan()).rows.filter((r) => r.engine === "codex")
    expect(rows.every((r) => r.model === "gpt-6.3-astra")).toBe(true)
    expect(sum(rows)).toEqual({ input: 30 + 100, output: 25, cacheRead: 160, cacheWrite: 10, entries: 2 })
  })
})

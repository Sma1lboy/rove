import { appendFile, mkdir, mkdtemp, open, truncate, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { readTaskOutput } from "@sma1lboy/rove-api/cli/api/read-output.ts"
import { parseJsonl } from "@sma1lboy/rove-core/engine/claude-code-local/history-parse.ts"
import { claudeHistoryReader } from "@sma1lboy/rove-core/engine/claude-code-local/history.ts"
import { codexHistoryReader } from "@sma1lboy/rove-core/engine/codex-local/history.ts"
import { largeHistory } from "@sma1lboy/rove-core/engine/large-history.ts"
import { afterEach, expect, it, vi } from "vitest"

afterEach(() => vi.unstubAllEnvs())

it.each(["claude", "codex"])("pages a large %s transcript across a skipped line and a live append", async (vendor) => {
  const root = await mkdtemp(path.join(tmpdir(), "rove-large-history-"))
  const claude = vendor === "claude"
  vi.stubEnv(claude ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME", root)
  const dir = path.join(root, claude ? "projects/example" : "sessions/2026/01/01")
  await mkdir(dir, { recursive: true })
  const sid = "0a5bc960-dca3-4d96-84e0-e3ec2e01d1a3"
  const file = path.join(dir, claude ? `${sid}.jsonl` : `rollout-2026-01-01T00-00-00-${sid}.jsonl`)
  const record = (n: number) => {
    const timestamp = `2026-01-01T00:00:0${n}Z`
    const message = { role: "assistant", content: `你好${n}` }
    return JSON.stringify(
      claude ? { timestamp, message } : { timestamp, type: "response_item", payload: { type: "message", ...message } },
    )
  }
  await writeFile(file, `${record(1)}\n`)
  await truncate(file, 101 * 1024 * 1024)
  await appendFile(file, `\n${" ".repeat(256 * 1024 - 24)}${record(2)}\r\n${record(3)}`)
  const reader = claude ? claudeHistoryReader : codexHistoryReader
  const read = (cursor?: string | null) =>
    readTaskOutput(
      { taskId: "task", worktree: root, source: "auto", tab: "tab-1", limit: 2, cursor: cursor ?? undefined },
      { history: reader, tabHistory: () => ({ reader, sessionId: sid }), peekTerminal: async () => null },
    )
  const latest = await read()
  expect(latest.history).toMatchObject({
    totalMessages: 3,
    firstIndex: 1,
    messages: [2, 3].map((n) => ({ blocks: [{ text: `你好${n}` }] })),
  })
  expect((await read(latest.olderCursor)).history).toMatchObject({
    firstIndex: 0,
    messages: [{ blocks: [{ text: "你好1" }] }],
  })
  await appendFile(file, `\n${record(4)}\n`)
  expect((await read(latest.cursor)).history).toMatchObject({
    firstIndex: 3,
    totalMessages: 4,
    messages: [{ blocks: [{ text: "你好4" }] }],
  })
  expect((await reader.readHistory(sid)).at(-1)?.blocks).toMatchObject([{ text: "你好4" }])
})

it("reads only the appended tail of a large transcript, not the whole file again", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "rove-large-history-"))
  const file = path.join(root, "t.jsonl")
  const record = (n: number) =>
    JSON.stringify({ timestamp: `2026-01-01T00:00:0${n}Z`, message: { role: "user", content: `m${n}` } })
  const first = `${record(1)}\n`
  await writeFile(file, first)
  await truncate(file, 101 * 1024 * 1024)
  await appendFile(file, `\n${record(2)}\n`)
  const read = () => largeHistory(file, "s", parseJsonl, { limit: 5 })
  expect((await read())?.total).toBe(2)
  const handle = await open(file, "r+")
  await handle.write(" ".repeat(first.length - 1), 0)
  await handle.close()
  await appendFile(file, `${record(3)}\n`)
  expect((await read())?.total).toBe(3)
})

it.each(["claude", "codex"])("reads context usage from a %s transcript past the size cap", async (vendor) => {
  const root = await mkdtemp(path.join(tmpdir(), "rove-large-usage-"))
  const claude = vendor === "claude"
  vi.stubEnv(claude ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME", root)
  const dir = path.join(root, claude ? "projects/example" : "sessions/2026/01/01")
  await mkdir(dir, { recursive: true })
  const sid = "6c1f1e3a-0d4b-4c38-9a51-2f7f0a0b9c11"
  const file = path.join(dir, claude ? `${sid}.jsonl` : `rollout-2026-01-01T00-00-00-${sid}.jsonl`)
  const record = (n: number) => {
    const timestamp = `2026-01-01T00:00:0${n}Z`
    return JSON.stringify(
      claude
        ? { timestamp, message: { role: "assistant", id: `m${n}`, usage: { input_tokens: n * 100, output_tokens: 1 } } }
        : {
            timestamp,
            type: "event_msg",
            payload: {
              type: "token_count",
              info: {
                total_token_usage: { input_tokens: n * 1000, output_tokens: 1 },
                last_token_usage: { input_tokens: n * 100, output_tokens: 1 },
              },
            },
          },
    )
  }
  await writeFile(file, `${record(1)}\n`)
  await truncate(file, 101 * 1024 * 1024)
  await appendFile(file, `\n${record(2)}\n`)
  const reader = claude ? claudeHistoryReader : codexHistoryReader
  expect(await reader.readUsageSnapshot?.(sid)).toMatchObject({ context_tokens: 200 })
  await appendFile(file, `${record(3)}\n`)
  expect(await reader.readUsageSnapshot?.(sid)).toMatchObject({ context_tokens: 300 })
})

import { appendFile, mkdir, mkdtemp, truncate, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { readTaskOutput } from "@sma1lboy/rove-api/cli/api/read-output.ts"
import { claudeHistoryReader } from "@sma1lboy/rove-core/engine/claude-code-local/history.ts"
import { codexHistoryReader } from "@sma1lboy/rove-core/engine/codex-local/history.ts"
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

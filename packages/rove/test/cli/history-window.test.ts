import { appendFile, mkdir, mkdtemp, stat, truncate, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { readTaskOutput } from "@sma1lboy/rove-api/cli/api/tabs/read-output.ts"
import { claudeFold } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history-parse.ts"
import { claudeHistoryReader } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import { codexHistoryReader } from "@sma1lboy/rove-core/engine/adapters/codex-local/history.ts"
import { piHistoryReader } from "@sma1lboy/rove-core/engine/adapters/pi-local/history.ts"
import { type HistoryRange, readJsonlWindow } from "@sma1lboy/rove-core/engine/history/history-window.ts"
import { afterEach, expect, it, vi } from "vitest"

afterEach(() => vi.unstubAllEnvs())

it.each(["claude", "codex", "pi"])(
  "pages a %s transcript far past 100 MB across a skipped line and a live append",
  async (vendor) => {
    const root = await mkdtemp(path.join(tmpdir(), "rove-large-history-"))
    const claude = vendor === "claude"
    const pi = vendor === "pi"
    vi.stubEnv(claude ? "CLAUDE_CONFIG_DIR" : pi ? "PI_CODING_AGENT_DIR" : "CODEX_HOME", root)
    const dir = path.join(root, claude ? "projects/example" : pi ? "sessions/example" : "sessions/2026/01/01")
    await mkdir(dir, { recursive: true })
    const sid = "0a5bc960-dca3-4d96-84e0-e3ec2e01d1a3"
    const file = path.join(
      dir,
      claude
        ? `${sid}.jsonl`
        : pi
          ? `2026-01-01T00-00-00-000Z_${sid}.jsonl`
          : `rollout-2026-01-01T00-00-00-${sid}.jsonl`,
    )
    const record = (n: number) => {
      const timestamp = `2026-01-01T00:00:0${n}Z`
      const message = { role: "assistant", content: `你好${n}` }
      return JSON.stringify(
        claude
          ? { timestamp, message }
          : pi
            ? {
                timestamp,
                type: "message",
                message: { role: "assistant", content: [{ type: "text", text: `你好${n}` }] },
              }
            : { timestamp, type: "response_item", payload: { type: "message", ...message } },
      )
    }
    await writeFile(file, `${record(1)}\n`)
    await truncate(file, 101 * 1024 * 1024)
    await appendFile(file, `\n${" ".repeat(256 * 1024 - 24)}${record(2)}\r\n${record(3)}`)
    const reader = claude ? claudeHistoryReader : pi ? piHistoryReader : codexHistoryReader
    const read = (cursor?: string | null) =>
      readTaskOutput(
        { taskId: "task", worktree: root, source: "auto", tab: "tab-1", limit: 2, cursor: cursor ?? undefined },
        { history: reader, tabHistory: () => ({ reader, sessionId: sid }), peekTerminal: async () => null },
      )
    const text = (page: Awaited<ReturnType<typeof read>>) =>
      (page.history?.messages as { blocks: { text: string }[] }[]).map((m) => m.blocks[0]?.text)
    const index = (page: Awaited<ReturnType<typeof read>>) =>
      (page.history?.messages as { index: number }[]).map((m) => m.index)
    const latest = await read()
    expect(text(latest)).toEqual(["你好2", "你好3"])
    expect(latest.history?.totalMessages).toBeUndefined()
    const older = await read(latest.olderCursor)
    expect(text(older)).toEqual(["你好1"])
    expect(older.olderCursor).toBeNull()
    await appendFile(file, `\n${record(4)}\n`)
    const newer = await read(latest.cursor)
    expect(text(newer)).toEqual(["你好3", "你好4"])
    expect(index(newer)[0]).toBe(index(latest)[1])
    expect(index(older)[0]).toBeLessThan(index(latest)[0] as number)
    expect(text(await read(newer.cursor))).toEqual([])
    expect((await reader.readHistory(sid)).at(-1)?.blocks).toMatchObject([{ text: "你好4" }])
  },
)

it("reads the latest page, an older page and an append without reading the file before them", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "rove-large-history-"))
  const file = path.join(root, "t.jsonl")
  const record = (n: number) =>
    JSON.stringify({ timestamp: "2026-01-01T00:00:00Z", message: { role: "user", content: `m${n}` } })
  await writeFile(file, `${record(0)}\n`)
  await truncate(file, 1024 * 1024 * 1024)
  await appendFile(file, `\n${Array.from({ length: 300 }, (_, i) => record(i + 1)).join("\n")}\n`)
  const fold = claudeFold("s")
  const texts = (w: { messages: readonly { blocks: readonly unknown[] }[] }) =>
    w.messages.map((m) => (m.blocks[0] as { text: string }).text)
  const latest = await readJsonlWindow(file, fold, { limit: 50 })
  expect(texts(latest).slice(-2)).toEqual(["m299", "m300"])
  expect(latest.hasOlder).toBe(true)
  expect(latest.bytesRead).toBeLessThan(600 * 1024)
  const cut = latest.messages.length - 50
  const older = await readJsonlWindow(file, fold, {
    limit: 50,
    before: { id: latest.ids[cut] as number, line: latest.lines[cut] as number },
  })
  expect(texts(older).at(-1)).toBe(`m${300 - 50}`)
  expect(older.bytesRead).toBeLessThan(600 * 1024)
  await appendFile(file, `${record(301)}\n`)
  const appended = await readJsonlWindow(file, fold, { limit: 50, from: latest.next })
  expect(texts(appended)).toEqual(["m301"])
  expect(appended.bytesRead).toBeLessThan(1024)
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

it("stops a page of a rollout whose messages sit megabytes apart once it has read its byte budget", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "rove-sparse-history-"))
  vi.stubEnv("CODEX_HOME", root)
  const dir = path.join(root, "sessions/2026/01/01")
  await mkdir(dir, { recursive: true })
  const sid = "9e0f2c4a-1b3d-4e5f-8a7b-6c5d4e3f2a10"
  const file = path.join(dir, `rollout-2026-01-01T00-00-00-${sid}.jsonl`)
  await writeFile(file, "")
  for (let n = 1; n <= 40; n++) {
    const message = { role: "assistant", content: `m${n}` }
    await appendFile(file, `${JSON.stringify({ type: "response_item", payload: { type: "message", ...message } })}\n`)
    await truncate(file, n * 2 * 1024 * 1024)
    await appendFile(file, "\n")
  }
  const reads: number[] = []
  const reader = {
    ...codexHistoryReader,
    readHistoryWindow: async (id: string, range: HistoryRange) => {
      const window = await (
        codexHistoryReader.readHistoryWindow as NonNullable<typeof codexHistoryReader.readHistoryWindow>
      )(id, range)
      reads.push(window.bytesRead ?? 0)
      return window
    },
  }
  const read = (cursor?: string | null) =>
    readTaskOutput(
      { taskId: "task", worktree: root, source: "auto", tab: "tab-1", cursor: cursor ?? undefined },
      { history: reader, tabHistory: () => ({ reader, sessionId: sid }), peekTerminal: async () => null },
    )
  const seen: string[] = []
  for (let page = await read(); ; page = await read(page.olderCursor)) {
    const texts = (page.history?.messages as { blocks: { text: string }[] }[]).map((m) => m.blocks[0]?.text ?? "")
    seen.unshift(...texts)
    if (!page.olderCursor) break
  }
  expect(seen).toEqual(Array.from({ length: 40 }, (_, i) => `m${i + 1}`))
  expect(Math.max(...reads)).toBeLessThan(16 * 1024 * 1024)
})

it("pages back through stretches with no matching line, reading each byte once", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "rove-match-history-"))
  const file = path.join(root, "t.jsonl")
  const record = (text: string) =>
    JSON.stringify({ timestamp: "2026-01-01T00:00:00Z", message: { role: "user", content: text } })
  const filler = Array.from({ length: 4000 }, (_, n) => record(`filler ${n} ${"x".repeat(500)}`)).join("\n")
  await writeFile(file, `${record("ancient relay")}\n${filler}\n`)
  const size = (await stat(file)).size
  const fold = claudeFold("s")
  let before: { id: number; line: number } | undefined
  let read = 0
  let pages = 0
  while (pages < 50) {
    const page = await readJsonlWindow(file, fold, {
      limit: 3,
      readBudget: 256 * 1024,
      match: ["ancient"],
      ...(before ? { before } : {}),
    })
    read += page.bytesRead ?? 0
    pages++
    if (page.messages.length > 0 || !page.hasOlder) {
      expect(page.messages.map((m) => (m.blocks[0] as { text: string }).text)).toEqual(["ancient relay"])
      break
    }
    before = page.first
  }
  expect(pages).toBeGreaterThan(3)
  expect(pages).toBeLessThan(50)
  expect(read).toBeLessThan(size * 2.5)
})

const MB = 1024 * 1024
const userRecord = (text: string) =>
  JSON.stringify({ timestamp: "2026-01-01T00:00:00Z", message: { role: "user", content: text } })
const textsOf = (page: { messages: readonly { blocks: readonly unknown[] }[] }) =>
  page.messages.map((m) => (m.blocks[0] as { text: string }).text)

it("a budgeted page reads about its budget past a 200 MB line, and the older page picks up where it stopped", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "rove-long-line-"))
  const file = path.join(root, "t.jsonl")
  await writeFile(file, `${userRecord("first")}\n${userRecord("swallowed")}`)
  await truncate(file, 200 * MB)
  await appendFile(file, `\n${userRecord("tail a")}\n${userRecord("tail b")}\n`)
  const fold = claudeFold("s")
  const latest = await readJsonlWindow(file, fold, { limit: 50, readBudget: 4 * MB })
  expect(textsOf(latest)).toEqual(["tail a", "tail b"])
  expect(latest.bytesRead).toBeLessThanOrEqual(4 * MB + 512 * 1024)
  const older = await readJsonlWindow(file, fold, { limit: 50, readBudget: 4 * MB, before: latest.first })
  expect(older.first.line).toBeLessThan(latest.first.line)
  expect(older.bytesRead).toBeLessThanOrEqual((await stat(file)).size + 512 * 1024)
  const oldest = older.hasOlder
    ? await readJsonlWindow(file, fold, { limit: 50, readBudget: 4 * MB, before: older.first })
    : { messages: [] }
  const seen = [...textsOf(oldest), ...textsOf(older), ...textsOf(latest)]
  expect(seen).toEqual(["first", "tail a", "tail b"])
}, 60_000)

it("a budgeted page of a 200 MB transcript of ordinary lines reads only its tail and its cursor moves back", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "rove-many-lines-"))
  const file = path.join(root, "t.jsonl")
  const block = `${Array.from({ length: 2000 }, (_, n) => userRecord(`line ${n} ${"x".repeat(440)}`)).join("\n")}\n`
  await writeFile(file, "")
  while ((await stat(file)).size < 200 * MB) await appendFile(file, block)
  const fold = claudeFold("s")
  const latest = await readJsonlWindow(file, fold, { limit: 50, readBudget: 4 * MB })
  expect(latest.messages.length).toBeGreaterThanOrEqual(50)
  expect(latest.bytesRead).toBeLessThanOrEqual(512 * 1024)
  const older = await readJsonlWindow(file, fold, { limit: 50, readBudget: 4 * MB, before: latest.first })
  expect(older.messages.length).toBeGreaterThanOrEqual(50)
  expect(older.first.line).toBeLessThan(latest.first.line)
  expect(older.ids.at(-1)).toBeLessThan(latest.ids[0] as number)
  expect(older.bytesRead).toBeLessThanOrEqual(512 * 1024)
}, 60_000)

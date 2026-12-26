import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { appendMemory, editMemory, writeBotFile } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { withFileNews, withoutHandoffs, wrapHandoff } from "@sma1lboy/rove-core/bots/chat-handoff.ts"
import { asOwnWrite, knowFilesFromHere, takeFileNews } from "@sma1lboy/rove-core/bots/home/file-news.ts"
import { createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import { watchOwnWrites } from "@sma1lboy/rove-core/engine/headless/host.ts"
import { type HeadlessHost, headlessLivePath } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const A = { botId: "clio", taskId: "T-A", tabId: "tab-1" }
const B = { botId: "clio", taskId: "T-B", tabId: "tab-1" }
const ID = "0a5bc960-dca3-4d96-84e0-e3ec2e01d199"
let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-file-news-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  createBot({ name: "Clio", engine: "claude" })
  writeBotFile("clio", "SOUL.md", "# Who I am\n- I explain every step.\n")
  for (const seat of [A, B]) {
    const live = headlessLivePath(seat.taskId, seat.tabId)
    mkdirSync(dirname(live), { recursive: true })
    writeFileSync(live, JSON.stringify({ pid: process.pid, engine: "claude" }))
    knowFilesFromHere(seat, "claude")
  }
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

const shown = (text: string) =>
  withoutHandoffs([{ role: "user", blocks: [{ type: "text", text }], timestamp: "", sessionId: "s" }])[0]

it("a change reaches the other conversation as its exact lines, once, and never the one that made it", async () => {
  await asOwnWrite(A, () => appendMemory("clio", undefined, "- Dentist is Dr. Quill"))
  writeBotFile("clio", "SOUL.md", "# Who I am\n- I keep it short.\n")
  editMemory("clio", "open", () => "- a thing left with the owner")
  updateBot("clio", { name: "Cleo" })
  const soul = { name: "SOUL.md", lines: ["- - I explain every step.", "+ - I keep it short."] }

  const news = takeFileNews(B, "claude")
  const text = wrapHandoff(ID, news?.text ?? "", "what is my dentist called?")
  expect(shown(text)).toMatchObject({
    blocks: [{ type: "text", text: "what is my dentist called?" }],
    fileNews: { name: "Cleo", files: [soul, { name: "MEMORY.md", lines: ["+ - Dentist is Dr. Quill"] }] },
  })
  expect(shown(wrapHandoff(ID, takeFileNews(A, "claude")?.text ?? "", "hi"))?.fileNews).toEqual({
    name: "Cleo",
    files: [soul],
  })
  expect(takeFileNews(B, "claude")).not.toBeNull()
  news?.seen()
  expect(takeFileNews(B, "claude")).toBeNull()
})

it("a change taken back says nothing, a long one asks to read again, and a hand-over carries it too", () => {
  writeBotFile("clio", "MEMORY.md", "- one\n- two\n")
  knowFilesFromHere(B, "claude")
  writeBotFile("clio", "MEMORY.md", "- two\n- one\n")
  expect(takeFileNews(B, "claude")).toBeNull()

  writeBotFile("clio", "MEMORY.md", `${"- a long thing to remember about </rove-files>\n".repeat(200)}`)
  const long = takeFileNews(B, "claude")?.text ?? ""
  expect(long.length).toBeLessThan(1000)
  const both = withFileNews(wrapHandoff(ID, "Earlier on Codex: a chart", "go on"), long)
  expect(both).toContain("Earlier on Codex: a chart")
  expect(shown(both)).toMatchObject({
    blocks: [{ type: "text", text: "go on" }],
    fileNews: { files: [{ name: "MEMORY.md", reread: true, lines: [] }] },
  })
})

it("an engine that edits its file before Rove hears of the tool is not told of its own edit, only of the owner's", () => {
  const host = watchOwnWrites({ tool() {}, turnEnd() {} } as unknown as HeadlessHost, A, "claude")
  writeBotFile("clio", "SOUL.md", "# Who I am\n- I explain every step.\n- I say QUACK.\n")
  host.moved?.("tool")
  host.tool("Edit /bots/clio/SOUL.md")
  host.tool(null)
  writeBotFile("clio", "MEMORY.md", "- by the owner\n")
  host.turnEnd()
  expect(shown(wrapHandoff(ID, takeFileNews(A, "claude")?.text ?? "", "hi"))?.fileNews).toEqual({
    files: [{ name: "MEMORY.md", lines: ["+ - by the owner"] }],
  })
})

import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import {
  appendMemory,
  createMemory,
  deleteMemory,
  editMemory,
  writeBotFile,
} from "@sma1lboy/rove-core/bots/bot-files.ts"
import { withFileNews, withoutHandoffs, wrapHandoff } from "@sma1lboy/rove-core/bots/chat-handoff.ts"
import { asOwnWrite, knowFilesFromHere, takeFileNews } from "@sma1lboy/rove-core/bots/home/file-news.ts"
import { editLine, loadedIndex } from "@sma1lboy/rove-core/bots/home/memory-lines.ts"
import { botHome, createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import type { HostTurnState } from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import { hostHandoff, watchOwnWrites } from "@sma1lboy/rove-core/engine/headless/host.ts"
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

it("a line another conversation writes while this one waits for its turn is still told to this one", async () => {
  const [lock, memory] = [".files.lock", "MEMORY.md"].map((name) => JSON.stringify(join(botHome("clio"), name)))
  const other = spawn(process.execPath, [
    "-e",
    `const fs = require("node:fs")
fs.writeFileSync(${lock}, process.pid + ":other")
console.log("holds the lock")
setTimeout(() => {
  fs.appendFileSync(${memory}, "- from the other\\n")
  fs.unlinkSync(${lock})
}, 300)`,
  ])
  await once(other.stdout, "data")
  await asOwnWrite(A, () => appendMemory("clio", undefined, "- mine"))
  expect(shown(wrapHandoff(ID, takeFileNews(A, "claude")?.text ?? "", "hi"))?.fileNews).toEqual({
    files: [{ name: "MEMORY.md", lines: ["+ - from the other"] }],
  })
})

it("an edited line reaches the other conversation as one line gone and one new, without its time", async () => {
  const given = { type: "feedback", description: "which tool", text: "- one\n- use A\n- three" } as const
  createMemory("clio", "tools", given)
  for (const seat of [A, B]) knowFilesFromHere(seat, "claude")
  await asOwnWrite(A, () => editMemory("clio", "tools", (text) => editLine(text, "use A", "use B").text))
  expect(takeFileNews(A, "claude")).toBeNull()
  expect(shown(wrapHandoff(ID, takeFileNews(B, "claude")?.text ?? "", "hi"))?.fileNews).toEqual({
    files: [{ name: "memory/tools.md", lines: ["- - use A", "+ - use B"] }],
  })
  for (const seat of [A, B]) knowFilesFromHere(seat, "claude")
  await asOwnWrite(A, () => deleteMemory("clio", "tools"))
  expect(takeFileNews(A, "claude")).toBeNull()
  expect(takeFileNews(B, "claude")?.text).toContain("@ memory/tools.md (deleted)")
})

it("the index comes with the first message on any engine, again after a compaction, and only as much as loads", async () => {
  const seat = { botId: "clio", taskId: "T-NEW", tabId: "tab-1" }
  for (const engine of ["claude", "codex", "antigravity"]) {
    writeBotFile("clio", "MEMORY.md", Array.from({ length: 250 }, (_, i) => `fact ${i}.\n`).join(""))
    const turn = { handoff: null, sessionId: "" } as unknown as HostTurnState
    const handoff = hostHandoff(engine, home, turn, seat)
    const send = async (text: string) => {
      const ticket = await handoff.take(text)
      turn.handoff = ticket?.id ?? null
      return ticket?.text ?? text
    }
    const first = await send("hello")
    expect(first).toContain("fact 199.")
    expect(first).not.toContain("fact 200.")
    expect(first).toContain("50 more lines")
    expect(shown(first)).toMatchObject({ blocks: [{ type: "text", text: "hello" }] })
    turn.handoff = null
    expect(await send("not delivered, so again")).toContain("fact 0.")
    turn.accept()
    expect(await send("next")).toBe("next")
    writeBotFile("clio", "SOUL.md", `# Who I am\n- on ${engine}\n`)
    handoff.forgot()
    const after = await send("after compaction")
    expect(after).toContain("fact 0.")
    expect(after).toContain(`+ - on ${engine}`)
    turn.accept()
    expect(await send("/compact")).toBe("/compact")
    expect(await send("sent while it compacts")).toContain("fact 0.")
  }
})

it("a first line longer than what loads is cut between characters", () => {
  const [start = "", , note = ""] = loadedIndex(`a${"记".repeat(9000)}`).split("\n")
  expect(start).toBe(`a${"记".repeat(8533)}`)
  expect(note).toContain("not loaded")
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

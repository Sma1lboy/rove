// @vitest-environment jsdom
import type { ScreenRow } from "@sma1lboy/rove-core/types/screen-chat.ts"
import headless from "@xterm/headless"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { screenRows } from "@sma1lboy/rove-core/engine/screen/screen-rows.ts"
import { BridgeClient } from "rove-web/src/bridge.ts"
import { locale } from "rove-web/src/i18n/index.ts"
import { AppModel } from "rove-web/src/model.ts"
import { liveKey } from "rove-web/src/transcript/headless-live.ts"
import { outbox } from "rove-web/src/transcript/outbox.tsx"
import { TranscriptView } from "rove-web/src/transcript/transcript-view.tsx"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { QuestionScreen, drawn } from "./question-screen.ts"

const screen = vi.hoisted(() => {
  for (const name of ["localStorage", "sessionStorage"]) {
    const values = new Map<string, string>()
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
        clear: () => values.clear(),
      },
    })
  }
  window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as never
  Element.prototype.scrollIntoView = () => {}
  class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
  return { rows: [] as unknown[], heard: new Set<() => void>() }
})
vi.mock("rove-web/src/transcript/live/watched-screen.ts", () => ({
  watchScreen: () => ({
    read: async () => screen.rows,
    onWrite: (cb: () => void) => {
      screen.heard.add(cb)
      return { dispose: () => screen.heard.delete(cb) }
    },
    dispose() {},
  }),
}))
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const container = document.createElement("div")
document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined
let taskId = ""
let opened = 0
const heard = new Set<(data: unknown) => void>()
let saved: object[]
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"] })
  locale.set("zh")
  saved = []
  heard.clear()
  screen.rows = FOOT
  taskId = `T${++opened}`
})
afterEach(async () => {
  await act(async () => root?.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
  locale.set("en")
})

const GREY = "#999999"
const line = (text: string): ScreenRow => [{ text }]
const RULE: ScreenRow = [{ text: "─".repeat(120), fg: "#888888" }]
const call = (arg: string, done = false): ScreenRow => [
  { text: "⏺", fg: done ? "#4eba65" : GREY },
  { text: " " },
  { text: "Bash", bold: true },
  { text: `(${arg})` },
]
const counted = (text: string): ScreenRow => [{ text: "⏺", fg: GREY }, { text: ` ${text} (ctrl+o to expand)` }]
const asked = (text: string): ScreenRow => [{ text: `❯ ${text}`.padEnd(120), bg: "#373737" }]
const DIFF = [call("write", true), ...Array.from({ length: 30 }, (_, i) => line(`      ${i + 1} +<p>line</p>`))]
const FOOT = [line(""), [{ text: "✻", fg: "#d77757" }, { text: " Working… (12s)" }], RULE, [{ text: "❯ ", fg: GREY }], RULE]

const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const draw = async (...rows: ScreenRow[]) => {
  screen.rows = [...rows, ...FOOT]
  for (const cb of screen.heard) cb()
  await wait(100)
}
const save = async (...messages: object[]) => {
  const firstIndex = saved.length
  saved = [...saved, ...messages]
  const event = { taskId, tab: "tab-1", source: "history", history: { messages, firstIndex }, cursor: `c${saved.length}` }
  await act(async () => {
    for (const cb of heard) cb(event)
  })
}
const user = (text: string) => ({ role: "user", timestamp: new Date().toISOString(), blocks: [{ type: "text", text }] })
const use = (callId: string, command: string, description: string) => ({
  role: "assistant",
  timestamp: new Date().toISOString(),
  blocks: [{ type: "tool_call", callId, name: "Bash", input: { command, description } }],
})
const read = (callId: string, file_path: string) => ({
  role: "assistant",
  timestamp: new Date().toISOString(),
  blocks: [{ type: "tool_call", callId, name: "Read", input: { file_path } }],
})
const ended = (callId: string) => ({ role: "user", timestamp: new Date().toISOString(), blocks: [{ type: "tool_result", callId, output: "ok" }] })
const words = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim()
const rows = () =>
  [...container.querySelectorAll('[data-tp-part="tool"], [data-tp-part="shown-page"]')]
    .filter((row) => !row.parentElement?.closest('[data-tp-part="tool"]'))
    .map((row) => words(row.querySelector("summary") ?? row).replace(/\d+s$/, ""))
const status = () => words(container.querySelector('[data-tp-part="live-status"]'))

async function open(first: object[]) {
  const client = new BridgeClient("ws://test", "test")
  const on = client.on.bind(client)
  vi.spyOn(client, "on").mockImplementation((event, cb) => {
    if (event === "transcript.update") heard.add(cb)
    return on(event, cb)
  })
  saved = first
  vi.spyOn(client, "request").mockImplementation((async (op: string, args: { cursor?: string } = {}) => {
    const from = Number((args.cursor ?? "c0").slice(1))
    if (op !== "output.read") return op === "transcript.subscribe" ? { streaming: true } : {}
    return { source: "history", history: { messages: saved.slice(from), firstIndex: from }, cursor: `c${saved.length}` }
  }) as never)
  const model = new AppModel(client)
  const task = { id: taskId, label: "Page", branch: "main", repo: "/w/a", kind: "task", engine: { id: "claude", protocol: "claude" } }
  model.tasks.set({ tasks: [task] } as never)
  model.tabs.set({ [taskId]: [{ id: "tab-1", kind: "engine", title: "x", alive: true, engineAlive: true, engineProtocol: "claude" }] } as never)
  model.selection.set({ taskId, tabId: "tab-1" })
  root = createRoot(container)
  await act(async () => root?.render(<TranscriptView model={model} task={task as never} active tab="tab-1" />))
  await wait(600)
}

const SHOW = "rove api panel-show --view browser --path index.html"
const ROW = "Rove打开 index.html 给你看"
const OPENS = "打开 index.html"

test("a step has one row while it runs, when it ends and when the saved conversation takes over", async () => {
  await open([user("帮我做一个主页")])
  await draw(...DIFF, call(SHOW))
  expect(rows()).toEqual([ROW])
  await save(use("p", SHOW, "Show the page"))
  expect(rows()).toEqual([ROW])
  await draw(...DIFF, call(SHOW, true))
  expect(rows()).toEqual([ROW])
  await save(ended("p"))
  expect(rows()).toEqual([OPENS])
})

test("a step that ends on the screen first keeps its row until the saved conversation has it", async () => {
  await open([user("帮我做一个主页")])
  await draw(...DIFF, call(SHOW))
  await draw(...DIFF, call(SHOW, true))
  expect(rows()).toEqual([ROW])
  await save(use("p", SHOW, "Show the page"), ended("p"))
  expect(rows()).toEqual([OPENS])
})

test("the same command twice, one after the other, is two rows from the moment the second runs", async () => {
  await open([user("帮我做一个主页")])
  await draw(...DIFF, call(SHOW))
  await save(use("p", SHOW, "Show the page"), ended("p"))
  expect(rows()).toEqual([ROW])
  await draw(...DIFF, call(SHOW, true), call(SHOW))
  expect(rows()).toEqual([OPENS, ROW])
  await save(use("q", SHOW, "Show the page"))
  expect(rows()).toEqual([OPENS, ROW])
  await save(ended("q"))
  await draw(...DIFF, call(SHOW, true), call(SHOW, true))
  expect(rows()).toEqual([ROW, OPENS])
})

test("a row's words are right from the start, in the page's language, and stay while the step runs", async () => {
  const ask = "帮我做一个主页"
  await open([user(ask)])
  await draw(asked(ask), line(""), call("git ls-files"))
  expect(rows()).toEqual(["列出文件"])
  await save(use("g", "git ls-files", "List all tracked files"))
  expect(rows()).toEqual(["列出文件"])
  expect(status()).toContain("列出文件")
  await save(ended("g"))
  await draw(asked(ask), line(""), call("git ls-files", true))
  expect(status()).toContain("刚做完：列出文件")
  expect(container.textContent).toContain("List all tracked files")
  expect(rows().join() + status()).not.toContain("List all")
})

test("a description in the page's own language is kept as it is, and does not replace words already shown", async () => {
  const ask = "帮我做一个主页"
  await open([user(ask)])
  await save(use("g", "git ls-files", "看看有哪些文件"))
  await draw(asked(ask), line(""), call("git ls-files"))
  expect(rows()).toEqual(["列出文件看看有哪些文件"])
  await save(ended("g"), use("s", "git status", "看看改了什么"))
  await draw(asked(ask), line(""), call("git ls-files", true), line(""), call("git log"))
  expect(rows()).toEqual(["列出文件看看有哪些文件", "Gitlog"])
  await save(ended("s"), use("l", "git log", "看看历史"))
  expect(rows()).toEqual(["列出文件看看有哪些文件", "Gitlog"])
})

test("a file row waits a moment for its name, and shows without one when the name does not come", async () => {
  const ask = "帮我做一个主页"
  await open([user(ask)])
  await draw(asked(ask), line(""), counted("Reading 1 file…"))
  expect(rows()).toEqual([])
  await save(read("r", "/w/a/README.md"))
  expect(rows()).toEqual(["读README.md"])
  await save(ended("r"))
  const said: ScreenRow = [{ text: "⏺", fg: "#ffffff" }, { text: " 我再看一个文件。" }]
  await draw(asked(ask), line(""), counted("Read 1 file"), line(""), said, line(""), counted("Reading 1 file…"))
  expect(rows()).toEqual(["读README.md"])
  await wait(700)
  expect(rows()).toEqual(["读README.md", "读文件"])
  await save(read("s", "/w/a/site.css"))
  expect(rows()).toEqual(["读README.md", "读site.css"])
})

test("a reply that is gone from the screen for one read comes back whole, with the steps after it", async () => {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) => ({ matches: !query.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} }) as never,
  )
  const reply = "I will write a first page with placeholders, make up nothing about you and leave the menu page as it is. ".repeat(3).trim()
  const said: ScreenRow = [{ text: "⏺", fg: "#ffffff" }, { text: ` ${reply}` }]
  screen.rows = [asked("make me a home page"), said, line(""), call("ls", true), ...FOOT]
  await open([user("make me a home page")])
  expect(words(container)).toContain(reply)
  await draw(call("ls", true))
  await draw(asked("make me a home page"), said, line(""), call("ls", true))
  expect(words(container)).toContain(reply)
  expect(rows()).toHaveLength(1)
})

test("a message on its way stands under the turn before it, and once", async () => {
  const reply: ScreenRow = [{ text: "⏺", fg: "#ffffff" }, { text: " The greeting is fixed." }]
  screen.rows = [asked("fix the greeting"), reply, ...FOOT]
  await open([user("fix the greeting"), { role: "assistant", timestamp: "", blocks: [{ type: "text", text: "The greeting is fixed." }] }])
  await act(async () => outbox.set({ [liveKey(taskId, "tab-1")]: [{ id: 1, text: "now the tests", sending: true }] } as never))
  const order = () => words(container).match(/fix the greeting|The greeting is fixed\.|now the tests/g)
  expect(order()).toEqual(["fix the greeting", "The greeting is fixed.", "now the tests"])
  await draw(asked("fix the greeting"), reply, line(""), asked("now the tests"))
  expect(order()).toEqual(["fix the greeting", "The greeting is fixed.", "now the tests"])
  outbox.set({})
})

test("after a send the turn before keeps its rows and the line above the box says nothing of it", async () => {
  const reply: ScreenRow = [{ text: "⏺", fg: "#ffffff" }, { text: " Both files are listed." }]
  const before = [asked("list the files"), call("git ls-files", true), call("git status", true), reply]
  screen.rows = [...before, line(""), RULE, [{ text: "❯ ", fg: GREY }], RULE]
  await open([user("list the files"), use("a", "git ls-files", "x"), ended("a"), use("b", "git status", "x"), ended("b"), { role: "assistant", timestamp: "", blocks: [{ type: "text", text: "Both files are listed." }] }])
  const folded = words(container)
  expect(folded).toContain("Both files are listed.")
  await draw(...before)
  expect(words(container).replace(status(), "")).toBe(folded)
  expect(status()).not.toMatch(/ls-files|status/)
})

const questionCard = async () => {
  const shown = new QuestionScreen([{ header: "Pets", title: "Which pets?", options: ["Cat", "Dog"], several: true }])
  const term = new headless.Terminal({ allowProposedApi: true, cols: 120, rows: 16 })
  const written = new Promise<void>((done) => term.write(drawn(shown.lines()), done))
  await wait(50)
  await written
  return screenRows(term)
}

test("a question stands once, in its card, also when the screen has lost the message that led to it", async () => {
  const questions = [{ question: "Which pets?", header: "Pets", multiSelect: true, options: [{ label: "Cat" }, { label: "Dog" }] }]
  const ask = { type: "tool_call", callId: "q", name: "AskUserQuestion", input: { questions } }
  const card = await questionCard()
  const message = "ask me with one call which of the two pets I want to take home today"
  screen.rows = [line(""), line("  pets I want to take home today"), line(""), ...card]
  await open([user(message), { role: "assistant", timestamp: new Date().toISOString(), blocks: [ask] }])
  const above = () => words(container.querySelector('[data-tp-part="transcript"]')).split("Which pets?")[0]
  expect(container.querySelector('[data-tp-part="live-menu"]')).not.toBeNull()
  expect(above()).not.toContain("提问")
  const before = above()
  screen.rows = [asked(message), line(""), ...card]
  for (const cb of screen.heard) cb()
  await wait(100)
  expect(above()).toBe(before)
})

test("a page opened while a question waits shows it once, although the first screen it reads still looks idle", async () => {
  const message = "ask me which pet"
  const ask = { type: "tool_call", callId: "q", name: "AskUserQuestion", input: { questions: [{ question: "Which pets?" }] } }
  const idle = [RULE, [{ text: "❯ ", fg: GREY }], RULE]
  screen.rows = [asked(message), line(""), ...idle]
  await open([user(message), { role: "assistant", timestamp: new Date().toISOString(), blocks: [ask] }])
  await wait(5000)
  screen.rows = [asked(message), line(""), ...(await questionCard())]
  for (const cb of screen.heard) cb()
  await wait(100)
  expect(container.querySelector('[data-tp-part="live-menu"]')).not.toBeNull()
  expect(container.querySelector('[data-tp-part="tool-name"]')).toBeNull()
})

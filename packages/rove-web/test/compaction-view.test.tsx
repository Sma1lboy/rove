import { afterAll, beforeEach, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"

const prevLocal = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
const prevWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
const fakeLocal = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
const fakeWindow = {
  location: { hash: "", pathname: "/", search: "" },
  history: { replaceState: () => {} },
  matchMedia: () => ({ matches: false }),
  setTimeout,
  clearTimeout,
}
function ensureGlobals(): void {
  if (typeof globalThis.localStorage === "undefined") {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: fakeLocal })
  }
  if (typeof globalThis.window === "undefined" || typeof globalThis.window.matchMedia !== "function") {
    Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: fakeWindow })
  }
}
ensureGlobals()
beforeEach(ensureGlobals)
afterAll(() => {
  if (prevLocal) Object.defineProperty(globalThis, "localStorage", prevLocal)
  else Reflect.deleteProperty(globalThis, "localStorage")
  if (prevWindow) Object.defineProperty(globalThis, "window", prevWindow)
  else Reflect.deleteProperty(globalThis, "window")
})

const { BotPanel } = await import("../src/bots/bot-panel.tsx")
const { doing, headlessLive, liveKey, turnProgress } = await import("../src/transcript/headless-live.ts")
const { locale } = await import("../src/i18n/index.ts")
const { useLiveChat } = await import("../src/transcript/transcript-live.tsx")
const { rememberTranscript } = await import("../src/lib/transcript-cache.ts")
const { openedWith, openingWords } = await import("../src/new-session/opening-session.ts")
const { leaveUnsent, outbox } = await import("../src/transcript/outbox-store.ts")
const { TranscriptView } = await import("../src/transcript/transcript-view.tsx")

function makeModel(task: TaskRow): AppModel {
  return {
    remote: createStore([]),
    tasks: createStore({ tasks: [task], gates: [] }),
    tabs: createStore({ [task.id]: [{ id: "tab-1", kind: "engine", engineAlive: true }] }),
    selection: createStore({ taskId: task.id, tabId: "tab-1" }),
    client: {
      conn: createStore({ state: "connecting", hello: null, failures: 0 }),
      on: () => () => {},
      onOpen: () => () => {},
      request: () => new Promise(() => {}),
    },
  } as unknown as AppModel
}

function LiveProbe({ model, task }: { model: AppModel; task: TaskRow }) {
  const res = useLiveChat({ model, task, active: true, entries: [], transcript: null })
  return (
    <div data-live={String(res.live)} data-compacting={String(res.compacting)}>
      {res.thread}
      {res.status}
    </div>
  )
}

test("compacting in progress renders a pulsing/shimmering row in chat, live status, and Working state in BotPanel", () => {
  const prevLocale = locale.get()
  const bot = {
    id: "BOT-COMPACT",
    label: "Tester",
    title: "Tester",
    repo: "/bots/tester",
    connector: "bot",
    rowStatus: { kind: "idle", since: 0 },
  } as TaskRow
  const model = makeModel(bot)
  try {
    headlessLive.set({
      [liveKey(bot.id, "tab-1")]: {
        pid: 1,
        engine: "claude",
        working: true,
        compacting: true,
        mode: "bypassPermissions",
        modes: ["default"],
        text: "",
        settled: "",
        tool: null,
        ask: null,
      },
    })
    doing.set({})

    locale.set("zh")
    const zhLive = renderToStaticMarkup(<LiveProbe model={model} task={bot} />)
    expect(zhLive).toContain('data-live="true"')
    expect(zhLive).toContain('data-compacting="true"')
    expect(zhLive).toContain('data-tp-part="compacting"')
    expect(zhLive).toContain("正在压缩上下文…")
    expect(zhLive).toContain('data-tp-part="live-status"')
    expect(zhLive).toContain('data-row-lead="running"')
    expect(zhLive).toContain("animate-dot")
    expect(zhLive).toContain("animate-shimmer")

    const zhPanel = renderToStaticMarkup(<BotPanel model={model} task={bot} />)
    expect(zhPanel).toContain("正在回复…")
    expect(zhPanel).toContain("正在压缩上下文…")
    expect(zhPanel).not.toContain("现在没有在跑的活。")

    locale.set("en")
    const enLive = renderToStaticMarkup(<LiveProbe model={model} task={bot} />)
    expect(enLive).toContain("Compacting context…")
    const enPanel = renderToStaticMarkup(<BotPanel model={model} task={bot} />)
    expect(enPanel).toContain("Replying…")
    expect(enPanel).toContain("Compacting context…")
  } finally {
    headlessLive.set({})
    doing.set({})
    locale.set(prevLocale)
  }
})

test("after compaction finishes, the persisted compaction divider shows once and compacting row clears", () => {
  const prevLocale = locale.get()
  const prevStorage = globalThis.localStorage
  const bot = {
    id: "BOT-COMPACTED",
    label: "Tester",
    title: "Tester",
    repo: "/bots/tester",
    connector: "bot",
    rowStatus: { kind: "idle", since: 0 },
  } as TaskRow
  const model = makeModel(bot)
  const reply = {
    source: "history",
    history: {
      firstIndex: 0,
      totalMessages: 3,
      messages: [
        { role: "user", timestamp: "2026-12-08T00:01:00.000Z", blocks: [{ type: "text", text: "hello" }] },
        {
          role: "system",
          timestamp: "2026-12-08T00:03:04.158Z",
          blocks: [{ type: "compaction", tokensBefore: 367_092 }],
        },
        { role: "assistant", timestamp: "2026-12-08T00:03:10.000Z", blocks: [{ type: "text", text: "done" }] },
      ],
    },
    cursor: "c1",
    olderCursor: null,
  }
  try {
    Object.assign(globalThis, {
      localStorage: {
        getItem: (key: string) =>
          key === "rove.web.transcript" ? JSON.stringify({ taskId: bot.id, tab: "tab-1", reply }) : null,
        setItem: () => {},
        removeItem: () => {},
      },
    })
    headlessLive.set({
      [liveKey(bot.id, "tab-1")]: {
        pid: 1,
        engine: "claude",
        working: false,
        compacting: false,
        mode: "bypassPermissions",
        modes: ["default"],
        text: "",
        settled: "",
        tool: null,
        ask: null,
      },
    })

    locale.set("zh")
    const html = renderToStaticMarkup(<TranscriptView model={model} task={bot} active />)
    expect(html).not.toContain('data-tp-part="compacting"')
    expect(html.match(/data-tp-part="compaction"/g)).toHaveLength(1)
    expect(html).toContain("已从 367k tokens 压缩上下文")

    locale.set("en")
    const enHtml = renderToStaticMarkup(<TranscriptView model={model} task={bot} active />)
    expect(enHtml.match(/data-tp-part="compaction"/g)).toHaveLength(1)
    expect(enHtml).toContain("Compacted from 367k tokens")

    const first = model.tabs.get()[bot.id]?.[0]
    if (!first) throw new Error("missing primary tab")
    model.tabs.set({ [bot.id]: [first, { ...first, id: "tab-2" }] })
    model.selection.set({ taskId: bot.id, tabId: "tab-2" })
    const other = renderToStaticMarkup(<TranscriptView model={model} task={bot} active />)
    expect(other).not.toContain("Compacted from 367k tokens")
    expect(other).not.toContain("hello")
  } finally {
    Object.assign(globalThis, { localStorage: prevStorage })
    headlessLive.set({})
    doing.set({})
    locale.set(prevLocale)
  }
})

test("every recently opened bot's conversation shows at once on a fresh page, not only the last one", () => {
  const prevStorage = globalThis.localStorage
  const bot = {
    id: "BOT-EARLIER",
    label: "Earlier",
    title: "Earlier",
    repo: "/bots/earlier",
    connector: "bot",
    rowStatus: { kind: "idle", since: 0 },
  } as TaskRow
  const said = (text: string) => ({
    source: "history",
    history: {
      firstIndex: 0,
      messages: [{ role: "assistant", timestamp: "2026-12-08T00:00:00.000Z", blocks: [{ type: "text", text }] }],
    },
    cursor: "c",
    olderCursor: null,
  })
  const kept = [
    { taskId: "BOT-LATER", tab: "tab-1", reply: said("later bot") },
    { taskId: bot.id, tab: "tab-1", reply: said("earlier bot") },
  ]
  try {
    Object.assign(globalThis, {
      localStorage: { getItem: () => JSON.stringify(kept), setItem: () => {}, removeItem: () => {} },
    })
    const html = renderToStaticMarkup(<TranscriptView model={makeModel(bot)} task={bot} active />)
    expect(html).toContain("earlier bot")
    expect(html).not.toContain("later bot")
  } finally {
    Object.assign(globalThis, { localStorage: prevStorage })
  }
})

test("the first message of a new session is on screen while it is being sent, before the engine has written any history", () => {
  const session = { id: "NEW-SESSION", label: "New", repo: "/r", engine: { protocol: "codex" } } as unknown as TaskRow
  rememberTranscript(session.id, { kind: "terminal", tail: ["engine start-up text"], said: true })
  const view = () => renderToStaticMarkup(<TranscriptView model={makeModel(session)} task={session} active />)
  try {
    expect(view()).toContain("engine start-up text")
    leaveUnsent(session.id, "tab-1", { text: "my first words", sending: true, at: Date.now() })
    const html = view()
    expect(html).toContain("my first words")
    expect(html).toContain('data-tp-part="unsent"')
    expect(html).not.toContain("engine start-up text")
  } finally {
    outbox.set({})
  }
})

test("the message a session was started with shows in Chat until the engine has history, and never hides what it asks", () => {
  const session = { id: "STARTED", label: "New", repo: "/r", engine: { protocol: "claude" } } as unknown as TaskRow
  const asks = { ...session, rowStatus: { kind: "needs-input" } } as unknown as TaskRow
  rememberTranscript(session.id, { kind: "terminal", tail: ["engine start-up text"] })
  const view = (task: TaskRow) => renderToStaticMarkup(<TranscriptView model={makeModel(task)} task={task} active />)
  try {
    openedWith(session.id, "my first words")
    expect(view(session)).toContain("my first words")
    expect(view(session)).not.toContain("engine start-up text")
    expect(view(asks)).toContain("engine start-up text")
  } finally {
    openingWords.set({})
  }
})

test("a new bot says it is getting ready, without a clock, until something was said in its chat", () => {
  const prevStorage = globalThis.localStorage
  const bot = {
    id: "BOT-NEW",
    label: "Star",
    repo: "/bots/star",
    connector: "bot",
    engine: { protocol: "claude" },
    rowStatus: { kind: "running" },
    tabStatus: { "tab-1": { kind: "running" } },
  } as unknown as TaskRow
  const at = new Date().toISOString()
  const said = (role: string, text: string) => ({ index: 0, role, at, text, tools: [] })
  const statusOf = (task: TaskRow, entries: readonly object[], text = "", begins: boolean | "loading" = true) => {
    const live = { working: true, text, settled: "", ask: null, error: null, tool: null, compacting: false }
    headlessLive.set({ [liveKey(task.id, "tab-1")]: live as never })
    function Probe() {
      const read = { entries: entries as never, transcript: null, begins: begins === "loading" ? undefined : begins }
      return useLiveChat({ model: makeModel(task), task, active: true, ...read }).status
    }
    return renderToStaticMarkup(<Probe />)
  }
  try {
    for (const entries of [[], [said("system", "[wake]")]]) {
      expect(statusOf(bot, entries)).toContain("Getting ready")
      expect(statusOf(bot, entries)).not.toContain("turn-time")
    }
    for (const entries of [[said("user", "hi")], [said("assistant", "Hello, I am Star.")]])
      expect(statusOf(bot, entries)).not.toContain("Getting ready")
    expect(statusOf(bot, [], "Hello")).not.toContain("Getting ready")
    const step = { callId: "c1", name: "Bash", summary: "ls", input: { command: "ls" } }
    const atWork = [{ index: 400, role: "assistant", at, text: "", tools: [step] }]
    const began = Date.now() - 90_000
    const progress = { startedAt: began, movedAt: Date.now(), phase: "tool" }
    turnProgress.set({ [liveKey(bot.id, "tab-1")]: { progress, skew: 0 } as never })
    expect(statusOf(bot, atWork)).toContain("Getting ready")
    expect(statusOf(bot, atWork, "", false)).not.toContain("Getting ready")
    expect(statusOf(bot, atWork, "", false)).toContain("turn-time")
    expect(statusOf(bot, [], "", "loading")).toBe("")
    expect(statusOf({ ...bot, connector: undefined } as TaskRow, [])).not.toContain("Getting ready")
    statusOf(bot, [])
    const reply = { source: "history", history: { firstIndex: 0, messages: [] }, cursor: "c", olderCursor: null }
    const kept = JSON.stringify([{ taskId: bot.id, tab: "tab-1", reply }])
    Object.assign(globalThis, { localStorage: { ...fakeLocal, getItem: () => kept } })
    const chat = renderToStaticMarkup(<TranscriptView model={makeModel(bot)} task={bot} active />)
    expect(chat).toContain("Getting ready")
    expect(chat).not.toContain("It has started")
  } finally {
    Object.assign(globalThis, { localStorage: prevStorage })
    turnProgress.set({})
    headlessLive.set({})
  }
})

test("a bot's words have their time above them from the start, as the saved ones do", () => {
  const bot = {
    id: "BOT-TIME",
    label: "Star",
    repo: "/b",
    connector: "bot",
    engine: { protocol: "claude" },
  } as unknown as TaskRow
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
  const said = (at: string) => ({ index: 0, role: "assistant", at, text: "Earlier", tools: [] })
  const threadOf = (task: TaskRow, entries: readonly object[]) => {
    const live = { working: true, text: "Hello, I am Star.", settled: "", ask: null, error: null, tool: null }
    headlessLive.set({ [liveKey(task.id, "tab-1")]: { ...live, compacting: false } as never })
    const Probe = () =>
      useLiveChat({ model: makeModel(task), task, active: true, entries: entries as never, transcript: null }).thread
    return renderToStaticMarkup(<Probe />)
  }
  const times = (html: string) => html.match(/Today \d/g)?.length ?? 0
  try {
    expect(times(threadOf(bot, []))).toBe(1)
    expect(threadOf(bot, []).indexOf("Today")).toBeLessThan(threadOf(bot, []).indexOf("live-text"))
    expect(times(threadOf(bot, [said(ago(600))]))).toBe(1)
    expect(times(threadOf(bot, [said(ago(1))]))).toBe(0)
    expect(times(threadOf({ ...bot, connector: undefined } as TaskRow, []))).toBe(0)
  } finally {
    headlessLive.set({})
  }
})

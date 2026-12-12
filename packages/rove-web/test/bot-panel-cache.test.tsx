import { afterAll, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { BotPanel } from "../src/bot-panel.tsx"
import { botFaces } from "../src/bots.ts"
import { ContextReading } from "../src/context-view.tsx"
import { doing, headlessLive, liveKey } from "../src/headless-live.ts"
import { locale } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"

const before = globalThis.sessionStorage
afterAll(() => void Object.assign(globalThis, { sessionStorage: before }))

test("each panel read has its own cache slot, and a wrong-shaped one does not crash the panel", () => {
  const keys: string[] = []
  Object.assign(globalThis, {
    sessionStorage: {
      getItem: (key: string) => {
        keys.push(key)
        return key.includes("bots.files") ? '{"on":true}' : null
      },
    },
  })
  const model = { tasks: createStore(null) } as unknown as AppModel
  const task = { id: "T1", label: "bot", repo: "/r" } as TaskRow
  expect(() => renderToStaticMarkup(<BotPanel model={model} task={task} />)).not.toThrow()
  expect(keys.length).toBeGreaterThan(1)
  expect(new Set(keys).size).toBe(keys.length)
})

test("bot panel activity follows the selected engine in this bot only", () => {
  const task = {
    id: "alfred",
    label: "Alfred",
    repo: "/bots/alfred",
    connector: "bot",
    engine: { id: "claude", name: "Claude" },
    model: "primary-model",
  } as TaskRow
  const selection = createStore({ taskId: task.id, tabId: "tab-2" })
  const tabs = ["tab-1", "tab-2"].map((id) => ({ id, kind: "engine" }))
  const model = {
    tasks: createStore({ tasks: [task], gates: [] }),
    tabs: createStore({ [task.id]: tabs }),
    selection,
  } as unknown as AppModel
  const previous = headlessLive.get()
  try {
    const live = {
      pid: 1,
      engine: "claude",
      working: true,
      mode: "default",
      modes: ["default"],
      text: "",
      settled: "",
      ask: null,
    } as const
    headlessLive.set({
      [liveKey(task.id, "tab-1")]: { ...live, tool: "Primary activity" },
      [liveKey(task.id, "tab-2")]: { ...live, tool: "Secondary activity" },
    })
    const render = () => renderToStaticMarkup(<BotPanel model={model} task={task} />)
    expect(render()).toContain("Secondary activity")
    expect(render()).not.toContain("Primary activity")
    expect(render()).not.toContain("primary-model")
    selection.set({ taskId: "other", tabId: "tab-2" })
    expect(render()).toContain("Primary activity")
  } finally {
    headlessLive.set(previous)
  }
})

test("Working on shows plain-word action and active dispatched workers, and empty copy only when both are empty", () => {
  const prevLocale = locale.get()
  locale.set("en")
  try {
    const bot = {
      id: "BOT-1",
      label: "Alfred",
      title: "Alfred",
      repo: "/bots/alfred",
      rowStatus: { kind: "running", since: 0 },
    } as TaskRow
    const activeWorker = {
      id: "W-ACTIVE-999",
      label: "Fix login timeout",
      title: "Fix login timeout",
      repo: "/work/app",
      status: "in_progress",
      deleting: false,
      pr: null,
      dispatcherTaskId: "BOT-1",
      rowStatus: { kind: "running", since: 0 },
    } as TaskRow
    const doneWorker = {
      id: "W-DONE-888",
      label: "Already done task",
      title: "Already done task",
      repo: "/work/app",
      status: "done",
      deleting: false,
      pr: null,
      dispatcherTaskId: "BOT-1",
      rowStatus: { kind: "idle", since: 0 },
    } as TaskRow
    const peer = { id: "T-BOT2", label: "bot2", title: "bot2", repo: "/bots/bot2" } as TaskRow
    const model = {
      tasks: createStore({
        tasks: [bot, activeWorker, doneWorker, peer],
        gates: [{ id: "g-1", taskId: "W-ACTIVE-999", status: "open", question: "Proceed?", options: [] }],
      }),
      tabs: createStore({ "BOT-1": [{ id: "tab-1", kind: "engine" }] }),
    } as unknown as AppModel

    headlessLive.set({
      [liveKey("BOT-1", "tab-1")]: {
        pid: 1,
        engine: "claude",
        working: true,
        mode: "bypassPermissions",
        modes: ["default"],
        text: "",
        settled: "",
        tool: 'Bash rove api send --task-id T-BOT2 --prompt "check status"',
        ask: null,
      },
    })
    doing.set({})

    const workingHtml = renderToStaticMarkup(<BotPanel model={model} task={bot} />)
    expect(workingHtml).toContain("Messaging bot2")
    expect(workingHtml).not.toContain("Putting it together")
    expect(workingHtml).toContain("Fix login timeout")
    expect(workingHtml).not.toContain("W-ACTIVE-999")
    expect(workingHtml).not.toContain("Already done task")
    expect(workingHtml).not.toContain("Nothing running.")

    headlessLive.set({
      [liveKey("BOT-1", "tab-1")]: {
        pid: 1,
        engine: "claude",
        working: false,
        mode: "bypassPermissions",
        modes: ["default"],
        text: "",
        settled: "",
        tool: null,
        ask: null,
      },
    })
    const idleWithWorkerHtml = renderToStaticMarkup(
      <BotPanel model={model} task={{ ...bot, rowStatus: { kind: "idle", since: 0 } }} />,
    )
    expect(idleWithWorkerHtml).toContain("Fix login timeout")
    expect(idleWithWorkerHtml).not.toContain("Nothing running.")

    const idleEmptyModel = {
      tasks: createStore({ tasks: [bot, doneWorker], gates: [] }),
      tabs: createStore({ "BOT-1": [{ id: "tab-1", kind: "engine" }] }),
    } as unknown as AppModel
    const idleEmptyHtml = renderToStaticMarkup(
      <BotPanel model={idleEmptyModel} task={{ ...bot, rowStatus: { kind: "idle", since: 0 } }} />,
    )
    expect(idleEmptyHtml).toContain("Nothing running.")
    expect(idleEmptyHtml).toContain(">Working on</h3>")
    expect(idleEmptyHtml).toContain(">Routines</h3>")
    expect(idleEmptyHtml).not.toContain("tabler-icon-clock")
    locale.set("zh")
    const zhHtml = renderToStaticMarkup(
      <BotPanel model={idleEmptyModel} task={{ ...bot, rowStatus: { kind: "idle", since: 0 } }} />,
    )
    expect(zhHtml).toContain(">正在做</h3>")
    expect(zhHtml).toContain(">例行任务</h3>")

    const mixedModel = {
      tasks: createStore({
        tasks: [
          { ...bot, rowStatus: { kind: "idle", since: 0 } },
          {
            id: "W-STANDING",
            label: "Preview deploy session",
            title: "Preview deploy session",
            repo: "/work/app",
            status: "in_progress",
            deleting: false,
            pr: null,
            report: null,
            dispatcherTaskId: "BOT-1",
            rowStatus: { kind: "unseen", since: 0 },
          },
          {
            id: "W-ERR",
            label: "Crashed migration",
            title: "Crashed migration",
            repo: "/work/app",
            status: "in_progress",
            deleting: false,
            pr: null,
            report: null,
            dispatcherTaskId: "BOT-1",
            rowStatus: { kind: "attention", reason: "dead", since: 0 },
          },
          {
            id: "W-STOP-PR",
            label: "Bump stripe SDK",
            title: "Bump stripe SDK",
            repo: "/work/app",
            status: "in_progress",
            deleting: false,
            pr: { number: 236, lifecycle: "open", checkState: "passing" },
            report: null,
            dispatcherTaskId: "BOT-1",
            rowStatus: { kind: "idle", since: 0 },
          },
          {
            id: "W-PERM",
            label: "Needs tool approval",
            title: "Needs tool approval",
            repo: "/work/app",
            status: "in_progress",
            deleting: false,
            pr: null,
            report: null,
            dispatcherTaskId: "BOT-1",
            rowStatus: { kind: "needs-input", since: 0 },
          },
          {
            id: "W-MERGED",
            label: "Already merged PR",
            title: "Already merged PR",
            repo: "/work/app",
            status: "in_progress",
            deleting: false,
            pr: { number: 99, lifecycle: "merged", checkState: "passing" },
            report: null,
            dispatcherTaskId: "BOT-1",
            rowStatus: { kind: "idle", since: 0 },
          },
        ],
        gates: [],
      }),
      tabs: createStore({ "BOT-1": [{ id: "tab-1", kind: "engine" }] }),
    } as unknown as AppModel

    locale.set("en")
    const mixedEn = renderToStaticMarkup(
      <BotPanel model={mixedModel} task={{ ...bot, rowStatus: { kind: "idle", since: 0 } }} />,
    )
    expect(mixedEn).not.toContain("Already merged PR")
    expect(mixedEn).toContain("Nothing running.")
    expect(mixedEn).toContain("Crashed migration")
    expect(mixedEn).toContain("engine exited")
    expect(mixedEn).toContain("Needs you")
    expect(mixedEn).toContain("Needs tool approval")
    expect(mixedEn).toContain("2 stopped")
    expect(mixedEn).toContain('aria-expanded="false"')
    expect(mixedEn).toContain("Preview deploy session")
    expect(mixedEn).toContain("Bump stripe SDK")
    expect(mixedEn).toContain("#236")
    expect(mixedEn.indexOf("Crashed migration")).toBeLessThan(mixedEn.indexOf("Working on"))
    expect(mixedEn.indexOf("Needs tool approval")).toBeLessThan(mixedEn.indexOf("Working on"))

    locale.set("zh")
    const mixedZh = renderToStaticMarkup(
      <BotPanel model={mixedModel} task={{ ...bot, rowStatus: { kind: "idle", since: 0 } }} />,
    )
    expect(mixedZh).toContain("引擎已退出")
    expect(mixedZh).toContain("2 个已停下")
  } finally {
    headlessLive.set({})
    doing.set({})
    locale.set(prevLocale)
  }
})

test("a connector that belongs to one bot is switched on in that bot's panel only", () => {
  const kept: Record<string, unknown> = {
    "connectors.chat {}": { connectors: ["lark", "weixin"].map((id) => ({ id, connected: true, botTaskId: "B-1" })) },
    "github.status {}": { status: { account: "demo-dev" } },
  }
  Object.assign(globalThis, {
    sessionStorage: {
      getItem: (key: string) => JSON.stringify(kept[key.replace("rove.web.botPanel.", "")] ?? null),
    },
  })
  const prevLocale = locale.get()
  locale.set("en")
  try {
    const bots = ["B-1", "B-2"].map((id) => ({ id, label: id, title: id, repo: `/bots/${id}` }) as TaskRow)
    const model = { tasks: createStore({ tasks: bots, gates: [] }), tabs: createStore({}) } as unknown as AppModel
    const on = (task: TaskRow, name: string): boolean => {
      const html = renderToStaticMarkup(<BotPanel model={model} task={task} />)
      const sw = html.match(new RegExp(`<button[^>]*aria-label="[^"]*${name}"[^>]*>`))?.[0] ?? ""
      expect(sw).toContain('role="switch"')
      return sw.includes('aria-checked="true"')
    }
    const [owner, other] = bots as [TaskRow, TaskRow]
    botFaces.set({ "B-1": { images: {}, off: ["lark", "weixin"] } })
    for (const name of ["Lark", "WeChat"]) expect([on(owner, name), on(other, name)]).toEqual([true, false])
    expect([on(owner, "GitHub"), on(other, "GitHub")]).toEqual([true, true])
    expect(renderToStaticMarkup(<BotPanel model={model} task={other} />)).toContain("Goes to B-1")
  } finally {
    botFaces.set({})
    locale.set(prevLocale)
  }
})

test("compact context reports tokens without inventing a percentage for an unknown window", () => {
  const prev = locale.get()
  locale.set("en")
  try {
    const meter = {
      used: 12000,
      window: null,
      percent: null,
      approximate: true,
      rows: [{ key: "used", tokens: 12000, share: 100 }],
    }
    const html = renderToStaticMarkup(<ContextReading compact meter={meter} />)
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain("~12k used")
    expect(html).not.toContain("100% used")
  } finally {
    locale.set(prev)
  }
})

test("the bot panel reports an interrupted engine and only promises automatic resume when scheduled", () => {
  const previous = locale.get()
  const model = { tasks: createStore(null) } as unknown as AppModel
  const panel = (reason: "dead" | "rate_limited", autoResumes = false) => {
    const task = {
      id: "T-LIMIT",
      label: "Yuzu",
      repo: "/bots/yuzu",
      rowStatus: { kind: "attention", reason, since: 1, autoResumes },
    } as TaskRow
    return renderToStaticMarkup(<BotPanel model={model} task={task} />)
  }
  try {
    locale.set("en")
    expect(panel("dead")).toContain("engine exited")
    expect(panel("rate_limited")).toContain("rate limited")
    expect(panel("rate_limited")).not.toContain("auto-resume")
    expect(panel("rate_limited", true)).toContain("Rate limited · auto-resume")
    locale.set("zh")
    expect(panel("rate_limited", true)).toContain("限流，稍后自动继续")
  } finally {
    locale.set(previous)
  }
})

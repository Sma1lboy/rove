import { afterAll, afterEach, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../src/model.ts"

const g = globalThis as Record<string, unknown>
const names = ["window", "localStorage", "CSS"] as const
const before = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
const give = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
give("localStorage", { getItem: () => null, setItem() {}, removeItem() {} })
give("window", {
  innerWidth: 390,
  setTimeout,
  matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
})
g.CSS ??= { supports: () => true }

const bots = await import("../src/bots/bot-phone.tsx")
const { narrowBackTo, narrowView, openNarrowView, viewBehind } = await import("../src/panels/panel-layout.ts")
const { columnOf } = await import("../src/panels/panel-model.ts")
const { applyPanelPush, keptPanel, openBrowser } = await import("../src/panels/panel-state.ts")
const { createStore } = await import("../src/store.ts")
afterAll(() => {
  for (const [name, had] of before)
    if (had) Object.defineProperty(globalThis, name, had)
    else Reflect.deleteProperty(globalThis, name)
})

const named = (id: string, more: object = {}) =>
  ({ id, title: id, label: id, repo: "", kind: "dir", connector: "bot", ...more }) as unknown as TaskRow
const bot = named("bot-1")
const pushed = named("bot-2")
const far = named("bot-3", { machine: { id: "deck", label: "Deck" } })
const other = named("bot-4")
function modelWith(spaces: readonly string[], unread = false): AppModel {
  const take = new Map<string, (data: unknown) => void>()
  const client = {
    on: (name: string, fn: (data: unknown) => void) => void take.set(name, fn),
    onOpen: () => () => {},
    request: async () => ({}),
  }
  const model = {
    client,
    selection: createStore({ taskId: "bot-1", tabId: "tab-1" }),
    tasks: createStore({
      tasks: [bot, pushed, far, other],
      attention: unread ? [{ taskId: "bot-4", tabId: "tab-9", state: "turn_complete", unread: true, at: 1 }] : [],
    }),
    tabs: createStore({ "bot-4": [{ id: "tab-9", kind: "engine" }] }),
    remote: createStore([]),
  } as unknown as AppModel
  renderToStaticMarkup(<bots.PhoneBotButton model={model} task={bot} />)
  take.get("spaces")?.({ spaces: spaces.map((title) => ({ space: title, title, placement: ["chat"] })) })
  return model
}
const buttons = (model: AppModel, task: TaskRow) =>
  [...renderToStaticMarkup(<bots.PhoneBotButton model={model} task={task} />).matchAll(/data-nav="([^"]+)"/g)].map(
    ([, kind]) => kind,
  )
const items = (model: AppModel, task: TaskRow) => bots.phoneBotItems(model, task, "tab-1", narrowView.get())
const labels = (model: AppModel, task: TaskRow) => items(model, task).map((item) => item.label)

afterEach(() => {
  openNarrowView("bot-1", "tab-1")
})

test.each([[[]], [["Notes"]], [["Notes", "Board", "Wiki"]]])(
  "with %p pinned above the chat, a bot's header has Files and one menu",
  (spaces) => {
    const model = modelWith(spaces)
    expect(buttons(model, bot)).toEqual(["bot-files", "bot-more"])
    expect(labels(model, bot)).toEqual([
      "New conversation",
      "Browser",
      ...spaces.map((title) => `Open “${title}” for this session`),
    ])
  },
)

test("another bot's unread reply stands beside them, not in the menu", () => {
  expect(buttons(modelWith([], true), bot)).toEqual(["bot-reply", "bot-files", "bot-more"])
})

test("a bot on another computer is offered its Browser, but no new conversation", () => {
  const model = modelWith([])
  expect(buttons(model, far)).toEqual(["bot-files", "bot-more"])
  expect(labels(model, far)).toEqual(["Browser"])
})

test("Browser opens on the last page of that bot, and Back returns to the chat", () => {
  const model = modelWith([])
  openNarrowView("bot-1", "tab-1")
  openBrowser("bot-1", "http://localhost:8787/game/")
  narrowBackTo("bot-1", viewBehind("bot-1", true) ?? "terminal")
  expect(narrowView.get()).toBe("terminal")
  items(model, bot)
    .find((item) => item.label === "Browser")
    ?.run?.()
  expect(narrowView.get()).toBe("browser")
  expect(JSON.stringify(columnOf(keptPanel("bot-1"), "browser"))).toContain("http://localhost:8787/game/")
  expect(labels(model, bot)).not.toContain("Browser")
  expect(viewBehind("bot-1", true)).toBe("terminal")
})

test("a page an agent pushes waits in Browser and does not take the phone's screen", () => {
  const model = modelWith([])
  openNarrowView("bot-2", "tab-1")
  applyPanelPush({ taskId: "bot-2", view: "browser", url: "http://localhost:8787/new/", at: 1 }, "bot-2")
  expect(narrowView.get()).toBe("terminal")
  items(model, pushed)
    .find((item) => item.label === "Browser")
    ?.run?.()
  expect(narrowView.get()).toBe("browser")
  expect(JSON.stringify(columnOf(keptPanel("bot-2"), "browser"))).toContain("http://localhost:8787/new/")
})

import { afterAll, expect, test } from "bun:test"
import type { ReactElement } from "react"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"

const before = (["localStorage", "window"] as const).map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
)
afterAll(() => {
  for (const [key, descriptor] of before) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})
const stored = new Map<string, string>()
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  writable: true,
  value: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  },
})
Object.defineProperty(globalThis, "window", {
  configurable: true,
  writable: true,
  value: { innerWidth: 390, matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) },
})

const { createStore } = await import("../src/store.ts")
const { renderMention } = await import("../src/transcript/mentions.tsx")
const { backLabel, narrowBack, returnFromLink, trackNav } = await import("../src/shell/nav-history.ts")
const { narrowView } = await import("../src/panels/panel-layout.ts")
const { narrowPane } = await import("../src/shell/layout.ts")
const { openFile } = await import("../src/panels/panel-state.ts")

const work = { id: "T1", title: "Code review", label: "Code review", repo: "/r/rove" } as unknown as TaskRow
const other = { id: "T2", title: "Other", label: "Other", repo: "/r/else" } as unknown as TaskRow
const bot = {
  id: "B1",
  title: "Rove",
  label: "Rove",
  repo: "/h/.rove/bots/rove",
  connector: "bot",
} as unknown as TaskRow
const rows = { tasks: [work, other, bot], gates: [], attention: [] } as unknown as TasksPayload

function phone(link = "rove://file/r/rove/.scratch/report.md") {
  const selection = createStore<{ taskId: string | null; tabId: string | null }>({ taskId: "B1", tabId: "chat-tab" })
  const model = {
    selection,
    tasks: createStore(rows),
    select: (taskId: string, tabId: string | null = null) => selection.set({ taskId, tabId }),
  }
  trackNav(model as never)
  narrowView.set("terminal")
  narrowPane.set("workspace")
  const badge = renderMention(link, {
    rows,
    model: model as never,
    taskId: "B1",
  }) as ReactElement<{ onClick: () => void }>
  badge.props.onClick()
  return model
}

test("a file named in a bot's chat opens in the session that holds it, and back returns to that chat", () => {
  const model = phone()
  expect(model.selection.get().taskId).toBe("T1")
  expect(returnFromLink(model as never)).toBe(true)
  expect(model.selection.get()).toEqual({ taskId: "B1", tabId: "chat-tab" })
  expect(returnFromLink(model as never)).toBe(false)
})

test("once the person has moved on, back on that session goes to the list again", () => {
  const model = phone()
  model.select("T2")
  model.select("T1")
  expect(returnFromLink(model as never)).toBe(false)
})

test("back from a bot's own file opened in its chat returns to the chat, named for it", () => {
  const model = phone("rove://file/h/.rove/bots/rove/SOUL.md")
  expect(model.selection.get()).toEqual({ taskId: "B1", tabId: "chat-tab" })
  expect(narrowView.get()).toBe("browser")
  expect(backLabel()).toBe("Rove")
  narrowBack()
  expect(narrowView.get()).toBe("terminal")
  expect(narrowPane.get()).toBe("workspace")
  narrowBack()
  expect(narrowPane.get()).toBe("sidebar")
})

test("a bot's file opened some other way still goes back to the list", () => {
  const model = phone("rove://file/h/.rove/bots/rove/SOUL.md")
  narrowView.set("terminal")
  openFile("B1", "SOUL.md")
  expect(model.selection.get().taskId).toBe("B1")
  narrowBack()
  expect(narrowPane.get()).toBe("sidebar")
})

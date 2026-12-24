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
const { backLabel, backsToList, followLinkTo, narrowBack, trackNav } = await import("../src/shell/nav-history.ts")
const { narrowView, openNarrowView, pickNarrowView } = await import("../src/panels/panel-layout.ts")
const { narrowPane } = await import("../src/shell/layout.ts")
const { flushPanelsStorage, openFile } = await import("../src/panels/panel-state.ts")
const { fileReader } = await import("../src/browser/file-home.ts")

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
    remote: createStore([]),
    preparing: createStore(null),
    hasLiveTasks: () => true,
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

test("a file only another session can read opens beside the chat, read through that session", () => {
  const model = phone()
  expect(model.selection.get()).toEqual({ taskId: "B1", tabId: "chat-tab" })
  expect(narrowView.get()).toBe("browser")
  flushPanelsStorage()
  const saved = JSON.parse(stored.get("rove.web.panels") ?? "{}")
  expect(JSON.stringify(saved.B1)).toContain('"file:/r/rove/.scratch/report.md"')
  expect(saved.T1).toBeUndefined()
  expect(fileReader("B1", "/r/rove/.scratch/report.md", rows.tasks)).toEqual({
    taskId: "T1",
    path: ".scratch/report.md",
  })
  expect(fileReader("B1", "SOUL.md", rows.tasks)).toEqual({ taskId: "B1", path: "SOUL.md" })
  expect(fileReader("B1", "/nowhere/x.md", rows.tasks)).toEqual({ taskId: "B1", path: "/nowhere/x.md" })
  expect(backLabel()).toBe("Rove")
  narrowBack()
  expect(narrowView.get()).toBe("terminal")
  expect(model.selection.get()).toEqual({ taskId: "B1", tabId: "chat-tab" })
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

test("back from a file opened in the Files view returns to Files, also after opening another from there", () => {
  const model = phone()
  narrowView.set("files")
  for (const path of ["a.md", "b.md"]) {
    followLinkTo(model as never, "B1")
    openFile("B1", path)
  }
  expect(narrowView.get()).toBe("browser")
  narrowBack()
  expect(narrowView.get()).toBe("files")
})

test("a tab reopened on a file from an older version goes back to the chat, and stays there when opened again", () => {
  phone()
  stored.set("rove.web.phoneView", JSON.stringify({ "B1::chat-tab": "browser" }))
  openNarrowView("B1", "chat-tab")
  expect(narrowView.get()).toBe("browser")
  expect(backsToList()).toBe(false)
  narrowBack()
  expect(narrowView.get()).toBe("terminal")
  expect(narrowPane.get()).toBe("workspace")
  expect(backsToList()).toBe(true)
  openNarrowView("T2", "tab-1")
  openNarrowView("B1", "chat-tab")
  expect(narrowView.get()).toBe("terminal")
})

test("a session goes back to the view it was used in, also after a reload", () => {
  stored.delete("rove.web.phoneView")
  const model = phone()
  model.select("T1", "tab-1")
  openNarrowView("T1", "tab-1")
  pickNarrowView("T1", "tab-1", "chat")
  openFile("T1", "a.md")
  openNarrowView("T1", "tab-1")
  expect(narrowView.get()).toBe("browser")
  narrowBack()
  expect(narrowView.get()).toBe("chat")
})

const comeBack = () => {
  openNarrowView("T2", "tab-1")
  expect(narrowView.get()).toBe("terminal")
  openNarrowView("B1", "chat-tab")
  return narrowView.get()
}

test("a tab left on a file opens on that file again, and one taken back to the chat stays on the chat", () => {
  stored.delete("rove.web.phoneView")
  const model = phone()
  openNarrowView("B1", "chat-tab")
  followLinkTo(model as never, "B1")
  openFile("B1", "a.md")
  expect(comeBack()).toBe("browser")

  pickNarrowView("B1", "chat-tab", "chat")
  expect(comeBack()).toBe("chat")

  followLinkTo(model as never, "B1")
  openFile("B1", "a.md")
  narrowBack()
  expect(narrowView.get()).toBe("chat")
  expect(comeBack()).toBe("chat")
})

test("a file opened in another session is not remembered for the one on screen", () => {
  stored.delete("rove.web.phoneView")
  openNarrowView("B1", "chat-tab")
  openFile("T1", "a.md")
  expect(comeBack()).toBe("terminal")
})

test("when the view cannot be saved, the next back still goes further back", () => {
  stored.delete("rove.web.phoneView")
  phone()
  openNarrowView("B1", "chat-tab")
  pickNarrowView("B1", "chat-tab", "files")
  openFile("B1", "a.md")
  const set = localStorage.setItem
  localStorage.setItem = () => {
    throw new Error("full")
  }
  expect(narrowBack).toThrow("full")
  localStorage.setItem = set
  expect(narrowView.get()).toBe("files")
  narrowBack()
  expect(narrowView.get()).toBe("terminal")
})

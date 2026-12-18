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
const { returnFromLink } = await import("../src/shell/nav-history.ts")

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

function phone() {
  const selection = createStore<{ taskId: string | null; tabId: string | null }>({ taskId: "B1", tabId: "chat-tab" })
  const model = {
    selection,
    select: (taskId: string, tabId: string | null = null) => selection.set({ taskId, tabId }),
  }
  const badge = renderMention("rove://file/r/rove/.scratch/report.md", {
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

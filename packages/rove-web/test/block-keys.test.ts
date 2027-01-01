import { afterAll, expect, test } from "bun:test"
import type { AppModel } from "../src/model.ts"

const before = (["localStorage", "window"] as const).map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
)
afterAll(() => {
  for (const [key, descriptor] of before) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})
const give = (key: string, value: unknown) =>
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
give("localStorage", { getItem: () => null, setItem() {}, removeItem() {} })
give("window", {
  innerWidth: 1440,
  requestAnimationFrame: () => 0,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
})
const { activate, leafOf, leafWith, leavesOf, newBlocks, place } = await import("../src/blocks/block-model.ts")
const { blockSize, blocksOf, setBlocks } = await import("../src/blocks/block-state.ts")
const { closeBlockTab, gotoBlockTab, stepBlockTab } = await import("../src/blocks/block-keys.ts")
const { keptPanel, openBrowser, showPanel, togglePanel } = await import("../src/panels/panel-state.ts")
const { showChat } = await import("../src/transcript/transcript-focus.ts")
const { drawnRoot } = await import("../src/blocks/block-layout.ts")
const { isPanelDismissed } = await import("../src/panels/panel-marks.ts")

const picked: string[] = []
const closed: string[] = []
const model = {
  selection: { get: () => ({ taskId: "K", tabId: "tab-1" }) },
  tasks: { get: () => ({ tasks: [] }) },
  remote: { get: () => [] },
  tabs: { get: () => ({ K: [{ id: "tab-1" }, { id: "tab-2" }] }) },
  select: (_task: string, tab: string) => void picked.push(tab),
  closeTab: async (_task: string, tab: string) => void closed.push(tab),
} as unknown as AppModel
const shown = (tab: string) => leafWith(blocksOf("K"), tab)?.active
const held = () => leafOf(blocksOf("K"), blocksOf("K").focus)?.active

test("the tab keys move through the block that has the focus and leave the other blocks alone", () => {
  const side = place(newBlocks(["term:tab-1", "term:tab-2"]), "files", "side")
  const start = place(side, "diff", { leaf: leafWith(side, "files")?.id ?? "" })
  setBlocks("K", activate(activate(start, "files"), "term:tab-1"), false)

  expect(stepBlockTab(model, 1)).toBe(true)
  expect(held()).toBe("term:tab-2")
  stepBlockTab(model, 1)
  expect(held()).toBe("term:tab-1")
  gotoBlockTab(model, 1)
  expect(held()).toBe("term:tab-2")
  expect(picked).toEqual(["tab-2", "tab-1", "tab-2"])
  expect(shown("files")).toBe("files")

  setBlocks("K", activate(blocksOf("K"), "files"), false)
  stepBlockTab(model, -1)
  expect(held()).toBe("diff")
  expect(shown("term:tab-2")).toBe("term:tab-2")
  expect(picked).toHaveLength(3)
})

test("the close key closes the focused block's tab: a view there, a session tab in the session's block", () => {
  closeBlockTab(model)
  expect(isPanelDismissed("K", "diff")).toBe(true)
  expect(closed).toEqual([])

  setBlocks("K", activate(blocksOf("K"), "term:tab-2"), false)
  closeBlockTab(model)
  expect(closed).toEqual(["tab-2"])
})

test("a session with no layout yet leaves the keys to the session's own tabs", () => {
  const other = { ...model, selection: { get: () => ({ taskId: "NEW", tabId: "tab-1" }) } } as unknown as AppModel
  expect(stepBlockTab(other, 1)).toBe(false)
  expect(gotoBlockTab(other, 0)).toBe(false)
  expect(closeBlockTab(other)).toBe(false)
})

test("in a window where a page covers the rest, showing Files or the chat brings it to the front and closes nothing", () => {
  const inFront = () => leavesOf(drawnRoot(blocksOf("F"), blockSize.get())).map((leaf) => leaf.active)
  showPanel("F", "files")
  openBrowser("F", "http://localhost:4010/")
  const wide = place(place(newBlocks(["chat:tab-1"]), "files", "side"), "page:t1", "side")
  setBlocks("F", activate(wide, "page:t1"), false)

  blockSize.set({ w: 660, h: 800 })
  expect(inFront()).toEqual(["chat:tab-1", "page:t1"])
  togglePanel("F", "files")
  expect(inFront()).toEqual(["chat:tab-1", "files"])
  togglePanel("F", "files")
  expect(keptPanel("F").columns.map((column) => column.kind)).toEqual(["browser"])

  blockSize.set({ w: 538, h: 800 })
  setBlocks("F", activate(wide, "page:t1"), false)
  showChat("F")
  expect(inFront()).toEqual(["chat:tab-1"])
  blockSize.set(null)
})

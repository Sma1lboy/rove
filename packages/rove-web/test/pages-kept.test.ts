import { afterAll, beforeEach, expect, test } from "bun:test"
import { MAX_TABS, newTab } from "../src/browser/browser-tabs.ts"

const kept = new Map<string, string>()
const before = (["localStorage", "window"] as const).map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
)
const give = (key: string, value: unknown) =>
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
give("localStorage", {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
  removeItem: (key: string) => void kept.delete(key),
})
give("window", {
  innerWidth: 1440,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
})
beforeEach(() => {
  kept.clear()
  kept.set("rove.web.panelOpen", "1")
})
afterAll(() => {
  for (const [key, was] of before)
    if (was) Object.defineProperty(globalThis, key, was)
    else Reflect.deleteProperty(globalThis, key)
})

type Panels = typeof import("../src/panels/panel-state.ts")
type Kept = typeof import("../src/blocks/block-state.ts")
let windows = 0
const openWindow = async () => (await import(`../src/panels/panel-state.ts?window-${++windows}`)) as Panels
const openBlocks = async () => (await import(`../src/blocks/block-state.ts?window-${++windows}`)) as Kept
const pages = (one: Panels) =>
  one.keptPanel("T").columns.flatMap((col) => (col.kind === "browser" ? col.tabs.map((tab) => tab.urls[0]) : []))
const idOf = (one: Panels, url: string) =>
  one
    .keptPanel("T")
    .columns.flatMap((col) => (col.kind === "browser" ? col.tabs : []))
    .find((tab) => tab.urls[0] === url)?.id ?? ""

test("a page opened in one window is there after a reload although another window saved the session since", async () => {
  const [one, two] = [await openWindow(), await openWindow()]
  one.openBrowser("T", "http://localhost:1/")
  two.showPanel("T", "files")
  two.openBrowser("T", "http://localhost:2/")
  one.openBrowser("T", "http://localhost:3/")
  const again = await openWindow()
  expect(pages(again).sort()).toEqual(["http://localhost:1/", "http://localhost:2/", "http://localhost:3/"])
  expect(again.keptPanel("T").columns.map((col) => col.kind)).toContain("files")
})

test("a page closed in one window does not come back through another that still shows it", async () => {
  const first = await openWindow()
  first.openBrowser("T", "http://localhost:1/")
  first.openBrowser("T", "http://localhost:2/")
  const [one, two] = [await openWindow(), await openWindow()]
  one.closeBrowserTab("T", idOf(one, "http://localhost:1/"))
  two.showPanel("T", "files")
  two.openBrowser("T", "http://localhost:3/")
  expect(pages(await openWindow()).sort()).toEqual(["http://localhost:2/", "http://localhost:3/"])
})

test("picking a tab in one window leaves the arrangement another window made since", async () => {
  const { activate, leavesOf, newBlocks, place, splitRoot } = await import("../src/blocks/block-model.ts")
  const start = place(place(newBlocks(["chat:tab-1"]), "files", "side"), "diff", { leaf: "b2" })
  ;(await openBlocks()).setBlocks("T", start)
  const [one, two] = [await openBlocks(), await openBlocks()]
  one.setBlocks("T", splitRoot(place(start, "page:t1", "side"), "page:t1", "left"))
  two.editBlocks("T", (now) => activate(now, "files"))
  const leaves = leavesOf((await openBlocks()).blocksOf("T").root)
  expect(leaves.map((leaf) => leaf.tabs)).toEqual([["page:t1"], ["chat:tab-1"], ["files", "diff"]])
  expect(leaves[2]?.active).toBe("files")
})

test("one page too many closes the one not looked at for longest, never one that stands in front of a block", async () => {
  const { leafWith, newBlocks, place, splitOff } = await import("../src/blocks/block-model.ts")
  const { setBlocks } = await import("../src/blocks/block-state.ts")
  const one = await openWindow()
  for (let i = 1; i <= MAX_TABS; i++) one.openBrowser("T", `http://localhost:${i}/`)
  const all = Array.from({ length: MAX_TABS }, (_, i) => `page:t${i + 1}`)
  let blocks = newBlocks(["chat:tab-1"])
  for (const id of all) blocks = place(blocks, id, "side")
  setBlocks("T", splitOff(blocks, "page:t1", leafWith(blocks, "page:t2")?.id ?? "", "left"))
  one.editBrowserColumn("T", newTab)
  expect(pages(one)).toContain("http://localhost:1/")
  expect(pages(one)).not.toContain("http://localhost:2/")
  expect(pages(one)).toHaveLength(MAX_TABS)

  const two = await openWindow()
  const next = two.keptPanel("T").columns.flatMap((col) => (col.kind === "browser" ? col.tabs : []))
  blocks = newBlocks(["chat:tab-1"])
  for (const { id } of next) blocks = splitOff(place(blocks, `page:${id}`, "main"), `page:${id}`, "b1", "down")
  setBlocks("T", blocks)
  two.editBrowserColumn("T", newTab)
  expect(pages(two)).toHaveLength(MAX_TABS + 1)
})

test("a page just opened in the other window is not the first to go when one is too many", async () => {
  const { newBlocks } = await import("../src/blocks/block-model.ts")
  ;(await import("../src/blocks/block-state.ts")).setBlocks("T", newBlocks())
  const first = await openWindow()
  for (let i = 1; i < MAX_TABS; i++) first.openBrowser("T", `http://localhost:${i}/`)
  const [one, two] = [await openWindow(), await openWindow()]
  one.openBrowser("T", "http://localhost:50/")
  two.openBrowser("T", "http://localhost:60/")
  const again = await openWindow()
  again.openBrowser("T", "http://localhost:70/")
  expect(pages(again)).toEqual(expect.arrayContaining(["http://localhost:50/", "http://localhost:60/"]))
  expect(pages(again)).not.toContain("http://localhost:1/")
})

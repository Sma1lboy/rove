import { expect, test } from "bun:test"
import { type Drop, applyDrop, drawnRoot, fit, layout, splitAt } from "../src/blocks/block-layout.ts"
import { carryPanels } from "../src/blocks/block-legacy.ts"
import {
  type Blocks,
  type Wanted,
  activate,
  focusLeaf,
  leafOf,
  leafWith,
  leavesOf,
  newBlocks,
  place,
  reconcile,
  remove,
  setWeights,
  splitOff,
  splitRoot,
  tabsOf,
  zoom,
} from "../src/blocks/block-model.ts"
import { seedBlocks } from "../src/blocks/block-seed.ts"
import type { TaskPanel } from "../src/panels/panel-model.ts"

const OLD_PANEL = {
  columns: [{ kind: "files" }, { kind: "browser", tabs: [{ id: "t1" }, { id: "t2" }], active: "t2" }],
  weights: { files: 1, browser: 2 },
} as unknown as TaskPanel
const NO_PANEL: TaskPanel = { columns: [], weights: {} }

const shape = (b: Blocks): string => {
  const walk = (n: Blocks["root"]): string =>
    n.kind === "leaf" ? `[${n.tabs.join(" ")}]` : `${n.dir}(${n.children.map(walk).join(" ")})`
  return walk(b.root)
}

test("a session opens with its chat alone; a page lands in a new block on the right", () => {
  const chat = reconcile(newBlocks(), [{ id: "chat:tab-1", home: "main" }])
  expect(shape(chat)).toBe("[chat:tab-1]")
  const page = reconcile(chat, [
    { id: "chat:tab-1", home: "main" },
    { id: "page:1", home: "side" },
  ])
  expect(shape(page)).toBe("row([chat:tab-1] [page:1])")
  const file = place(page, "page:2", "side")
  expect(shape(file)).toBe("row([chat:tab-1] [page:1 page:2])")
})

test("dropping a tab on the lower edge makes two blocks; closing the last tab folds the block", () => {
  let b = place(place(place(newBlocks(), "chat:tab-1", "main"), "page:1", "side"), "page:2", "side")
  const side = leavesOf(b.root)[1]?.id as string
  b = applyDrop(b, "page:2", { kind: "edge", leaf: side, edge: "down" })
  expect(shape(b)).toBe("row([chat:tab-1] col([page:1] [page:2]))")
  b = place(b, "term:tab-2", { leaf: leavesOf(b.root)[2]?.id as string })
  b = splitOff(b, "term:tab-2", leavesOf(b.root)[2]?.id as string, "right")
  expect(shape(b)).toBe("row([chat:tab-1] col([page:1] row([page:2] [term:tab-2])))")
  b = remove(b, "term:tab-2")
  expect(shape(b)).toBe("row([chat:tab-1] col([page:1] [page:2]))")
  b = remove(remove(b, "page:2"), "page:1")
  expect(shape(b)).toBe("[chat:tab-1]")
})

test("a tab alone in its block cannot be split off itself", () => {
  const b = place(newBlocks(), "chat:tab-1", "main")
  expect(splitOff(b, "chat:tab-1", "b1", "right")).toBe(b)
})

test("boxes fill the room and keep every block above its minimum", () => {
  let b = place(place(newBlocks(), "chat:tab-1", "main"), "page:1", "side")
  b = setWeights(b, [], [0.95, 0.05])
  const { leaves, dividers } = layout(b.root, 1000, 600)
  expect(leaves.map((l) => Math.round(l.w))).toEqual([742, 250])
  expect(dividers).toHaveLength(1)
  expect(Math.round((leaves[1]?.x ?? 0) + (leaves[1]?.w ?? 0))).toBe(1000)
})

test("a window too narrow for two columns shows one block with every tab, and the stored tree is untouched", () => {
  let b = place(place(place(newBlocks(), "chat:tab-1", "main"), "page:1", "side"), "page:2", "side")
  b = applyDrop(b, "page:2", { kind: "edge", leaf: leavesOf(b.root)[1]?.id as string, edge: "down" })
  const narrow = fit(b.root, 560, 700)
  expect(narrow.kind).toBe("leaf")
  expect(leavesOf(narrow)[0]?.tabs).toEqual(["chat:tab-1", "page:1", "page:2"])
  expect(tabsOf(b)).toHaveLength(3)
  expect(leavesOf(fit(b.root, 1200, 700))).toHaveLength(3)
  expect(leavesOf(fit(b.root, 1200, 250))).toHaveLength(2)
  expect(leavesOf(fit(b.root, 560, 700, "page:2"))[0]?.active).toBe("page:2")
})

test("a window with room for two columns keeps the chat beside the rest, and only the innermost side-by-side pair merges", () => {
  let b = place(place(place(newBlocks(), "chat:tab-1", "main"), "page:1", "side"), "term:tab-2", "side")
  const side = leavesOf(b.root)[1]?.id as string
  b = splitOff(b, "term:tab-2", side, "down")
  b = place(b, "term:tab-3", { leaf: leafWith(b, "term:tab-2")?.id as string })
  b = splitOff(b, "term:tab-3", leafWith(b, "term:tab-2")?.id as string, "right")
  expect(shape(b)).toBe("row([chat:tab-1] col([page:1] row([term:tab-2] [term:tab-3])))")
  const mid = fit(b.root, 740, 700)
  expect(leavesOf(mid).map((leaf) => leaf.tabs.join(","))).toEqual(["chat:tab-1", "page:1", "term:tab-2,term:tab-3"])
  expect(splitAt(mid, [])?.children).toHaveLength(2)
  expect(leavesOf(fit(b.root, 640, 700))).toHaveLength(1)
})

test("a list needs 200px, another view or a page 250px and a conversation 320px, so the chat, Files, Diff and a page fit a 1440 window", () => {
  let b = place(newBlocks(), "chat:tab-1", "main")
  for (const tab of ["files", "diff", "page:1"]) b = place(b, tab, "side")
  const wide = layout(fit(b.root, 1160, 700), 1160, 700)
  expect(wide.leaves.map((one) => one.leaf.tabs.join(","))).toEqual(["chat:tab-1", "files", "diff", "page:1"])
  expect(wide.leaves.map((one) => Math.round(one.w))).toEqual([436, 200, 250, 250])
  expect(leavesOf(fit(b.root, 1000, 700)).map((one) => one.tabs.join(","))).toEqual([
    "chat:tab-1",
    "files",
    "diff,page:1",
  ])
})

test("blocks start and end on whole pixels whatever their shares, with the gap between them unchanged", () => {
  let b = place(newBlocks(), "chat:tab-1", "main")
  for (const tab of ["files", "page:1"]) b = place(b, tab, "side")
  const { leaves } = layout(fit(b.root, 1144, 854), 1144, 854)
  expect(leaves.map((one) => [one.x, one.w])).toEqual([
    [0, 451],
    [459, 226],
    [693, 451],
  ])
})

test("the old chat-in-the-sidebar layout with a single session tab keeps that tab in the first block, never an empty one", () => {
  const panel: TaskPanel = { columns: [{ kind: "chat" }], weights: {} }
  const alone = seedBlocks([{ id: "chat:tab-1" }], panel, { terminalFirst: true })
  expect(shape(alone)).toBe("[chat:tab-1]")
  const both = seedBlocks([{ id: "chat:tab-1" }, { id: "term:tab-1", optional: true }], panel, { terminalFirst: true })
  expect(shape(both)).toBe("row([term:tab-1] [chat:tab-1])")
})

test("every view gets a block of its own and web pages share one, so opening a file leaves the file list in sight", () => {
  let b = place(place(newBlocks(["chat:tab-1"]), "files", "side"), "page:t1", "side")
  expect(shape(b)).toBe("row([chat:tab-1] [files] [page:t1])")
  expect(splitAt(b.root, [])?.weights).toEqual([0.4, 0.2, 0.4])
  b = place(place(b, "diff", "side"), "page:t2", "side")
  expect(leavesOf(b.root).map((leaf) => leaf.tabs.join(","))).toEqual([
    "chat:tab-1",
    "files",
    "diff",
    "page:t1,page:t2",
  ])
  const pageFirst = place(place(newBlocks(["chat:tab-1"]), "page:t1", "side"), "files", "side")
  expect(shape(pageFirst)).toBe("row([chat:tab-1] [files] [page:t1])")
})

test("a chat that turns up for a terminal already on screen joins its block without covering it", () => {
  const typing = activate(place(newBlocks(["term:tab-1"]), "files", "side"), "term:tab-1")
  const b = reconcile(typing, [
    { id: "chat:tab-1", home: "main" },
    { id: "term:tab-1", home: "main" },
    { id: "files", home: "side" },
  ])
  expect(shape(b)).toBe("row([chat:tab-1 term:tab-1] [files])")
  expect(leafWith(b, "term:tab-1")?.active).toBe("term:tab-1")
  expect(b.focus).toBe(typing.focus)
})

test("with the terminal split below the chat, a view and a page still open in columns on the right", () => {
  let b = newBlocks(["chat:tab-1", "term:tab-1"])
  b = splitOff(b, "term:tab-1", leafWith(b, "chat:tab-1")?.id ?? "", "down")
  b = place(b, "files", "side")
  expect(shape(b)).toBe("row(col([chat:tab-1] [term:tab-1]) [files])")
  b = place(b, "page:t1", "side")
  expect(shape(b)).toBe("row(col([chat:tab-1] [term:tab-1]) [files] [page:t1])")
  expect(splitAt(b.root, [])?.weights).toEqual([0.4, 0.2, 0.4])
})

test("a tab dropped on the window edge gets a block as tall as the window", () => {
  let blocks = newBlocks(["chat:tab-1"])
  blocks = place(blocks, "page:t1", "side")
  blocks = place(blocks, "page:t2", "side")
  blocks = splitOff(blocks, "page:t2", leafWith(blocks, "page:t2")?.id ?? "", "down")
  blocks = place(blocks, "term:tab-2", { leaf: leafWith(blocks, "page:t2")?.id ?? "" })
  const next = splitRoot(blocks, "term:tab-2", "right")
  const boxes = layout(next.root, 1500, 800).leaves
  const made = boxes.find((box) => box.leaf.tabs.includes("term:tab-2"))
  expect(made?.h).toBe(800)
  expect(made?.x).toBeGreaterThan(900)
  expect(leavesOf(next.root).length).toBe(4)
})

test("a session seen for the first time keeps the columns the old side panel had", () => {
  const blocks = seedBlocks(
    [
      { id: "chat:tab-1" },
      { id: "term:tab-1", optional: true },
      { id: "term:tab-2" },
      { id: "files" },
      { id: "page:t1" },
      { id: "page:t2" },
    ],
    OLD_PANEL,
    { terminalFirst: false, picked: "tab-1" },
  )
  const leaves = leavesOf(blocks.root)
  expect(leaves.map((leaf) => leaf.tabs.join(","))).toEqual(["chat:tab-1,term:tab-2", "files", "page:t1,page:t2"])
  expect(leaves[0]?.active).toBe("chat:tab-1")
  expect(leaves[2]?.active).toBe("page:t2")
  expect(blocks.focus).toBe(leaves[0]?.id)
  const boxes = layout(blocks.root, 2000, 800).leaves
  expect(Math.round(boxes[0]?.w ?? 0)).toBe(992)
  expect(Math.round((boxes[2]?.w ?? 0) / (boxes[1]?.w ?? 1))).toBe(2)
})

test("a file opened before the layout is there gets the width it gets afterwards", () => {
  const early = (kinds: readonly object[], width?: number) => {
    const panel = { columns: kinds, weights: {}, ...(width ? { width } : {}) } as unknown as TaskPanel
    const items = [{ id: "chat:tab-1" }, { id: "files" }, { id: "page:t1" }]
    return splitAt(seedBlocks(items, panel, { terminalFirst: false, width: 1000 }).root, [])?.weights
  }
  const [files, page] = [{ kind: "files" }, { kind: "browser", active: "t1", tabs: [{ id: "t1" }] }]
  expect(early([files, page])).toEqual([0.4, 0.2, 0.4])
  expect(early([page, files])).toEqual([0.4, 0.4, 0.2])
  expect(early([files, page], 500)).toEqual([0.5, 0.25, 0.25])
})

test("a session whose owner preferred the terminal opens on the terminal", () => {
  const blocks = seedBlocks([{ id: "chat:tab-1" }, { id: "term:tab-1", optional: true }], NO_PANEL, {
    terminalFirst: true,
    picked: "tab-1",
  })
  expect(leavesOf(blocks.root)[0]?.tabs).toEqual(["chat:tab-1", "term:tab-1"])
  expect(leavesOf(blocks.root)[0]?.active).toBe("term:tab-1")
})

test("a session that had Chat as a side column opens with the terminal in the main block and the chat beside it", () => {
  const panel = { columns: [{ kind: "chat" }], weights: {} } as unknown as TaskPanel
  const blocks = seedBlocks([{ id: "chat:tab-1" }, { id: "term:tab-1", optional: true }], panel, {
    terminalFirst: false,
    picked: "tab-1",
  })
  expect(shape(blocks)).toBe("row([term:tab-1] [chat:tab-1])")
  expect(blocks.focus).toBe(leavesOf(blocks.root)[0]?.id)
})

test("what an open side panel showed comes over, and Chat only as a side column", () => {
  const kept = {
    A: { columns: [{ kind: "files" }, { kind: "chat" }], weights: {}, width: 640 },
  } as unknown as Record<string, TaskPanel>
  const kinds = (sideChat: boolean) => carryPanels(kept, sideChat).A?.columns.map((col) => col.kind)
  expect(kinds(false)).toEqual(["files"])
  expect(kinds(true)).toEqual(["files", "chat"])
  expect(carryPanels(kept, false).A?.width).toBe(640)
})

test("pages that come back together keep the one that was in front in front", () => {
  const chat = reconcile(newBlocks(), [{ id: "chat:tab-1", home: "main" }])
  const back = reconcile(chat, [
    { id: "chat:tab-1", home: "main" },
    { id: "page:t1", home: "side", quiet: true },
    { id: "page:t2", home: "side" },
    { id: "page:t3", home: "side", quiet: true },
  ])
  expect(shape(back)).toBe("row([chat:tab-1] [page:t1 page:t2 page:t3])")
  expect(leafWith(back, "page:t2")?.active).toBe("page:t2")
  expect(back.front).toBe("page:t2")
})

test("a tab the agent brings forward shows in its block without taking the focus, and ends a maximized view that hides it", () => {
  let b = place(place(place(newBlocks(), "chat:tab-1", "main"), "page:1", "side"), "page:2", "side")
  const [main, side] = leavesOf(b.root).map((leaf) => leaf.id) as [string, string]
  b = activate(b, "chat:tab-1")
  b = activate(b, "page:1", false)
  expect(leafOf(b, side)?.active).toBe("page:1")
  expect(b.focus).toBe(main)
  expect(b.front).toBe("page:1")
  b = zoom(b, main)
  expect(activate(b, "chat:tab-1", false).zoom).toBe(main)
  expect(activate(b, "page:2", false).zoom).toBeUndefined()
})

const open = (...ids: string[]): Wanted[] =>
  ids.map((id) => ({ id, home: /^(chat|term):|^none$/.test(id) ? "main" : "side" }))

test("what takes over from a session's tab stands in that tab's block, and the other blocks stay where they are", () => {
  let b = reconcile(newBlocks(), open("chat:tab-1", "files", "page:t1"))
  b = reconcile(b, open("none", "files", "page:t1"))
  expect(shape(b)).toBe("row([none] [files] [page:t1])")
  b = reconcile(b, open("chat:tab-2", "files", "page:t1"))
  expect(shape(b)).toBe("row([chat:tab-2] [files] [page:t1])")

  const early = reconcile(reconcile(newBlocks(), open("none")), open("none", "files"))
  expect(shape(reconcile(early, open("chat:tab-1", "files")))).toBe("row([chat:tab-1] [files])")
})

test("a tab list that is empty for a moment changes no block", () => {
  const all = open("chat:tab-1", "term:tab-2", "term:tab-3", "files")
  let b = reconcile(newBlocks(), all)
  b = splitOff(b, "term:tab-3", leafWith(b, "term:tab-3")?.id ?? "", "down")
  b = splitRoot(b, "files", "left")
  b = activate(b, "term:tab-2")
  const restarted = reconcile(reconcile(b, open("none", "files")), all)
  expect(shape(restarted)).toBe("row([files] col([chat:tab-1 term:tab-2] [term:tab-3]))")
  expect(leafWith(restarted, "term:tab-2")?.active).toBe("term:tab-2")
  expect(restarted.focus).toBe(b.focus)
})

test("in a half-screen window a drop, a move and a split act on the tabs as they are drawn", () => {
  const size = { w: 660, h: 800 }
  const b = reconcile(newBlocks(), open("chat:tab-1", "files", "page:t1", "page:t2"))
  const drawn = (now: Blocks) => shape({ ...now, root: drawnRoot(now, size) })
  expect(drawn(b)).toBe("row([chat:tab-1] [files page:t1 page:t2])")
  const leaves = leavesOf(drawnRoot(b, size))
  const leaf = leaves[1]?.id ?? ""
  const drop = (tab: string, to: Drop) => applyDrop(b, tab, to, leaves)
  const between = drop("page:t2", { kind: "tab", leaf, index: 1 })
  expect(drawn(between)).toBe("row([chat:tab-1] [files page:t2 page:t1])")
  expect(shape(between)).toBe("row([chat:tab-1] [files] [page:t2 page:t1])")
  expect(drawn(drop("page:t1", { kind: "tab", leaf, index: 0 }))).toBe("row([chat:tab-1] [page:t1 files page:t2])")
  expect(drawn(drop("files", { kind: "tab", leaf, index: 3 }))).toBe("row([chat:tab-1] [page:t1 page:t2 files])")
  expect(drawn(drop("files", { kind: "edge", leaf, edge: "down" }))).toBe(
    "row([chat:tab-1] col([page:t1 page:t2] [files]))",
  )
  const split = drop("page:t1", { kind: "edge", leaf, edge: "down" })
  expect(drawn(split)).toBe("row([chat:tab-1] col([files page:t2] [page:t1]))")
  expect(shape(split)).toBe("row([chat:tab-1] col(row([files] [page:t2]) [page:t1]))")
})

test("pages that are put away come back as they were arranged, also beside a view opened in between", () => {
  const all = open("chat:tab-1", "page:t1", "page:t2")
  const away = all.map((one) => (one.id.startsWith("page:") ? { ...one, away: true as const } : one))
  const b = splitRoot(reconcile(newBlocks(), all), "page:t1", "left")
  const hidden = reconcile(b, away)
  expect(shape(hidden)).toBe("[chat:tab-1]")
  expect(reconcile(hidden, away)).toBe(hidden)
  const back = reconcile(hidden, all)
  expect(shape(back)).toBe("row([page:t1] [chat:tab-1] [page:t2])")
  expect(splitAt(back.root, [])?.weights).toEqual(splitAt(b.root, [])?.weights)
  const files = reconcile(reconcile(hidden, [...away, ...open("files")]), [...all, ...open("files")])
  expect(shape(files)).toBe("row([page:t1] [chat:tab-1] [files] [page:t2])")
})

test("in a half-screen window a folded block keeps the tab that was in front when another block is used", () => {
  const size = { w: 660, h: 800 }
  const fronts = (now: Blocks) => leavesOf(drawnRoot(now, size)).map((one) => one.active)
  const b = reconcile(newBlocks(), open("chat:tab-1", "term:tab-2", "files", "page:t1", "page:t2"))
  const chat = (now: Blocks) => focusLeaf(now, leafWith(now, "chat:tab-1")?.id ?? "")
  const paged = activate(b, "page:t1")
  expect(fronts(chat(activate(paged, "chat:tab-1")))).toEqual(["chat:tab-1", "page:t1"])

  const leaves = leavesOf(drawnRoot(paged, size))
  const dropped = applyDrop(paged, "term:tab-2", { kind: "tab", leaf: leaves[1]?.id ?? "", index: 2 }, leaves)
  expect(fronts(dropped)).toEqual(["chat:tab-1", "term:tab-2"])
  expect(fronts(chat(dropped))).toEqual(["chat:tab-1", "term:tab-2"])
  expect(fronts(activate(chat(dropped), "files"))).toEqual(["chat:tab-1", "files"])

  const under = splitOff(paged, "term:tab-2", leafWith(paged, "chat:tab-1")?.id ?? "", "down")
  const typed = activate(activate(under, "page:t1"), "term:tab-2")
  expect(fronts(typed)).toEqual(["chat:tab-1", "term:tab-2", "page:t1"])

  const left = splitRoot(paged, "page:t2", "left")
  expect(fronts(activate(activate(left, "files"), "page:t2"))).toEqual(["page:t2", "files"])

  const more = place(activate(activate(chat(b), "files"), "page:t1"), "page:t3", "side")
  const closed = remove({ ...more, focus: leafWith(more, "files")?.id ?? "" }, "page:t3")
  expect(fronts(closed)[1]).toBe("page:t1")
  expect(leafWith(closed, "page:t1")?.active).toBe("page:t1")
  expect(fronts(chat(closed))[1]).toBe("page:t1")
})

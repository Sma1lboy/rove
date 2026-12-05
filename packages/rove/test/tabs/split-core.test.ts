import {
  MAX_SPLIT_DEPTH,
  MIN_PANE_COLS,
  MIN_PANE_ROWS,
  type SplitGroup,
  cycleLeaf,
  focusLeaf,
  initialSplit,
  leaves,
  removeLeaf,
  renameLeaf,
  splitActive,
  splitFits,
} from "@sma1lboy/rove-core/tabs/split-core.ts"
import { splitLeafNames, tabTitle } from "@sma1lboy/rove-core/tabs/terminal-tab-split.ts"
import { type EngineTab, splitLeafPtyKey } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { describe, expect, it } from "vitest"

const MAIN = null
const SH = ["/bin/zsh"]
const alternating = (count: number) =>
  Array.from({ length: count }, (_, i) => (i % 2 === 0 ? "row" : "column") as "row" | "column")

describe("split tree (content-agnostic)", () => {
  it("starts as a single leaf with no groups", () => {
    const s = initialSplit(MAIN)
    expect(s.root).toEqual({ kind: "leaf", id: "leaf-1", content: MAIN })
    expect(s.activeLeafId).toBe("leaf-1")
  })

  it("first split nests a group and focuses the new leaf", () => {
    const s = splitActive(initialSplit(MAIN), "row", SH)
    expect(s.root).toEqual({
      kind: "group",
      orientation: "row",
      children: [
        { kind: "leaf", id: "leaf-1", content: MAIN },
        { kind: "leaf", id: "leaf-2", content: SH },
      ],
    })
    expect(s.activeLeafId).toBe("leaf-2")
  })

  it("same-orientation split inserts a sibling after the active leaf", () => {
    let s = splitActive(initialSplit(MAIN), "row", SH)
    s = focusLeaf(s, "leaf-1")
    s = splitActive(s, "row", SH)
    expect(leaves(s.root).map((l) => l.id)).toEqual(["leaf-1", "leaf-3", "leaf-2"])
    expect((s.root as SplitGroup<unknown>).children).toHaveLength(3)
  })

  it(`splits past MAX_SPLIT_DEPTH (${MAX_SPLIT_DEPTH}) no-op; siblings still allowed`, () => {
    const atCap = alternating(MAX_SPLIT_DEPTH).reduce(
      (s, orientation) => splitActive(s, orientation, SH),
      initialSplit<string[] | null>(MAIN),
    )
    expect(splitActive(atCap, MAX_SPLIT_DEPTH % 2 === 0 ? "row" : "column", SH)).toBe(atCap)
    const sibling = splitActive(atCap, MAX_SPLIT_DEPTH % 2 === 0 ? "column" : "row", SH)
    expect(leaves(sibling.root)).toHaveLength(leaves(atCap.root).length + 1)
  })

  describe("size gate (activeSize replaces the depth cap)", () => {
    const BIG = { cols: 200, rows: 60 }

    it("splitFits: nesting halves the active extent minus a divider cell", () => {
      const s = initialSplit(MAIN)
      expect(splitFits(s, "row", { cols: MIN_PANE_COLS * 2 + 2, rows: 24 })).toBe(true)
      expect(splitFits(s, "row", { cols: MIN_PANE_COLS * 2 + 1, rows: 24 })).toBe(false)
      expect(splitFits(s, "column", { cols: 80, rows: MIN_PANE_ROWS * 2 + 2 })).toBe(true)
      expect(splitFits(s, "column", { cols: 80, rows: MIN_PANE_ROWS * 2 + 1 })).toBe(false)
    })

    it("splitFits: sibling insert re-divides the whole group's extent", () => {
      const s = splitActive(initialSplit(MAIN), "row", SH)
      const fits = (cols: number) => splitFits(s, "row", { cols, rows: 24 })
      expect(fits(32)).toBe(true)
      expect(fits(31)).toBe(false)
    })

    it("too-small split is a no-op; a roomy one proceeds", () => {
      const s = initialSplit(MAIN)
      expect(splitActive(s, "row", SH, { cols: 30, rows: 24 })).toBe(s)
      expect(leaves(splitActive(s, "row", SH, BIG).root)).toHaveLength(2)
    })

    it("with a real size, nesting past MAX_SPLIT_DEPTH is allowed", () => {
      const s = alternating(MAX_SPLIT_DEPTH + 1).reduce(
        (acc, orientation) => splitActive(acc, orientation, SH, BIG),
        initialSplit<string[] | null>(MAIN),
      )
      expect(leaves(s.root)).toHaveLength(MAX_SPLIT_DEPTH + 2)
    })
  })

  it("cross-orientation split nests a group under the active leaf (tmux nesting)", () => {
    let s = splitActive(initialSplit(MAIN), "row", SH)
    s = splitActive(s, "column", SH)
    const root = s.root as SplitGroup<unknown>
    expect(root.orientation).toBe("row")
    expect(root.children[1]).toEqual({
      kind: "group",
      orientation: "column",
      children: [
        { kind: "leaf", id: "leaf-2", content: SH },
        { kind: "leaf", id: "leaf-3", content: SH },
      ],
    })
    expect(s.activeLeafId).toBe("leaf-3")
  })

  it("removeLeaf collapses 1-child groups and refocuses the previous leaf", () => {
    let s = splitActive(initialSplit(MAIN), "row", SH)
    s = splitActive(s, "column", SH)
    const removed = removeLeaf(s, "leaf-3")
    expect(removed).not.toBeNull()
    expect(removed?.root).toEqual({
      kind: "group",
      orientation: "row",
      children: [
        { kind: "leaf", id: "leaf-1", content: MAIN },
        { kind: "leaf", id: "leaf-2", content: SH },
      ],
    })
    expect(removed?.activeLeafId).toBe("leaf-2")
  })

  it("removeLeaf refocuses the surviving next leaf when the active FIRST leaf is closed", () => {
    let s = splitActive(initialSplit(MAIN), "row", SH)
    s = focusLeaf(s, "leaf-1")
    const removed = removeLeaf(s, "leaf-1")
    expect(removed).not.toBeNull()
    expect(leaves(removed?.root ?? s.root).map((l) => l.id)).toEqual(["leaf-2"])
    expect(removed?.activeLeafId).toBe("leaf-2")
  })

  it("removeLeaf leaves focus untouched when a non-active leaf is closed", () => {
    let s = splitActive(initialSplit(MAIN), "row", SH)
    s = splitActive(s, "row", SH)
    const removed = removeLeaf(s, "leaf-1")
    expect(removed?.activeLeafId).toBe("leaf-3")
  })

  it("removeLeaf returns null for the last leaf — the caller owns what happens next", () => {
    expect(removeLeaf(initialSplit(MAIN), "leaf-1")).toBeNull()
  })

  it("removeLeaf is a no-op for unknown ids", () => {
    const s = splitActive(initialSplit(MAIN), "row", SH)
    expect(removeLeaf(s, "leaf-99")).toBe(s)
  })

  it("cycleLeaf wraps reading order both ways; focusLeaf ignores unknown ids", () => {
    let s = splitActive(initialSplit(MAIN), "row", SH)
    s = splitActive(s, "column", SH)
    expect(cycleLeaf(s, 1).activeLeafId).toBe("leaf-1")
    expect(cycleLeaf(s, -1).activeLeafId).toBe("leaf-2")
    expect(cycleLeaf(initialSplit(MAIN), 1).activeLeafId).toBe("leaf-1")
    expect(focusLeaf(s, "leaf-99")).toBe(s)
    expect(focusLeaf(s, "leaf-1").activeLeafId).toBe("leaf-1")
  })

  it("leaf ids are never reused after a close (monotonic ordinals)", () => {
    const first = splitActive(initialSplit(MAIN), "row", SH)
    const r = removeLeaf(first, "leaf-2")
    expect(r).not.toBeNull()
    const s = splitActive(r ?? first, "row", SH)
    expect(leaves(s.root).map((l) => l.id)).toEqual(["leaf-1", "leaf-3"])
  })

  it("splitLeafPtyKey: leaf-1 keeps the TAB-level PTY key; later leaves namespace under it", () => {
    expect(splitLeafPtyKey("task::tab-1", "leaf-1")).toBe("task::tab-1")
    expect(splitLeafPtyKey("task::tab-1", "leaf-2")).toBe("task::tab-1::leaf-2")
  })

  it("renameLeaf sets a title, trims empty back to default, ignores unknown ids", () => {
    const s = splitActive(initialSplit(MAIN), "row", SH)
    const named = renameLeaf(s, "leaf-2", " logs ")
    expect(leaves(named.root).find((l) => l.id === "leaf-2")?.title).toBe("logs")
    const cleared = renameLeaf(named, "leaf-2", "   ")
    expect(leaves(cleared.root).find((l) => l.id === "leaf-2")?.title).toBeNull()
    expect(renameLeaf(s, "leaf-99", "x")).toBe(s)
  })

  it("splitLeafNames: rename wins; null content uses the tab command; duplicates get suffixes", () => {
    let s = splitActive(initialSplit(MAIN), "row", SH)
    s = splitActive(s, "row", SH)
    const auto = splitLeafNames(leaves(s.root), ["/usr/local/bin/claude", "--resume"])
    expect(auto.get("leaf-1")).toBe("claude")
    expect(auto.get("leaf-2")).toBe("shell")
    expect(auto.get("leaf-3")).toBe("shell 2")
    const walked = splitLeafNames(
      leaves(s.root),
      ["claude"],
      null,
      new Map([["leaf-2", "repo"]]),
      new Map([["leaf-2", "codex"]]),
    )
    expect(walked.get("leaf-2")).toBe("codex")
    const renamed = splitLeafNames(leaves(renameLeaf(s, "leaf-2", "logs").root), ["claude"])
    expect(renamed.get("leaf-2")).toBe("logs")
    expect(renamed.get("leaf-3")).toBe("shell")
  })

  it("splitLeafNames: the engine leaf (null content) uses the first-prompt title when given", () => {
    const s = splitActive(initialSplit(MAIN), "row", SH)
    const named = splitLeafNames(leaves(s.root), ["claude"], "fix the resize race")
    expect(named.get("leaf-1")).toBe("fix the resize race")
    expect(named.get("leaf-2")).toBe("shell")
    expect(splitLeafNames(leaves(s.root), ["claude"], null).get("leaf-1")).toBe("claude")
  })

  it("splitLeafNames: a shell leaf's live foreground title wins over the generic default", () => {
    const s = splitActive(initialSplit(MAIN), "row", SH)
    const live = new Map([["leaf-2", "vim"]])
    const named = splitLeafNames(leaves(s.root), ["claude"], "fix the resize race", live)
    expect(named.get("leaf-2")).toBe("vim")
    expect(splitLeafNames(leaves(s.root), ["claude"], "fix the resize race").get("leaf-2")).toBe("shell")
    const renamed = splitLeafNames(leaves(renameLeaf(s, "leaf-2", "logs").root), ["claude"], null, live)
    expect(renamed.get("leaf-2")).toBe("logs")
  })

  it("splitLeafNames: leaf-1 uses its live title when there is no engine title", () => {
    const s = splitActive(initialSplit(MAIN), "row", SH)
    const live = new Map([["leaf-1", "claude"]])
    expect(splitLeafNames(leaves(s.root), ["/bin/zsh"], null, live).get("leaf-1")).toBe("claude")
    expect(splitLeafNames(leaves(s.root), ["claude"], "fix the resize race", live).get("leaf-1")).toBe(
      "fix the resize race",
    )
  })
})

describe("tabTitle (tab naming policy)", () => {
  const engine = (over: Partial<EngineTab> = {}): EngineTab => ({
    kind: "engine",
    id: "tab-1",
    title: null,
    ordinal: 1,
    ...over,
  })

  it("precedence: rename > live process > first-prompt > vendor default", () => {
    const full = engine({ title: "my name", autoTitle: "fix the resize race" })
    expect(tabTitle(full, "claude", "vim")).toBe("my name")
    expect(tabTitle(engine({ autoTitle: "fix the resize race" }), "claude", "vim")).toBe("vim 1")
    expect(tabTitle(engine({ autoTitle: "fix the resize race" }), "claude")).toBe("fix the resize race")
    expect(tabTitle(engine(), "claude")).toBe("claude 1")
    expect(tabTitle(engine({ vendor: "codex" }), "claude")).toBe("codex 1")
    expect(tabTitle({ kind: "command", id: "tab-2", title: null, ordinal: 2, command: ["/bin/zsh"] }, "claude")).toBe(
      "shell 2",
    )
  })

  it("a multi-leaf split tab is a 'group N'; a rename still wins", () => {
    const tree = splitActive(initialSplit(MAIN), "row", SH)
    expect(tabTitle(engine({ ordinal: 3, splitTree: tree }), "claude", "vim")).toBe("group 3")
    expect(tabTitle(engine({ ordinal: 3, splitTree: tree, title: "my group" }), "claude")).toBe("my group")
  })

  it("collapsed to a sole NON-engine leaf: leaf rename, else live process, else shell", () => {
    const split = splitActive(initialSplit(MAIN), "row", SH)
    const removed = removeLeaf(split, "leaf-1")
    expect(removed).not.toBeNull()
    const soleShell = removed ?? split
    expect(tabTitle(engine({ splitTree: soleShell }), "claude", "vim")).toBe("vim 1")
    expect(tabTitle(engine({ splitTree: soleShell }), "claude")).toBe("shell 1")
    const renamed = renameLeaf(soleShell, "leaf-2", "logs")
    expect(tabTitle(engine({ splitTree: renamed }), "claude", "vim")).toBe("logs")
    const soleEngine = removeLeaf(split, "leaf-2")
    expect(soleEngine).not.toBeNull()
    expect(tabTitle(engine({ splitTree: soleEngine ?? split }), "claude")).toBe("claude 1")
  })
})

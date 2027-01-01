import { describe, expect, test } from "bun:test"
import { type BrowserColumn, browserUrl } from "../src/browser/browser-tabs.ts"
import { type PanelPush, applyPlan, planPanelPush } from "../src/panels/panel-contract.ts"
import {
  type TaskPanel,
  autoScope,
  closeColumn,
  columnOf,
  editBrowser,
  newPanel,
  restoreDiff,
  showBrowser,
  showDiff,
  showFile,
  showKind,
} from "../src/panels/panel-model.ts"
import { parsePanel } from "../src/panels/panel-storage.ts"

const kinds = (panel: TaskPanel) => panel.columns.map((col) => col.kind)
const browser = (panel: TaskPanel) => columnOf(panel, "browser") as BrowserColumn

describe("opening columns", () => {
  test("a task never opened has Files alone", () => {
    expect(kinds(newPanel())).toEqual(["files"])
  })
  test("a file opens as a Browser tab on its path; the next file takes that tab, a page keeps its own", () => {
    let panel = showFile(newPanel(), "src/a.ts")
    expect(kinds(panel)).toEqual(["files", "browser"])
    panel = showFile(panel, "src/b.ts")
    expect(browser(panel).tabs.map(browserUrl)).toEqual(["file:src/b.ts"])
    panel = showFile(showBrowser(panel, "https://a.test/"), "src/a.ts")
    expect(browser(panel).tabs.map(browserUrl)).toEqual(["file:src/b.ts", "https://a.test/", "file:src/a.ts"])
    expect(showFile(panel, "src/b.ts")).toMatchObject({ columns: [{}, { active: "t1" }] })
    expect(parsePanel(JSON.parse(JSON.stringify(panel)))).toEqual(panel)
  })

  test("a web page opens from Files as its code and from elsewhere as the page, each in a tab of its own", () => {
    const urls = (panel: TaskPanel) => browser(panel).tabs.map(browserUrl)
    const code = showFile(showFile(newPanel(), "src/a.ts"), "site.html", undefined, undefined, "code")
    expect(urls(code)).toEqual(["code:site.html"])
    const both = showFile(code, "site.html")
    expect(urls(both)).toEqual(["code:site.html", "file:site.html"])
    expect(showFile(both, "site.html", undefined, undefined, "code")).toMatchObject({ columns: [{}, { active: "t1" }] })
    expect(urls(showFile(both, "other.html", undefined, undefined, "code"))).toHaveLength(3)
    expect(urls(showFile(newPanel(), "site.html", undefined, { line: 4 }))).toEqual(["code:site.html"])
    expect(urls(showFile(newPanel(), "src/a.ts", undefined, undefined, "code"))).toEqual(["file:src/a.ts"])
    const push = { taskId: "t", view: "files", path: "site.html", at: 1 } as const
    expect(urls(applyPlan(newPanel(), planPanelPush(push, { taskId: "t", narrow: false }), 1))).toEqual([
      "file:site.html",
    ])
    expect(parsePanel(JSON.parse(JSON.stringify(both)))).toEqual(both)
  })

  test("a file opened at a line forgets the line when it is opened again without one", () => {
    const at = showFile(newPanel(), "src/a.ts", undefined, { line: 12 })
    expect(browser(at).tabs[0]?.jump?.line).toBe(12)
    expect(browser(showFile(at, "src/a.ts")).tabs[0]?.jump).toBeUndefined()
  })

  test("a File column stored before files were Browser tabs comes back as a tab", () => {
    const stored = { columns: [{ kind: "files" }, { kind: "file", path: "src/a.ts" }], weights: {} }
    expect(parsePanel(stored)).toEqual(showFile(newPanel(), "src/a.ts"))
  })

  test("columns sit in one fixed order whatever order they were opened in: Context first, Browser last", () => {
    let panel = showKind(newPanel(), "browser")
    panel = showDiff(panel, "a.ts", "working")
    panel = showKind(panel, "quota")
    expect(kinds(panel)).toEqual(["quota", "files", "diff", "browser"])
    expect(kinds(showKind(closeColumn(panel, "files"), "files"))).toEqual(["quota", "files", "diff", "browser"])
  })

  test("a kind alone opens Diff on the whole worktree and the Browser blank", () => {
    const panel = showKind(showKind(newPanel(), "diff"), "browser")
    expect(columnOf(panel, "diff")).toEqual({ kind: "diff", path: ".", scope: "working", auto: true })
    expect(browserUrl(browser(panel).tabs[0] as never)).toBe("")
  })
})

describe("the Diff column", () => {
  test("another diff retargets the one column: path and scope, same place", () => {
    let panel = showDiff(showKind(newPanel(), "quota"), "a.ts", "working")
    const before = kinds(panel)
    panel = showDiff(panel, "b.ts", "branch")
    expect(kinds(panel)).toEqual(before)
    expect(panel.columns.filter((col) => col.kind === "diff")).toEqual([
      { kind: "diff", path: "b.ts", scope: "branch" },
    ])
  })

  test("asking for what it already shows changes nothing", () => {
    const panel = showDiff(newPanel(), "a.ts", "task")
    expect(showDiff(panel, "a.ts", "task")).toBe(panel)
  })

  test("closing it forgets the file: reopening starts on the whole worktree", () => {
    const panel = closeColumn(showDiff(newPanel(), "a.ts", "task"), "diff")
    expect(columnOf(panel, "diff")).toBeUndefined()
    expect(columnOf(showKind(panel, "diff"), "diff")).toEqual({ kind: "diff", path: ".", scope: "working", auto: true })
  })
})

describe("the range Diff opens on", () => {
  const clean = { added: 0, deleted: 0, ahead: 2 }

  test("nothing uncommitted and commits to read shows the whole branch; anything else shows uncommitted work", () => {
    expect(autoScope(clean, "working")).toBe("task")
    expect(autoScope({ ...clean, added: 1 }, "working")).toBe("working")
    expect(autoScope({ ...clean, ahead: 0 }, "working")).toBe("working")
    expect(autoScope({ unreadable: true }, "working")).toBe("working")
    expect(autoScope(undefined, "working")).toBe("working")
  })

  test("an agent that starts editing again does not pull the whole branch away from its reader", () => {
    expect(autoScope({ ...clean, added: 3 }, "task")).toBe("task")
  })

  test("a range picked by hand is kept, through a reload too, and is not automatic any more", () => {
    const picked = showDiff(showKind(newPanel(), "diff"), ".", "working")
    expect(columnOf(picked, "diff")).toEqual({ kind: "diff", path: ".", scope: "working" })
    expect(parsePanel(picked)).toEqual(picked)
    const auto = showKind(newPanel(), "diff")
    expect(parsePanel(auto)).toEqual(auto)
    const opened = restoreDiff(picked, { kind: "diff", path: "a.ts", scope: "working", auto: true })
    expect(columnOf(opened, "diff")).toEqual({ kind: "diff", path: "a.ts", scope: "working" })
  })
})

describe("the Browser column", () => {
  test("closing the last tab closes the column, and the panel keeps the rest", () => {
    const panel = showBrowser(newPanel(), "https://a.test/")
    const closed = editBrowser(panel, () => null)
    expect(kinds(closed)).toEqual(["files"])
  })

  test("an edit with no Browser column does nothing", () => {
    const panel = newPanel()
    expect(editBrowser(panel, () => null)).toBe(panel)
  })
})

describe("rove api panel-show", () => {
  const push = (extra: Partial<PanelPush> = {}): PanelPush => ({ taskId: "T1", view: "browser", at: 1, ...extra })
  const here = { taskId: "T1", narrow: false }
  const apply = (panel: TaskPanel, extra: Partial<PanelPush>) =>
    applyPlan(panel, planPanelPush(push(extra), here), push(extra).at)

  test("an address opens the Browser column, or focuses the tab already on it", () => {
    const opened = apply(newPanel(), { url: "https://a.test/" })
    expect(kinds(opened)).toEqual(["files", "browser"])
    const again = apply(opened, { url: "https://a.test/" })
    expect(browser(again).tabs).toHaveLength(1)
    expect(browser(apply(again, { url: "https://b.test/" })).tabs).toHaveLength(2)
  })

  test("a path opens the file in a Browser tab with Files asked for, the Diff column with Diff; another path retargets it", () => {
    const opened = apply(newPanel(), { view: "files", path: "src/a.ts" })
    expect(browser(opened).tabs.map(browserUrl)).toEqual(["file:src/a.ts"])
    expect(columnOf(opened, "diff")).toBeUndefined()
    const next = apply(apply(opened, { view: "diff", path: "src/a.ts" }), { view: "diff", path: "src/b.ts" })
    expect(next.columns.filter((col) => col.kind === "diff")).toHaveLength(1)
    expect(columnOf(next, "diff")).toMatchObject({ path: "src/b.ts" })
  })

  test.each([
    ["files", "browser"],
    ["diff", "diff"],
  ] as const)(
    "pushing the path already open in %s again reads it again; a replay of the same push does not",
    (view, kind) => {
      const first = apply(newPanel(), { view, path: "a.md", at: 1 })
      const again = apply(first, { view, path: "a.md", at: 2 })
      expect(columnOf(again, kind)).not.toEqual(columnOf(first, kind))
      expect(apply(again, { view, path: "a.md", at: 2 })).toBe(again)
    },
  )

  test("a view alone opens its column if closed and never a second one", () => {
    const panel = apply(showDiff(newPanel(), "a.ts", "working"), { view: "files" })
    expect(kinds(panel)).toEqual(["files", "diff"])
    expect(kinds(apply(closeColumn(panel, "files"), { view: "files" }))).toEqual(["files", "diff"])
    expect(columnOf(apply(panel, { view: "diff" }), "diff")).toMatchObject({ path: "a.ts" })
  })
})

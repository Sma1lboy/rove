import { afterAll, beforeEach, expect, test } from "bun:test"
import { lastLine, runApart } from "./fixtures/run-apart.ts"

const HELPER = `${import.meta.dir}/several-tabs-page.ts`
const shared = new Map<string, string>()

class Tab {
  private own = new Map<string, string>()

  async load(steps: readonly (readonly [string, ...unknown[]])[], narrow = false): Promise<Record<string, unknown>> {
    const said = await runApart([process.execPath, HELPER], {
      stdin: JSON.stringify({ shared: [...shared], own: [...this.own], steps, narrow }),
      env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" },
    })
    const out = lastLine(said)
    this.own = new Map(out.own)
    for (const [key, value] of out.wrote) value === null ? shared.delete(key) : shared.set(key, value)
    return out.shown
  }
}

beforeEach(() => shared.clear())
afterAll(() => shared.clear())

test("a reload keeps this browser tab on its own session, and a new tab opens on the last one used", async () => {
  const a = new Tab()
  const b = new Tab()
  await a.load([["select", "A"]])
  await b.load([["select", "B"]])
  expect(await a.load([])).toMatchObject({ session: "A" })
  expect(await b.load([])).toMatchObject({ session: "B" })
  const looking = new Tab()
  expect(await looking.load([])).toMatchObject({ session: "B" })
  await a.load([["select", "OLD"]])
  expect(await looking.load([])).toMatchObject({ session: "B" })
})

test("what an earlier version saved still opens, also after the app was closed", async () => {
  shared.set("rove.web.selection", JSON.stringify({ taskId: "OLD", tabId: "tab-1" }))
  shared.set("rove.web.panels", JSON.stringify({ OLD: { columns: [{ kind: "files" }], weights: {} } }))
  shared.set("rove.web.panelOpen", "1")
  shared.set("rove.web.railFolded", "1")
  expect(await new Tab().load([])).toEqual(expect.objectContaining({ session: "OLD", files: ["OLD"], rail: true }))
  expect(await new Tab().load([])).toMatchObject({ files: ["OLD"] })
})

test("columns the old side panel kept while it was closed do not come back as blocks", async () => {
  shared.set("rove.web.panels", JSON.stringify({ OLD: { columns: [{ kind: "files" }], weights: {} } }))
  expect(await new Tab().load([])).toMatchObject({ files: [] })
  expect(await new Tab().load([["file", "A"]])).toMatchObject({ files: ["A"] })
  expect(await new Tab().load([])).toMatchObject({ files: ["A"] })
})

const OLD_PAGES = { urls: ["http://localhost:4999/", "https://example.com/docs", "file:a.md"], front: "t2" }
const collapsed = (open = "0") => {
  const tabs = OLD_PAGES.urls.map((url, i) => ({ id: `t${i + 1}`, urls: [url], at: 0 }))
  const columns = [
    { kind: "files" },
    { kind: "diff", path: "src/a.ts", scope: "branch" },
    { kind: "browser", active: "t2", next: 4, tabs },
  ]
  shared.set("rove.web.panels", JSON.stringify({ OLD: { columns, weights: { files: 1, browser: 2 }, width: 640 } }))
  shared.set("rove.web.panelOpen", open)
}

test("pages open in a side panel that was collapsed wait behind the Browser icon, also after reloads", async () => {
  collapsed()
  const before = shared.get("rove.web.panels")
  expect(await new Tab().load([])).toMatchObject({ files: [], old: [], hidden: OLD_PAGES })
  expect(shared.get("rove.web.panels")).toBe(before)
  expect(await new Tab().load([["icon", "OLD", "diff"]])).toMatchObject({ old: ["diff:src/a.ts"], hidden: OLD_PAGES })
  expect(await new Tab().load([["icon", "OLD", "browser"]])).toMatchObject({ pages: OLD_PAGES, hidden: null })
  expect(await new Tab().load([])).toMatchObject({ old: ["diff:src/a.ts", "browser"], pages: OLD_PAGES })
  expect(JSON.parse(shared.get("rove.web.panels") ?? "").OLD.width).toBe(640)
})

test("a side panel that was open comes over as it was", async () => {
  collapsed("1")
  expect(await new Tab().load([])).toMatchObject({ old: ["files", "diff:src/a.ts", "browser"], pages: OLD_PAGES })
})

test("pages put away with the Browser icon are still there after a reload", async () => {
  collapsed("1")
  await new Tab().load([["hide", "OLD"]])
  expect(await new Tab().load([])).toMatchObject({ pages: null, hidden: OLD_PAGES })
  expect(await new Tab().load([["icon", "OLD", "browser"]])).toMatchObject({ pages: OLD_PAGES, hidden: null })
})

test("going back to the version before blocks and up again keeps the blocks and the pages put away", async () => {
  collapsed()
  await new Tab().load([["layout", "A"]])
  const older = JSON.parse(shared.get("rove.web.panels") ?? "")
  expect(older.OLD.columns.map((col: { kind: string }) => col.kind)).toEqual(["files", "diff", "browser"])
  shared.set("rove.web.panels", JSON.stringify({ ...older, B: { columns: [{ kind: "files" }], weights: {} } }))
  expect(await new Tab().load([])).toMatchObject({ layouts: ["A"], old: [], hidden: OLD_PAGES })
})

test("a phone reads what is open as it is stored and carries nothing over", async () => {
  collapsed()
  const before = [...shared]
  expect(await new Tab().load([], true)).toMatchObject({ old: ["files", "diff:src/a.ts", "browser"], pages: OLD_PAGES })
  expect([...shared]).toEqual(before)
})

test("a session that ends in one tab does not empty what the next tab opens", async () => {
  const a = new Tab()
  await a.load([["select", "A"]])
  await new Tab().load([["select", "B"]])
  expect(await a.load([["ends", "A"]])).toMatchObject({ session: null })
  expect(await a.load([])).toMatchObject({ session: null })
  expect(await new Tab().load([])).toMatchObject({ session: "B" })
  await new Tab().load([["ends", "B"]])
  expect(await new Tab().load([])).toMatchObject({ session: null })
})

test("folding the sidebar in one tab leaves the others as they were after a reload", async () => {
  const a = new Tab()
  const b = new Tab()
  await a.load([["rail", false]])
  await b.load([["rail", true]])
  expect(await a.load([])).toMatchObject({ rail: false })
  expect(await new Tab().load([])).toMatchObject({ rail: true })
})

test("what another tab saved for its session survives when this tab, open since before, saves its own", async () => {
  const panel = { columns: [{ kind: "files" }], weights: {} }
  await new Tab().load([
    ["elsewhere", "rove.web.panels", { B: panel }],
    [
      "elsewhere",
      "rove.web.blocks",
      { B: { root: { kind: "leaf", id: "b1", tabs: ["term:B"] }, focus: "b1", next: 2 } },
    ],
    ["elsewhere", "rove.web.visits", [{ taskId: "B", tabId: null, at: 1 }]],
    ["file", "A"],
    ["layout", "A"],
    ["select", "A"],
  ])
  const next = await new Tab().load([])
  expect(next).toMatchObject({ files: ["A", "B"], layouts: ["A", "B"], recent: ["A", "B"] })
})

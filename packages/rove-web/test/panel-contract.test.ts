import { describe, expect, test } from "bun:test"
import { type PanelPush, applyPlan, isPanelPush, panelFields, planPanelPush } from "../src/panels/panel-contract.ts"

const push = (extra: Partial<PanelPush> = {}): PanelPush => ({ taskId: "T1", view: "browser", at: 1, ...extra })

describe("what the page reports about its panel", () => {
  test("a desktop page has a panel, open or shut", () => {
    expect(panelFields({ narrow: false, panelOpen: true })).toEqual({
      panel: true,
      panelOpen: true,
      narrow: false,
    })
    expect(panelFields({ narrow: false, panelOpen: false }).panelOpen).toBe(false)
  })

  test("the views the person closed are named, so an agent is not told that they open", () => {
    expect(panelFields({ narrow: false, panelOpen: false, closed: ["browser"] })).toEqual({
      panel: true,
      panelOpen: false,
      narrow: false,
      panelClosed: ["browser"],
    })
  })

  test("a narrow page has no panel to open, whatever the desktop layout was left at", () => {
    expect(panelFields({ narrow: true, panelOpen: true })).toEqual({
      panel: false,
      panelOpen: false,
      narrow: true,
    })
  })
})

describe("a panel push", () => {
  test("a well-formed request is taken", () => {
    expect(isPanelPush(push({ view: "files", path: "src/a.ts" }))).toBe(true)
  })

  test.each([
    null,
    "x",
    {},
    { ...push(), view: "pdf" },
    { ...push(), at: "1" },
    { ...push(), url: 5 },
    { ...push(), taskId: "" },
  ])("a malformed request is refused: %p", (bad) => {
    expect(isPanelPush(bad)).toBe(false)
  })

  test("the page on that task, with a panel, opens it; any other page only remembers", () => {
    const here = { taskId: "T1", narrow: false }
    expect(planPanelPush(push(), here).show).toBe(true)
    expect(planPanelPush(push(), { ...here, taskId: "T2" }).show).toBe(false)
    expect(planPanelPush(push(), { ...here, taskId: null }).show).toBe(false)
    expect(planPanelPush(push(), { ...here, narrow: true }).show).toBe(false)
  })

  test("every page keeps the view for the task, even one that does not show it", () => {
    expect(planPanelPush(push({ url: "https://example.com/" }), { taskId: "T2", narrow: true })).toEqual({
      tab: "browser",
      url: "https://example.com/",
      show: false,
    })
  })

  test("a path with Files opens the file itself, with Diff its diff", () => {
    const here = { taskId: "T1", narrow: false }
    expect(planPanelPush(push({ view: "files", path: "src/a.ts" }), here)).toEqual({
      tab: "browser",
      path: "src/a.ts",
      show: true,
    })
    expect(planPanelPush(push({ view: "diff", path: "src/a.ts" }), here)).toEqual({
      tab: "diff",
      path: "src/a.ts",
      show: true,
    })
    expect(planPanelPush(push({ view: "diff" }), here)).toEqual({ tab: "diff", show: true })
    expect(planPanelPush(push({ view: "files" }), here)).toEqual({ tab: "files", show: true })
  })

  test("a changed file is read again in a tab already on it, and opens nothing", () => {
    const here = { taskId: "T1", narrow: false }
    const show = push({ view: "files", path: "r.html" })
    const reload = planPanelPush({ ...show, reload: true }, here)
    expect(reload).toEqual({ tab: "browser", path: "r.html", reload: true, show: false })
    const empty = { columns: [], weights: {} }
    expect(applyPlan(empty, reload, 9)).toBe(empty)
    const open = applyPlan(empty, planPanelPush(show, here), 1)
    expect(JSON.stringify(applyPlan(open, reload, 9))).toBe(JSON.stringify(open).replace('"read":1', '"read":9'))
  })

  test("a path means nothing to the Browser, an address nothing to Files", () => {
    const here = { taskId: "T1", narrow: false }
    expect(planPanelPush(push({ view: "browser", path: "a.ts" }), here)).toEqual({ tab: "diff", show: true })
    expect(planPanelPush(push({ view: "files", url: "https://example.com/" }), here)).toEqual({
      tab: "files",
      show: true,
    })
  })
})

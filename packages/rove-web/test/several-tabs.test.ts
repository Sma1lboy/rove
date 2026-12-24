import { afterAll, beforeEach, expect, test } from "bun:test"

const HELPER = `${import.meta.dir}/several-tabs-page.ts`
const shared = new Map<string, string>()

class Tab {
  private own = new Map<string, string>()

  load(steps: readonly (readonly [string, ...unknown[]])[]): Record<string, unknown> {
    const run = Bun.spawnSync([process.execPath, HELPER], {
      stdin: Buffer.from(JSON.stringify({ shared: [...shared], own: [...this.own], steps })),
      env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" },
    })
    if (run.exitCode !== 0) throw new Error(run.stderr.toString())
    const out = JSON.parse(run.stdout.toString().trim().split("\n").at(-1) ?? "")
    this.own = new Map(out.own)
    for (const [key, value] of out.wrote) value === null ? shared.delete(key) : shared.set(key, value)
    return out.shown
  }
}

beforeEach(() => shared.clear())
afterAll(() => shared.clear())

test("a reload keeps this browser tab on its own session, and a new tab opens on the last one used", () => {
  const a = new Tab()
  const b = new Tab()
  a.load([["select", "A"]])
  b.load([["select", "B"]])
  expect(a.load([])).toMatchObject({ session: "A" })
  expect(b.load([])).toMatchObject({ session: "B" })
  const looking = new Tab()
  expect(looking.load([])).toMatchObject({ session: "B" })
  a.load([["select", "OLD"]])
  expect(looking.load([])).toMatchObject({ session: "B" })
})

test("what an earlier version saved still opens, also after the app was closed", () => {
  shared.set("rove.web.selection", JSON.stringify({ taskId: "OLD", tabId: "tab-1" }))
  shared.set("rove.web.panelOpen", "1")
  shared.set("rove.web.railFolded", "1")
  expect(new Tab().load([])).toEqual(expect.objectContaining({ session: "OLD", panel: true, rail: true }))
})

test("a session that ends in one tab does not empty what the next tab opens", () => {
  const a = new Tab()
  a.load([["select", "A"]])
  new Tab().load([["select", "B"]])
  expect(a.load([["ends", "A"]])).toMatchObject({ session: null })
  expect(a.load([])).toMatchObject({ session: null })
  expect(new Tab().load([])).toMatchObject({ session: "B" })
  new Tab().load([["ends", "B"]])
  expect(new Tab().load([])).toMatchObject({ session: null })
})

test("folding the sidebar or closing the panel in one tab leaves the others as they were after a reload", () => {
  const a = new Tab()
  const b = new Tab()
  a.load([
    ["panel", true],
    ["rail", false],
  ])
  b.load([
    ["panel", false],
    ["rail", true],
  ])
  expect(a.load([])).toMatchObject({ panel: true, rail: false })
  expect(new Tab().load([])).toMatchObject({ panel: false, rail: true })
})

test("what another tab saved for its session survives when this tab, open since before, saves its own", () => {
  const panel = { columns: [{ kind: "files" }], weights: {} }
  new Tab().load([
    ["elsewhere", "rove.web.panels", { B: panel }],
    ["elsewhere", "rove.web.chatModeTasks", ["B"]],
    ["elsewhere", "rove.web.visits", [{ taskId: "B", tabId: null, at: 1 }]],
    ["file", "A"],
    ["chat", "A"],
    ["select", "A"],
  ])
  const next = new Tab().load([])
  expect(next).toMatchObject({ files: ["A", "B"], chats: ["A", "B"], recent: ["A", "B"] })
})

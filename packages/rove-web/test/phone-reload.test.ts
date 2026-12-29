import { beforeEach, expect, setDefaultTimeout, test } from "bun:test"

setDefaultTimeout(30_000)
const HELPER = `${import.meta.dir}/phone-reload-page.ts`
let shared: [string, string][] = []
beforeEach(() => {
  shared = []
})

type Step = readonly [string, ...unknown[]]
interface How {
  readonly search?: string
  readonly live?: readonly Record<string, unknown>[]
  readonly cached?: boolean
}

class Phone {
  private own: [string, string][] = []

  load(steps: readonly Step[] = [], how: How = {}): Record<string, unknown> {
    const { search = "", live = ["A", "B", "OLD"].map((id) => ({ id })), cached = true } = how
    const run = Bun.spawnSync([process.execPath, HELPER], {
      stdin: Buffer.from(JSON.stringify({ shared, own: this.own, steps, search, live, cached })),
      env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" },
    })
    if (run.exitCode !== 0) throw new Error(run.stderr.toString())
    const out = JSON.parse(run.stdout.toString().trim().split("\n").at(-1) ?? "")
    this.own = out.own
    shared = out.shared
    return out.shown
  }
}
const inFile = (id: string, path: string): Step[] => [
  ["tap", id],
  ["file", id, path],
]
const LIST = { pane: "sidebar" }

test("a reload comes back to the file, and after going back it stays on the list", () => {
  const phone = new Phone()
  phone.load(inFile("A", "plan.md"))
  expect(phone.load()).toMatchObject({ opened: "workspace", pane: "workspace", session: "A", view: "browser" })
  expect(phone.load([["back"]])).toMatchObject(LIST)
  expect(phone.load()).toMatchObject({ opened: "sidebar", ...LIST })
})

test("a link opens what it names, not the session that was left open", () => {
  const phone = new Phone()
  phone.load(inFile("A", "plan.md"))
  expect(phone.load([], { search: "?task=B" })).toMatchObject({ pane: "workspace", session: "B" })
  expect(phone.load([], { search: "?task=GONE" })).toMatchObject(LIST)
  phone.load(inFile("A", "plan.md"))
  expect(phone.load([], { search: "?space=S" })).toMatchObject({ opened: "sidebar" })
})

test("a session that was deleted or archived meanwhile leads to the list, whatever this browser remembered", () => {
  for (const cached of [true, false])
    for (const live of [[{ id: "B" }], [{ id: "A", deleting: true }, { id: "B" }], []]) {
      const phone = new Phone()
      phone.load(inFile("A", "plan.md"))
      expect(phone.load([], { live, cached }), JSON.stringify({ cached, live })).toMatchObject(LIST)
      expect(phone.load()).toMatchObject(LIST)
    }
})

test("another computer's session comes back when it is listed, and one listed late does not pull you off the list", () => {
  const far = { id: "R", machine: { id: "deck", label: "deck" } }
  const off = { ...far, machine: { ...far.machine, stale: true } }
  const phone = new Phone()
  phone.load([["tap", "R"]], { live: [{ id: "A" }, far] })
  expect(phone.load([], { live: [{ id: "A" }, far], cached: false })).toMatchObject({ pane: "workspace", session: "R" })
  expect(phone.load([], { live: [{ id: "A" }, off], cached: false })).toMatchObject({ pane: "workspace", session: "R" })
  const late = phone.load([["lists", [{ id: "A" }, far]]], { live: [{ id: "A" }], cached: false })
  expect(late).toMatchObject(LIST)
})

test("a screen that crashes twice when it comes back is not opened a third time", () => {
  for (const how of ["dies", "crash"]) {
    const phone = new Phone()
    phone.load(inFile("A", "plan.md"))
    expect(phone.load([[how]])).toMatchObject({ opened: "workspace" })
    expect(phone.load([[how]])).toMatchObject({ opened: "workspace" })
    expect(phone.load(), how).toMatchObject({ opened: "sidebar", ...LIST })
    expect(phone.load(), how).toMatchObject(LIST)
    phone.load(inFile("A", "plan.md"))
    expect(phone.load(), how).toMatchObject({ opened: "workspace" })
  }
})

test("a crash, a good visit and another crash do not add up", () => {
  const phone = new Phone()
  phone.load([["tap", "A"]])
  for (const steps of [[["dies"]], [], [["dies"]], [["dies"]]] as Step[][])
    expect(phone.load(steps)).toMatchObject({ opened: "workspace" })
  expect(phone.load()).toMatchObject(LIST)
})

test("two browser tabs in one session each come back to their own screen and file", () => {
  const a = new Phone()
  const b = new Phone()
  a.load(inFile("A", "a.md"))
  b.load(inFile("A", "b.md"))
  const inA = a.load()
  expect(inA).toMatchObject({ view: "browser" })
  expect(inA.file).toContain("a.md")
  b.load([["view", "A", "terminal"]])
  a.load([["view", "A", "files"]])
  expect(b.load()).toMatchObject({ session: "A", view: "terminal" })
  expect(a.load()).toMatchObject({ session: "A", view: "files" })
  expect(new Phone().load()).toMatchObject(LIST)
})

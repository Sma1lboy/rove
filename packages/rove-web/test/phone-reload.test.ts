import { beforeEach, expect, setDefaultTimeout, test } from "bun:test"
import { lastLine, runApart } from "./fixtures/run-apart.ts"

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

  async load(steps: readonly Step[] = [], how: How = {}): Promise<Record<string, unknown>> {
    const { search = "", live = ["A", "B", "OLD"].map((id) => ({ id })), cached = true } = how
    const said = await runApart([process.execPath, HELPER], {
      stdin: JSON.stringify({ shared, own: this.own, steps, search, live, cached }),
      env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" },
    })
    const out = lastLine(said)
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

test("a reload comes back to the file, and after going back it stays on the list", async () => {
  const phone = new Phone()
  await phone.load(inFile("A", "plan.md"))
  expect(await phone.load()).toMatchObject({ opened: "workspace", pane: "workspace", session: "A", view: "browser" })
  expect(await phone.load([["back"]])).toMatchObject(LIST)
  expect(await phone.load()).toMatchObject({ opened: "sidebar", ...LIST })
})

test("a link opens what it names, not the session that was left open", async () => {
  const phone = new Phone()
  await phone.load(inFile("A", "plan.md"))
  expect(await phone.load([], { search: "?task=B" })).toMatchObject({ pane: "workspace", session: "B" })
  expect(await phone.load([], { search: "?task=GONE" })).toMatchObject(LIST)
  await phone.load(inFile("A", "plan.md"))
  expect(await phone.load([], { search: "?space=S" })).toMatchObject({ opened: "sidebar" })
})

test("a session that was deleted or archived meanwhile leads to the list, whatever this browser remembered", async () => {
  for (const cached of [true, false])
    for (const live of [[{ id: "B" }], [{ id: "A", deleting: true }, { id: "B" }], []]) {
      const phone = new Phone()
      await phone.load(inFile("A", "plan.md"))
      expect(await phone.load([], { live, cached }), JSON.stringify({ cached, live })).toMatchObject(LIST)
      expect(await phone.load()).toMatchObject(LIST)
    }
})

test("another computer's session comes back when it is listed, and one listed late does not pull you off the list", async () => {
  const far = { id: "R", machine: { id: "deck", label: "deck" } }
  const off = { ...far, machine: { ...far.machine, stale: true } }
  const phone = new Phone()
  await phone.load([["tap", "R"]], { live: [{ id: "A" }, far] })
  expect(await phone.load([], { live: [{ id: "A" }, far], cached: false })).toMatchObject({
    pane: "workspace",
    session: "R",
  })
  expect(await phone.load([], { live: [{ id: "A" }, off], cached: false })).toMatchObject({
    pane: "workspace",
    session: "R",
  })
  const late = await phone.load([["lists", [{ id: "A" }, far]]], { live: [{ id: "A" }], cached: false })
  expect(late).toMatchObject(LIST)
})

test("a screen that crashes twice when it comes back is not opened a third time", async () => {
  for (const how of ["dies", "crash"]) {
    const phone = new Phone()
    await phone.load(inFile("A", "plan.md"))
    expect(await phone.load([[how]])).toMatchObject({ opened: "workspace" })
    expect(await phone.load([[how]])).toMatchObject({ opened: "workspace" })
    expect(await phone.load(), how).toMatchObject({ opened: "sidebar", ...LIST })
    expect(await phone.load(), how).toMatchObject(LIST)
    await phone.load(inFile("A", "plan.md"))
    expect(await phone.load(), how).toMatchObject({ opened: "workspace" })
  }
})

test("a crash, a good visit and another crash do not add up", async () => {
  const phone = new Phone()
  await phone.load([["tap", "A"]])
  for (const steps of [[["dies"]], [], [["dies"]], [["dies"]]] as Step[][])
    expect(await phone.load(steps)).toMatchObject({ opened: "workspace" })
  expect(await phone.load()).toMatchObject(LIST)
})

test("two browser tabs in one session each come back to their own screen and file", async () => {
  const a = new Phone()
  const b = new Phone()
  await a.load(inFile("A", "a.md"))
  await b.load(inFile("A", "b.md"))
  const inA = await a.load()
  expect(inA).toMatchObject({ view: "browser" })
  expect(inA.file).toContain("a.md")
  await b.load([["view", "A", "terminal"]])
  await a.load([["view", "A", "files"]])
  expect(await b.load()).toMatchObject({ session: "A", view: "terminal" })
  expect(await a.load()).toMatchObject({ session: "A", view: "files" })
  expect(await new Phone().load()).toMatchObject(LIST)
})

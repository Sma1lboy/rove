import { afterEach, expect, test } from "bun:test"
import { MemorySpace, type SpaceActor, type SpaceApi, SpaceError } from "@sma1lboy/rove-mod-sdk/contract"
import { type BridgeClient, BridgeRequestError } from "../src/bridge.ts"
import { spacePageApi } from "../src/spaces/page-api.ts"
import { LiveSpace, type PageHost } from "../src/spaces/space-live.ts"
import { nextVersion, swapIn } from "../src/spaces/space-stage.ts"

const SPACE = "local.board/board"
const actor = (id: string): SpaceActor => ({ role: "owner", by: { kind: "owner", id, name: id } })
const before = { window: Reflect.get(globalThis, "window"), document: Reflect.get(globalThis, "document") }
const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  Object.assign(globalThis, before)
})

function setup(down = false) {
  const space = new MemorySpace()
  const listeners = new Map<string, (data: unknown) => void>()
  const asked: [string, Record<string, unknown>][] = []
  const line = { muted: false, down, jobs: [] as unknown[] }
  const hooks = new Set<() => void>()
  const push = (event: string, data: unknown) => listeners.get(event)?.(data)
  stops.push(space.on((rev, changes) => line.muted || push("space.data", { space: SPACE, rev, changes })))
  const client = {
    on: (event: string, hear: (data: unknown) => void) => {
      listeners.set(event, hear)
      return () => void listeners.delete(event)
    },
    onOpen: (hook: () => void) => {
      hooks.add(hook)
      hook()
      return () => hooks.delete(hook)
    },
    request: async (op: string, args: Record<string, unknown> = {}) => {
      asked.push([op, args])
      if (line.down) throw new BridgeRequestError("NOT_CONNECTED", "not connected to rove")
      try {
        if (op === "space.write") return space.write(args.writes, actor("me"))
        if (op === "space.open")
          return {
            me: { id: "me", name: "Me", role: "owner" },
            data: space.open(args.since as number | undefined),
            sessions: [{ id: "S1", title: "Fix it", status: "in_progress", working: true }],
            runs: [],
            jobs: line.jobs,
          }
      } catch (err) {
        if (err instanceof SpaceError) throw new BridgeRequestError(err.code, err.message, err.data)
        throw err
      }
      return {}
    },
  } as unknown as BridgeClient
  const reopen = () => {
    for (const hook of hooks) hook()
  }
  const live = new LiveSpace(client, SPACE)
  stops.push(() => live.stop())
  return { space, live, client, asked, line, push, reopen }
}

function page(live: LiveSpace, held = false) {
  const { port1, port2 } = new MessageChannel()
  const said: string[] = []
  const host: PageHost = {
    theme: () => ({ mode: "dark", colors: { ink: "#fff" } }),
    open: (target) => said.push(`open ${target}`),
    run: async (job, params) => ({ job, params }),
    loaded: () => said.push("loaded"),
    typing: () => said.push("typing"),
    failed: (message) => said.push(`failed ${message}`),
  }
  const win = { addEventListener: () => {} } as { rove?: SpaceApi }
  Object.assign(globalThis, { window: win, document: { documentElement: { style: { setProperty: () => {} } } } })
  spacePageApi(port1)
  const attached = live.attach(port2, host, held)
  stops.push(attached.stop, () => port1.close())
  return { rove: win.rove as SpaceApi, said, attached, raw: port1 }
}

const refused = (asked: Promise<unknown>): Promise<unknown> =>
  asked.then(
    () => null,
    (err) => err,
  )

async function until(met: () => boolean): Promise<void> {
  const deadline = Date.now() + 3_000
  while (!met()) {
    if (Date.now() > deadline) throw new Error("never came")
    await Bun.sleep(2)
  }
}

test("a page starts with who is looking, the rows, the sessions and the theme", async () => {
  const { space, live } = setup()
  space.write([{ key: "card/a", value: { text: "Ship" } }], actor("agent"))
  await live.open()
  const { rove } = page(live)
  await rove.ready
  expect(rove.me).toEqual({ id: "me", name: "Me", role: "owner" })
  expect(rove.data.get("card/a")?.value).toEqual({ text: "Ship" })
  expect(rove.sessions.list().map((s) => s.title)).toEqual(["Fix it"])
  expect(rove.theme.colors.ink).toBe("#fff")
})

test("a new version of the page knows the buttons added since the space was opened", async () => {
  const { live, line } = setup()
  await live.open()
  await page(live).rove.ready
  line.jobs = [{ id: "cut", label: "Cut release", params: {}, allowed: false }]
  const { rove } = page(live)
  await rove.ready
  expect(rove.jobs.map(({ label }) => label)).toEqual(["Cut release"])
})

test("a page counts as loaded only once it has its data, and hears the theme from the start", async () => {
  const { live, line, reopen } = setup(true)
  const { rove, raw, said } = page(live)
  const modes: string[] = []
  rove.theme.on(({ mode }) => modes.push(mode))
  raw.postMessage({ type: "loaded" })
  await Bun.sleep(20)
  expect([said, modes]).toEqual([[], []])
  line.down = false
  reopen()
  await rove.ready
  expect([said, modes]).toEqual([["loaded"], ["dark"]])
})

test("a space nobody looks at any more is not opened again", async () => {
  const { live, asked } = setup()
  const opening = live.open()
  void live.open()
  live.stop()
  await opening
  const count = asked.length
  await Bun.sleep(10)
  expect(asked.length).toBe(count)
})

test("a write answers with its row, and every open page hears it once", async () => {
  const { live } = setup()
  const one = page(live).rove
  const two = page(live).rove
  await Promise.all([one.ready, two.ready])
  const heard: (readonly string[])[] = []
  two.data.on("card/", (rows) => heard.push(rows.map((row) => `${row.key}=${row.value}`)))
  two.data.on("other/", (rows) => heard.push(["other", `${rows.length}`]))
  const row = await one.data.set("card/a", 1)
  expect(row).toMatchObject({ key: "card/a", value: 1, rev: 1, by: { id: "me" } })
  await one.data.remove("card/a")
  await until(() => heard.length === 4)
  expect(heard).toEqual([[], ["other", "0"], ["card/a=1"], []])
  expect(one.data.get("card/a")).toBeUndefined()
})

test("two people changing the same card at once both land, because update starts over", async () => {
  const { space, live } = setup()
  space.write([{ key: "n", value: 1 }], actor("agent"))
  const { rove } = page(live)
  await rove.ready
  let tries = 0
  const row = await rove.data.update("n", (value) => {
    if (++tries === 1) space.write([{ key: "n", value: 10 }], actor("someone"))
    return (value as number) + 1
  })
  expect([tries, row.value]).toEqual([2, 11])
  expect(await refused(rove.data.set("n", 5, { ifRev: 1 }))).toMatchObject({ code: "SPACE_CONFLICT" })
})

test("what was missed while away is caught up, also when the next change shows a gap", async () => {
  const { space, live, line, reopen, asked } = setup()
  const { rove } = page(live)
  await rove.ready
  line.muted = true
  space.write([{ key: "a", value: 1 }], actor("agent"))
  reopen()
  await until(() => rove.data.get("a") !== undefined)
  expect(asked.at(-1)).toEqual(["space.open", { space: SPACE, since: 0 }])
  space.write([{ key: "b", value: 1 }], actor("agent"))
  line.muted = false
  space.write([{ key: "c", value: 1 }], actor("agent"))
  await until(() => rove.data.list().length === 3)
  line.muted = true
  space.write([{ key: "a", remove: true }], actor("agent"))
  space.forget(4)
  reopen()
  await until(() => rove.data.list().length === 2)
  expect(rove.data.list().map((row) => row.key)).toEqual(["b", "c"])
})

test("a page out of sight writes nothing until it is shown", async () => {
  const { space, live } = setup()
  const { rove, attached } = page(live, true)
  await rove.ready
  const write = rove.data.set("a", 1)
  await Bun.sleep(20)
  expect(space.open().rev).toBe(0)
  attached.release()
  expect((await write).rev).toBe(1)
})

test("what a page claims beyond the write itself never leaves the browser", async () => {
  const { live, asked, line } = setup()
  const { rove, raw, said } = page(live)
  await rove.ready
  raw.postMessage({ type: "write", id: 90, actor: { role: "owner" }, writes: [{ key: "a", value: 1, by: "x" }] })
  raw.postMessage({ type: "space.clearShared", id: 91, to: "empty" })
  raw.postMessage("nonsense")
  await rove.open("S1")
  await rove.open("https://example.com/a")
  await rove.open("https://ex\u0430mple.com/\u202e")
  for (const target of [
    "https://bank.example@evil.example/",
    "https://%",
    "S2",
    "http://example.com",
    "javascript:alert(1)",
    "file:///etc/hosts",
  ])
    expect(await refused(rove.open(target))).toMatchObject({ code: "FAILED" })
  expect(said).toEqual(["open S1", "open https://example.com/a", "open https://xn--exmple-4nf.com/%E2%80%AE"])
  expect(asked.slice(1)).toEqual([["space.write", { space: SPACE, writes: [{ key: "a", value: 1 }] }]])
  line.down = true
  expect(await refused(rove.data.set("b", 1))).toMatchObject({ code: "OFFLINE" })
})

test("a new version is tried once, after the one known to be good, and waits for a quiet keyboard", () => {
  const stage = (shown: number | null, ...broken: number[]) => ({
    shown,
    broken: Object.fromEntries(broken.map((version) => [version, ["failed"]])),
  })
  expect(nextVersion(stage(null), { version: 0, good: 0 })).toBeNull()
  expect(nextVersion(stage(null), { version: 5, good: 3 })).toBe(3)
  expect(nextVersion(stage(3), { version: 5, good: 3 })).toBe(5)
  expect(nextVersion(stage(3, 5), { version: 5, good: 3 })).toBeNull()
  expect(nextVersion(stage(3, 5), { version: 6, good: 3 })).toBe(6)
  expect(nextVersion(stage(null, 3), { version: 5, good: 3 })).toBe(5)
  expect(nextVersion(stage(null, 3, 5), { version: 5, good: 3 })).toBeNull()
  const waits = [swapIn(10_000, 9_000, 11_000), swapIn(10_000, 9_000, 13_000), swapIn(0, 90_000, 90_000)]
  expect(waits).toEqual([2_000, 0, 0])
  expect([swapIn(38_000, 10_000, 38_000), swapIn(40_000, 10_000, 40_000)]).toEqual([2_000, 0])
})

test("a page can have Rove keep a write until it is saved, and still sees it when it is opened again meanwhile", async () => {
  const { space, live, line, reopen } = setup()
  await live.open()
  const { rove } = page(live)
  await rove.ready
  line.down = true
  let answered = false
  const kept = rove.data.set("el/1", { points: [1, 2] }, { keep: true }).then((row) => {
    answered = true
    return row
  })
  await until(() => live.kept.unsaved.get().count === 1)
  const again = page(live).rove
  await again.ready
  expect([answered, again.data.get("el/1")?.value]).toEqual([false, { points: [1, 2] }])
  line.down = false
  reopen()
  expect((await kept).value).toEqual({ points: [1, 2] })
  expect(space.open()).toMatchObject({ rev: 1 })
})

test("writes sent together land together or not at all", async () => {
  const { space, live } = setup()
  await live.open()
  const { rove } = page(live)
  await rove.ready
  const err = await refused(
    rove.data.write([
      { key: "a", value: 1 },
      { key: "ext/b", value: 2 },
    ]),
  )
  expect([(err as { code: string }).code, space.open().rev]).toEqual(["SPACE_FORBIDDEN", 0])
  const changes = await rove.data.write(
    [
      { key: "a", value: 1 },
      { key: "b", value: 2 },
    ],
    { keep: true },
  )
  expect([changes.map(({ key }) => key), space.open().rev]).toEqual([["a", "b"], 2])
})

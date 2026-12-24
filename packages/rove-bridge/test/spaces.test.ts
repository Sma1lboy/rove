import { afterEach, expect, test } from "bun:test"
import { SpaceFeed } from "../src/ops/spaces/space-feed.ts"
import { spaceOps } from "../src/ops/spaces/space-ops.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

const BOARD = "local.board/board"
const LIST = { spaces: [{ space: BOARD, title: "Board", version: 1, good: 1, shared: false }] }

function serve(answer: (name: string, payload: Record<string, unknown>) => unknown = () => ({}), turnMs?: number) {
  const asked: [string, Record<string, unknown>][] = []
  const feed = new SpaceFeed(
    {
      request: async <T>(name: string, payload?: unknown) => {
        asked.push([name, payload as Record<string, unknown>])
        return answer(name, payload as Record<string, unknown>) as T
      },
    },
    turnMs,
  )
  const h = start({ spaces: feed, areaOps: spaceOps, deviceOf: (token) => (token?.startsWith("dev-") ? token : null) })
  const device = (name: string, headers = {}) => connect(h.url, { Authorization: `Bearer ${name}`, ...headers })
  return { ...h, feed, asked, device }
}

const said = (c: { pushes: { event: string; data: unknown }[] }, event: string) =>
  c.pushes.filter((push) => push.event === event).map((push) => push.data)

async function until(met: () => boolean): Promise<void> {
  const deadline = Date.now() + 5_000
  while (!met()) {
    if (Date.now() > deadline) throw new Error("never came")
    await Bun.sleep(5)
  }
}

test("the bridge says who asks: whatever a page claims about itself is replaced by the device", async () => {
  const h = serve()
  const c = await h.device("dev-phone")
  const actor = { role: "owner", by: { kind: "agent", id: "someone", name: "Someone" } }
  await c.call("space.write", { space: BOARD, actor, writes: [{ key: "a", value: 1 }] })
  await c.call("space.clearShared", { space: BOARD, to: "empty" })
  const mine = { role: "owner", by: { kind: "owner", id: "dev-phone", name: "dev-phone" } }
  expect(h.asked).toEqual([
    ["space.write", { space: BOARD, writes: [{ key: "a", value: 1 }], actor: mine }],
    ["space.clearShared", { space: BOARD, to: "empty", actor: mine }],
  ])
  const opened = await c.call("space.open", { space: BOARD })
  expect(opened.result).toEqual({ me: { id: "dev-phone", name: "dev-phone", role: "owner" } })
})

test("a refusal keeps its code and what came with it", async () => {
  const rows = [{ key: "a", value: 2, rev: 4 }]
  const h = serve(() => {
    throw Object.assign(new Error("moved"), { data: { code: "SPACE_CONFLICT", rows } })
  })
  const c = await connect(h.url, AUTH)
  const reply = await c.call("space.write", { space: BOARD, writes: [] })
  expect(reply.error).toMatchObject({ code: "SPACE_CONFLICT", message: "moved", rows })
})

test("only a connection that has the space open hears about it, until it closes it", async () => {
  const h = serve((name, { space }) => {
    if (name === "space.open" && space !== BOARD)
      throw Object.assign(new Error("no such space"), { data: { code: "SPACE_NOT_FOUND" } })
    return {}
  })
  const [a, b, refused] = await Promise.all([h.device("dev-a"), h.device("dev-b"), h.device("dev-c")])
  await a.call("space.open", { space: BOARD })
  await refused.call("space.open", { space: "local.other/x" })
  const change = (rev: number, space = BOARD) => h.feed.push("space.data", { space, rev, changes: [] })
  change(1)
  change(1, "local.other/x")
  await until(() => said(a, "space.data").length === 1)
  await a.call("space.close", { space: BOARD })
  change(2)
  await Promise.all([a, b, refused].map((c) => c.call("space.list")))
  expect(said(a, "space.data")).toEqual([{ space: BOARD, rev: 1, changes: [] }])
  expect(said(b, "space.data")).toEqual([])
  expect(said(refused, "space.data")).toEqual([])
})

test("everyone hears the list, a late comer the last one, and after the daemon was away those with a space open ask again", async () => {
  const h = serve(() => LIST)
  const early = await h.device("dev-a")
  await early.call("space.open", { space: BOARD })
  await h.feed.resync()
  const late = await h.device("dev-b")
  await until(() => said(late, "spaces").length === 1)
  await late.call("space.list")
  expect(said(early, "spaces")).toEqual([LIST])
  expect(said(late, "spaces")).toEqual([LIST])
  expect(said(early, "space.again")).toHaveLength(1)
  expect(said(late, "space.again")).toEqual([])
})

test("a daemon that is away takes nothing off the screen, and a space opened meanwhile is opened when it is back", async () => {
  let away = false
  const h = serve(() => {
    if (away) throw new Error("socket closed")
    return LIST
  })
  const c = await h.device("dev-a")
  await h.feed.resync()
  away = true
  expect((await c.call("space.open", { space: BOARD })).error).toBeDefined()
  await h.feed.resync()
  away = false
  await h.feed.resync()
  await until(() => said(c, "space.again").length === 2)
  expect(said(c, "spaces")).toEqual([LIST, LIST])
})

test("one page at a time looks at a new version, however it is connected, the next one only when the first says nothing", async () => {
  const ask = { space: BOARD, version: 3 }
  const h = serve(undefined, 60)
  const native = await h.device("dev-native")
  await native.call("hello")
  const first = await h.device("dev-a")
  await first.call("hello", { spaces: true })
  await first.call("hello")
  const second = await h.device("dev-b", { "Sec-WebSocket-Protocol": "rove.v1" })
  await second.call("hello", { spaces: true })
  h.feed.check(ask)
  await until(() => said(second, "space.check").length === 1)
  expect(said(first, "space.check")).toEqual([])
  await until(() => said(first, "space.check").length === 1)
  await first.call("space.report", { ...ask, ok: true, errors: [] })

  h.feed.check({ ...ask, version: 4 })
  await until(() => said(second, "space.check").length === 2)
  await second.call("space.report", { ...ask, version: 4, ok: true, errors: [] })
  await Bun.sleep(120)
  expect(said(first, "space.check")).toEqual([ask])
  expect(said(native, "space.check")).toEqual([])
})

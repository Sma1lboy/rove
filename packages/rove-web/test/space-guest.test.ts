import { afterEach, beforeEach, expect, test } from "bun:test"
import { GuestSpaceClient } from "../src/spaces/guest/guest-client.ts"
import { LiveSpace } from "../src/spaces/space-live.ts"

const SPACE = "local.board/board"
const INFO = { space: SPACE, title: "Board", version: 4, good: 4, shared: true }
type Asked = { id: number; op: string; args: Record<string, unknown> }

class Socket {
  static readonly OPEN = 1
  static all: Socket[] = []
  readyState = 1
  sent: Asked[] = []
  onopen: (() => void) | null = null
  onclose: ((ev: { code: number }) => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  constructor() {
    Socket.all.push(this)
  }
  send(raw: string) {
    this.sent.push(JSON.parse(raw))
  }
  close() {}
  say(frame: unknown) {
    this.onmessage?.({ data: JSON.stringify(frame) })
  }
  ops() {
    return this.sent.map(({ op }) => op)
  }
  async answer(op: string, result: unknown, error?: Record<string, unknown>) {
    const asked = this.sent.filter((one) => one.op === op).at(-1)
    if (!asked) throw new Error(`nobody asked ${op}`)
    this.say(error ? { id: asked.id, ok: false, error } : { id: asked.id, ok: true, result })
    await Bun.sleep(2)
    return asked
  }
}

const NAMES = ["WebSocket", "window", "document", "localStorage"] as const
const before = NAMES.map((name) => [name, Reflect.get(globalThis, name)] as const)
const kept = new Map<string, string>()
beforeEach(() => {
  Socket.all = []
  kept.clear()
  Object.assign(globalThis, {
    WebSocket: Socket,
    localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) },
    document: { visibilityState: "visible", addEventListener: () => {} },
    window: {
      addEventListener: () => {},
      clearTimeout: () => {},
      setTimeout: (run: () => void) => {
        retry = run
        return 1
      },
    },
  })
})
afterEach(() => Object.assign(globalThis, Object.fromEntries(before)))

const joins = (ws: Socket) => ws.ops().filter((op) => op === "space.join").length
const hello = { protocol: 1, name: "", space: { space: SPACE, role: "operate" } }
const me = { id: "l1#1", name: "Ann", role: "operate" }
const opened = { me, info: INFO, data: { rev: 0, changes: [] }, sessions: [{ id: "t1" }], runs: [], jobs: [] }

let retry: () => void = () => {}

async function connect(client = new GuestSpaceClient("ws://x", "space-1"), greeting = hello) {
  if (Socket.all.length === 0 || client.conn.get().state !== "retrying") client.start()
  const ws = Socket.all.at(-1) as Socket
  ws.onopen?.()
  await ws.answer("hello", greeting)
  return { client, ws }
}

test("the name goes first, then the space opens; the number is asked for again next time", async () => {
  const { client, ws } = await connect()
  const live = new LiveSpace(client, SPACE)
  await Bun.sleep(2)
  expect(client.room).toEqual({ space: SPACE, role: "operate" })
  expect(ws.ops()).toEqual(["hello"])
  client.enter("Ann")
  await Bun.sleep(2)
  expect(ws.ops()).toEqual(["hello", "space.join"])
  expect((await ws.answer("space.join", { me, ticket: "1.abc" })).args).toEqual({ name: "Ann" })
  await ws.answer("space.open", opened)
  expect(client.info.get()?.title).toBe("Board")
  expect(client.me.get()).toEqual(me as never)
  live.stop()
  const again = await connect()
  again.client.enter("Ann")
  await Bun.sleep(2)
  expect(again.ws.sent.at(-1)).toMatchObject({ op: "space.join", args: { ticket: "1.abc" } })
})

test("a receipt goes out for each answer that carries data, and for nothing else", async () => {
  const { client, ws } = await connect()
  const receipts = () => ws.sent.filter(({ op }) => op === "space.got").map(({ args }) => args.id)
  void client.request("space.open", { space: SPACE })
  const open = await ws.answer("space.open", opened)
  void client.request("space.file", { path: "index.html" })
  const file = await ws.answer("space.file", { size: 1, base64: "x" })
  void client.request("space.write", {})
  await ws.answer("space.write", {})
  client.request("space.file", { path: "gone.js" }).catch(() => {})
  await ws.answer("space.file", null, { code: "SPACE_NOT_FOUND", message: "no" })
  expect(receipts()).toEqual([open.id, file.id])
})

test("told to slow down, a read waits as long as it was told and asks again", async () => {
  const { client, ws } = await connect()
  const reads = () => ws.ops().filter((op) => op === "space.file").length
  const file = client.request("space.file", { path: "a.js" })
  await ws.answer("space.file", null, { code: "SPACE_SLOW_DOWN", message: "slow", retryMs: 30 })
  expect(reads()).toBe(1)
  await Bun.sleep(40)
  expect(reads()).toBe(2)
  await ws.answer("space.file", { size: 1, base64: "x" })
  expect(await file).toEqual({ size: 1, base64: "x" })
})

test("what waits for the connection runs at once when it is there, so a failed read is not repeated for ever", async () => {
  const { client, ws } = await connect()
  let ran = 0
  client.onOpen(() => ran++)
  client.enter("Ann")
  await Bun.sleep(2)
  expect(ran).toBe(0)
  await ws.answer("space.join", { me, ticket: "1.abc" })
  expect(ran).toBe(1)
  client.onOpen(() => ran++)
  expect(ran).toBe(2)
})

async function dropAndReturn(client: GuestSpaceClient, ws: Socket) {
  ws.onclose?.({ code: 1006 })
  retry()
  return (await connect(client)).ws
}

test("a refused entry says why, and trying again lets the waiting page open", async () => {
  const { client, ws } = await connect()
  let ran = 0
  client.onOpen(() => ran++)
  client.enter("Ann")
  await Bun.sleep(2)
  await ws.answer("space.join", null, { code: "BAD_ARGS", message: "the name is not text" })
  expect([client.refused.get(), ran]).toEqual(["the name is not text", 0])
  client.comeIn()
  await Bun.sleep(2)
  await ws.answer("space.join", { me, ticket: "1.abc" })
  expect([client.refused.get(), ran]).toEqual([null, 1])
})

test("drops before the name is given leave one entry, on the newest connection", async () => {
  const { client, ws } = await connect()
  let ran = 0
  client.onOpen(() => ran++)
  const second = await dropAndReturn(client, ws)
  const third = await dropAndReturn(client, second)
  client.enter("Ann")
  await Bun.sleep(2)
  expect([ws, second, third].map(joins)).toEqual([0, 0, 1])
  await third.answer("space.join", { me, ticket: "1.abc" })
  expect(ran).toBe(1)
})

test("an entry told to wait does not go on after the connection it belonged to is gone", async () => {
  const { client, ws } = await connect()
  client.enter("Ann")
  await Bun.sleep(2)
  await ws.answer("space.join", null, { code: "SPACE_SLOW_DOWN", message: "slow", retryMs: 40 })
  expect(client.fullUntil.get()).toBeGreaterThan(Date.now())
  const next = await dropAndReturn(client, ws)
  await Bun.sleep(60)
  expect(joins(next)).toBe(1)
  await next.answer("space.join", { me, ticket: "1.abc" })
  expect(client.fullUntil.get()).toBeNull()
})

test("someone who only looks goes in even when the link has no entries left", async () => {
  const { client, ws } = await connect(undefined, { ...hello, space: { space: SPACE, role: "view" } })
  let ran = 0
  client.onOpen(() => ran++)
  client.enter("Bo")
  await Bun.sleep(2)
  await ws.answer("space.join", null, { code: "SPACE_SLOW_DOWN", message: "slow", retryMs: 3_600_000 })
  expect([ran, client.fullUntil.get()]).toEqual([1, null])
})

const openedLink = (code: string) => kept.set("rove.relay", JSON.stringify({ server: "https://relay.example", code }))

test("each link keeps its own number", async () => {
  openedLink("board")
  const board = await connect()
  board.client.enter("Ann")
  await Bun.sleep(2)
  await board.ws.answer("space.join", { me, ticket: "1.board" })
  openedLink("notes")
  const other = await connect()
  other.client.enter("Ann")
  await Bun.sleep(2)
  expect(other.ws.sent.at(-1)?.args).toEqual({ name: "Ann" })
})

test("a space that is removed is told apart from one that is loading", async () => {
  const { client, ws } = await connect()
  ws.say({ event: "spaces", data: { spaces: [] } })
  expect(client.gone.get()).toBe(true)
  ws.say({ event: "spaces", data: { spaces: [INFO] } })
  expect([client.gone.get(), client.info.get()?.title]).toEqual([false, "Board"])
})

import { describe, expect, test } from "bun:test"
import type { BridgeClient } from "../src/bridge.ts"
import { createKeysOut, heldKeys } from "../src/terminal/input/keys-out.ts"
import { FakeSocket, advance, connected, dropAndWaitForRetry, fakePage } from "./fixtures/fake-bridge-socket.ts"

fakePage()

const STREAM = "T1::tab-1"

function terminal(client: BridgeClient) {
  const at = { stream: STREAM as string | null, alive: true, reattached: 0 }
  const keys = createKeysOut({
    client,
    name: STREAM,
    getStream: () => at.stream,
    isAlive: () => at.alive,
    reattach: () => at.reattached++,
  })
  return { at, keys }
}

const typed = (ws: FakeSocket) =>
  ws.sent.filter((s) => s.op === "term.input").map((s) => s.args as { data: string; seq: number; again?: boolean })

function answer(ws: FakeSocket, reply: (data: string) => object = () => ({ ok: true, result: {} })) {
  for (const s of ws.sent.filter((one) => one.op === "term.input"))
    ws.onmessage?.({ data: JSON.stringify({ id: s.id, ...reply((s.args as { data: string }).data) }) })
}

async function reconnect(hello: object = { protocol: 1, inputOnce: true }) {
  dropAndWaitForRetry()
  const ws = FakeSocket.all.at(-1) as FakeSocket
  ws.open()
  const req = ws.sent.find((s) => s.op === "hello")
  ws.onmessage?.({ data: JSON.stringify({ id: req?.id, ok: true, result: hello }) })
  await Promise.resolve()
  return ws
}

const settled = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe("keys typed into a terminal", () => {
  test("typed while the connection is down are sent once it is back, in order", async () => {
    const client = await connected()
    const { at, keys } = terminal(client)
    dropAndWaitForRetry()
    keys.send("l")
    keys.send("s\r")
    await settled()
    const ws = await reconnect()
    at.stream = null
    keys.send("p")
    at.stream = STREAM
    keys.flush()
    expect(typed(ws).map((k) => k.data)).toEqual(["l", "s\r", "p"])
    expect(heldKeys.get()[STREAM]).toBeUndefined()
  })

  test("in flight when the connection dropped are sent again marked as a repeat", async () => {
    const client = await connected()
    const { keys } = terminal(client)
    keys.send("ls\r")
    const ws = await reconnect()
    await settled()
    keys.flush()
    expect(typed(ws)).toEqual([
      { stream: STREAM, data: "ls\r", from: expect.any(String), seq: 1, again: true },
    ] as never)
  })

  test("in flight when the connection dropped are held, not repeated, when the bridge cannot tell", async () => {
    const client = await connected()
    const { keys } = terminal(client)
    keys.send("ls\r")
    const ws = await reconnect({ protocol: 1 })
    await settled()
    keys.flush()
    expect(typed(ws)).toEqual([])
    expect(heldKeys.get()[STREAM]?.text).toBe("ls⏎")
    heldKeys.get()[STREAM]?.send()
    expect(typed(ws).map((k) => k.data)).toEqual(["ls\r"])
    expect(heldKeys.get()[STREAM]).toBeUndefined()
  })

  test("the bridge refused as unconfirmed are held, and Discard forgets them", async () => {
    const client = await connected()
    const { keys } = terminal(client)
    keys.send("y\r")
    answer(FakeSocket.all[0], () => ({ ok: false, error: { code: "UNCONFIRMED", message: "x" } }))
    await settled()
    expect(heldKeys.get()[STREAM]?.text).toBe("y⏎")
    keys.send("n")
    expect(heldKeys.get()[STREAM]?.text).toBe("y⏎n")
    heldKeys.get()[STREAM]?.drop()
    expect(heldKeys.get()[STREAM]).toBeUndefined()
    keys.flush()
    expect(typed(FakeSocket.all[0]).map((k) => k.data)).toEqual(["y\r"])
  })

  test("the bridge was not attached for are sent again after one reattach", async () => {
    const client = await connected()
    const { at, keys } = terminal(client)
    keys.send("a")
    keys.send("b")
    answer(FakeSocket.all[0], () => ({ ok: false, error: { code: "NOT_ATTACHED", message: "x" } }))
    await settled()
    expect(at.reattached).toBe(1)
    FakeSocket.all[0].sent.length = 0
    keys.flush()
    expect(typed(FakeSocket.all[0]).map((k) => [k.data, k.again])).toEqual([
      ["a", undefined],
      ["b", undefined],
    ])
  })

  test("typed more than twenty seconds before the connection came back wait for the person", async () => {
    const client = await connected()
    const { keys } = terminal(client)
    dropAndWaitForRetry()
    keys.send("rm -rf build\r")
    advance(21_000)
    const ws = await reconnect()
    keys.flush()
    expect(typed(ws)).toEqual([])
    expect(heldKeys.get()[STREAM]?.text).toBe("rm -rf build⏎")
    heldKeys.get()[STREAM]?.drop()
  })

  test("the terminal's own reports are not kept for later", async () => {
    const client = await connected()
    const { keys } = terminal(client)
    dropAndWaitForRetry()
    keys.send("\x1b[I")
    keys.send("\x1b[12;40R")
    const ws = await reconnect()
    keys.flush()
    expect(typed(ws)).toEqual([])
  })
})

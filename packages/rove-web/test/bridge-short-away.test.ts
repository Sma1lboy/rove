import { describe, expect, test } from "bun:test"
import { FakeSocket, advance, connected, fakePage, hellos, later, push, wake } from "./fixtures/fake-bridge-socket.ts"

fakePage()

describe("a page left for less than three seconds", () => {
  const away = (ms: number) => {
    ;(document as { visibilityState: string }).visibilityState = "hidden"
    wake()
    advance(ms)
    ;(document as { visibilityState: string }).visibilityState = "visible"
    wake("visibilitychange", "pageshow", "online")
  }

  const pass = async (ms: number) => {
    for (let t = 0; t < ms; t += 100) {
      advance(100)
      await Promise.resolve()
    }
  }

  function answersAfter(ms: number) {
    const ws = FakeSocket.all[0]
    const send = ws.send.bind(ws)
    ws.send = (raw: string) => {
      send(raw)
      const { id } = JSON.parse(raw)
      later(ms, () => ws.onmessage?.({ data: JSON.stringify({ id, ok: true, result: { protocol: 1 } }) }))
    }
  }

  test("reconnects within ten seconds when the connection died meanwhile", async () => {
    const client = await connected()
    push()
    away(2000)
    advance(8000)
    expect(client.conn.get().state).toBe("retrying")
    advance(500)
    expect(FakeSocket.all).toHaveLength(2)
  })

  test("reconnects when only what arrived before it died is delivered on return", async () => {
    const client = await connected()
    away(2000)
    push()
    advance(8500)
    expect(client.conn.get().state).toBe("retrying")
  })

  test("does not take the answer to a check from before the trip as proof", async () => {
    const client = await connected()
    wake()
    await pass(1000)
    away(2500)
    FakeSocket.all[0].answerHello()
    await pass(11_500)
    expect(client.conn.get().state).toBe("retrying")
  })

  test("reconnects when it dies on the second of two quick trips away", async () => {
    const client = await connected()
    away(1000)
    FakeSocket.all[0].answerHello()
    await Promise.resolve()
    away(500)
    await pass(11_500)
    expect(client.conn.get().state).toBe("retrying")
  })

  test("a live connection is checked once and nothing else happens", async () => {
    const client = await connected()
    const views: unknown[] = []
    let opened = 0
    client.onOpen(() => opened++)
    client.conn.subscribe(() => views.push(client.conn.get()))
    answersAfter(50)
    push()
    away(2000)
    await pass(2000)
    expect(FakeSocket.all[0].sent.map((s) => s.op)).toEqual(["hello", "hello"])
    expect(views).toEqual([])
    expect(opened).toBe(1)
  })

  for (const rtt of [3000, 5000])
    test(`twenty trips on a ${rtt / 1000}s round trip never reconnect`, async () => {
      const client = await connected()
      answersAfter(rtt)
      for (let i = 0; i < 20; i++) {
        away(700)
        await pass(800)
      }
      await pass(20_000)
      expect(client.conn.get()).toMatchObject({ state: "open", failures: 0 })
      expect(FakeSocket.all).toHaveLength(1)
      expect(hellos()).toBeLessThanOrEqual(1 + Math.ceil(30_000 / rtt) + 1)
    })

  test("twenty trips in four seconds on a fast link send no string of checks", async () => {
    await connected()
    answersAfter(20)
    for (let i = 0; i < 20; i++) {
      away(100)
      await pass(100)
    }
    await pass(10_000)
    expect(hellos()).toBeLessThanOrEqual(1 + 3)
  })
})

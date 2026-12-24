import { describe, expect, test } from "bun:test"
import type { BridgeClient } from "../src/bridge.ts"
import { byHand, fileByHand } from "../src/lib/cut-short.ts"
import { ImageLoader } from "../src/transcript/transcript-image-store.ts"
import { FakeSocket, advance, connected, dropAndWaitForRetry, fakePage } from "./fixtures/fake-bridge-socket.ts"

fakePage()

const last = () => FakeSocket.all.at(-1) as FakeSocket
const say = (data: string) => last().onmessage?.({ data })
const idOf = (path: string) =>
  last()
    .sent.filter((s) => (s.args as { path?: string } | undefined)?.path === path)
    .at(-1)?.id as number
const ask = (client: BridgeClient, path: string) => client.request<string>("diff.file", { path })
const answer = (id: number, result: string) => JSON.stringify({ id, ok: true, result })
const pieces = (id: number, result: string, size: number) => {
  const whole = answer(id, result)
  return Array.from(
    { length: Math.ceil(whole.length / size) },
    (_, i) => `~${id} ${i * size} ${whole.length} ${whole.slice(i * size, (i + 1) * size)}`,
  )
}
const back = async () => {
  dropAndWaitForRetry()
  last().open()
  last().answerHello()
  for (let i = 0; i < 3; i++) await Promise.resolve()
}

describe("an answer that comes in pieces", () => {
  test("the page says it takes them", async () => {
    await connected()
    expect(last().sent[0]?.args).toMatchObject({ pieces: true })
  })

  test("two at once are put together apart, and a short message between them is not held back", async () => {
    const client = await connected()
    const done: string[] = []
    const [one, two, short] = ["one", "two", "short"].map(async (name) => {
      const text = await ask(client, name)
      done.push(name)
      return text
    })
    const [a, b] = [pieces(idOf("one"), "城市😀~1 0 5 x".repeat(9), 7), pieces(idOf("two"), "other".repeat(9), 9)]
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i]) say(a[i] as string)
      if (b[i]) say(b[i] as string)
      if (i === 1) {
        say(answer(idOf("short"), "short"))
        await short
      }
    }
    expect(await one).toBe("城市😀~1 0 5 x".repeat(9))
    expect(await two).toBe("other".repeat(9))
    expect(done[0]).toBe("short")
  })

  test("a slow line is waited for while pieces arrive, a dead one is noticed as fast as ever", async () => {
    const client = await connected()
    ask(client, "long").catch(() => {})
    const sent = pieces(idOf("long"), "x".repeat(1000), 10)
    for (const piece of sent.slice(0, 60)) {
      advance(7000)
      say(piece)
    }
    expect(client.conn.get().state).toBe("open")
    advance(8100)
    expect(client.conn.get().state).toBe("retrying")
  })

  test.each([undefined, true])("a bridge that says acks: %p is told how much came only when it asks", async (acks) => {
    FakeSocket.hello = { protocol: 1, acks }
    const client = await connected()
    for (let round = 0; round < 2; round++) {
      const asked = ask(client, "long").catch((err) => err.code)
      const all = pieces(idOf("long"), "x".repeat(200_000), 16_384)
      for (const piece of all.slice(0, 9)) say(piece)
      expect(last().arrived).toEqual(acks ? ["~65536", "~131072"] : [])
      await back()
      await asked
    }
  })

  test("half an answer is thrown away with its connection, and the next one starts anew", async () => {
    const client = await connected()
    const first = ask(client, "long").catch((err) => err.code)
    const old = pieces(idOf("long"), "old".repeat(20), 10)
    say(old[0] as string)
    await back()
    expect(await first).toBe("NOT_CONNECTED")
    const again = ask(client, "long")
    say(old[1] as string)
    for (const piece of pieces(idOf("long"), "new".repeat(20), 10)) say(piece)
    expect(await again).toBe("new".repeat(20))
  })

  test.each([0, 1])("an answer without its piece %i is never shown: the connection is replaced", async (missing) => {
    const client = await connected()
    const asked = ask(client, "long").catch((err) => err.code)
    for (const [i, piece] of pieces(idOf("long"), "x".repeat(50), 10).entries()) if (i !== missing) say(piece)
    expect(client.conn.get().state).toBe("retrying")
    expect(await asked).toBe("NOT_CONNECTED")
  })

  test("one that is cut off three times is not asked for again, and everything else goes on", async () => {
    const client = await connected()
    const errors: string[] = []
    const count = (path: string) => ask(client, path).catch((err) => void errors.push(err.code))
    for (let i = 0; i < 3; i++) {
      const asked = count("long")
      say(`~${idOf("long")} 0 ${50 * 1024 * 1024} {"id":`)
      await back()
      await asked
    }
    await count("long")
    const changed = client.request("diff.file", { path: "long", scope: "working" }).catch((err) => err.code)
    expect(last().sent.filter((s) => s.op === "diff.file")).toEqual([])
    expect(await changed).toBe("CUT_SHORT")
    expect(errors).toEqual(["NOT_CONNECTED", "NOT_CONNECTED", "NOT_CONNECTED", "CUT_SHORT"])
    const other = ask(client, "other")
    say(answer(idOf("other"), "fine"))
    expect(await other).toBe("fine")
    expect(client.conn.get().state).toBe("open")
  })

  const pressEnds = () => new Promise((done) => setTimeout(done))
  const cutThrice = async (client: BridgeClient, args: Record<string, unknown>) => {
    for (let i = 0; i < 3; i++) {
      const asked = client.request("file.part", args).catch(() => {})
      say(`~${idOf(String(args.path))} 0 ${50 * 1024 * 1024} {"id":`)
      await back()
      await asked
    }
  }
  const asked = () => last().sent.filter((s) => s.op === "file.part").length
  const refused = async (client: BridgeClient, args: Record<string, unknown>) => {
    const before = asked()
    const said = client.request("file.part", args).catch((err) => err.code)
    return asked() === before && (await said) === "CUT_SHORT"
  }

  test("a press of Retry asks again with three tries, for every part of that file and no other", async () => {
    const client = await connected()
    const [first, second, other] = [
      { taskId: "t", path: "a.csv", offset: 0, length: 9 },
      { taskId: "t", path: "a.csv", offset: 9, length: 9 },
      { taskId: "t", path: "b.csv", offset: 0, length: 9 },
    ]
    for (const args of [first, second, other]) await cutThrice(client, args)
    expect([await refused(client, first), await refused(client, second), await refused(client, other)]).toEqual([
      true,
      true,
      true,
    ])
    const pressed = byHand(() => client.request<string>("file.part", first))
    expect(asked()).toBe(1)
    say(answer(idOf("a.csv"), "one"))
    expect(await pressed).toBe("one")
    await pressEnds()
    expect(await refused(client, other)).toBe(true)
    await cutThrice(client, second)
    expect(await refused(client, second)).toBe(true)
  })

  test("a picture is asked for again by a press of its Retry, not by the page itself", async () => {
    const client = await connected()
    const long = { path: "/a/one.png" }
    const ask = () => client.request("attachment.get", long).catch(() => {})
    for (let i = 0; i < 3; i++) {
      const cut = ask()
      say(`~${idOf(long.path)} 0 ${50 * 1024 * 1024} {"id":`)
      await back()
      await cut
    }
    const loader = new ImageLoader(client, { createUrl: () => "blob:one", revokeUrl: () => {} })
    loader.mount(long.path, () => null)
    await pressEnds()
    const asks = () => last().sent.filter((s) => s.op === "attachment.get").length
    loader.retry(long.path)
    await pressEnds()
    expect([loader.snapshot(long.path).kind, asks()]).toEqual(["failed", 0])
    fileByHand(long.path)
    loader.retry(long.path)
    say(JSON.stringify({ id: idOf(long.path), ok: true, result: { base64: "AQID" } }))
    await pressEnds()
    expect([loader.snapshot(long.path).kind, asks()]).toEqual(["ready", 1])
  })

  test("a press while the connection is away counts once it is back", async () => {
    const client = await connected()
    const long = { taskId: "t", path: "a.csv", offset: 0, length: 9 }
    await cutThrice(client, long)
    last().readyState = 3
    expect(await byHand(() => client.request("file.part", long)).catch((err) => err.code)).toBe("NOT_CONNECTED")
    await pressEnds()
    await back()
    const again = client.request<string>("file.part", long)
    say(answer(idOf("a.csv"), "fine"))
    expect(await again).toBe("fine")
  })

  test("once known to be large, a cut before its first piece counts too; a short one never does", async () => {
    const client = await connected()
    const cut = async (path: string, first: boolean) => {
      const asked = ask(client, path).catch((err) => err.code)
      if (first) say(`~${idOf(path)} 0 ${50 * 1024 * 1024} {"id":`)
      await back()
      return asked
    }
    for (const first of [true, false, false]) expect(await cut("long", first)).toBe("NOT_CONNECTED")
    expect(await ask(client, "long").catch((err) => err.code)).toBe("CUT_SHORT")
    for (let i = 0; i < 4; i++) expect(await cut("short", false)).toBe("NOT_CONNECTED")
    const short = ask(client, "short")
    say(answer(idOf("short"), "fine"))
    expect(await short).toBe("fine")
  })

  test("only the same question is stopped, and one lost connection counts once however often it was asked", async () => {
    const client = await connected()
    const errors: string[] = []
    const read = (name: string) =>
      client.request<string>("doc.read", { taskId: "t", name }).catch((err) => void errors.push(err.code))
    const cutBoth = async () => {
      const asked = [read("big"), read("big")]
      const ids = last().sent.filter((s) => s.op === "doc.read")
      for (const { id } of ids) say(`~${id} 0 ${50 * 1024 * 1024} {"id":`)
      await back()
      await Promise.all(asked)
      return ids.length
    }
    expect([await cutBoth(), await cutBoth(), await cutBoth()]).toEqual([2, 2, 2])
    await read("big")
    expect(errors.at(-1)).toBe("CUT_SHORT")
    const small = read("small")
    say(
      answer(
        last()
          .sent.filter((s) => s.op === "doc.read")
          .at(-1)?.id as number,
        "fine",
      ),
    )
    expect(await small).toBe("fine")
  })
})

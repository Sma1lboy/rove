import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { BridgeClient } from "../src/bridge.ts"
import { PART_BYTES, storeAttachment } from "../src/transcript/uploads/engine.ts"
import {
  FakeSocket,
  advance,
  clockJumps,
  connected,
  dropAndWaitForRetry,
  fakePage,
  hellos,
  push,
  wake,
} from "./fixtures/fake-bridge-socket.ts"

fakePage()

describe("a page coming back from sleep", () => {
  test("drops a socket that no longer answers and reconnects", async () => {
    const client = await connected()
    wake()
    advance(7999)
    expect(client.conn.get().state).toBe("open")
    advance(1)
    expect(client.conn.get().state).toBe("retrying")
    advance(500)
    expect(FakeSocket.all).toHaveLength(2)
  })

  test("keeps a socket that answers", async () => {
    const client = await connected()
    wake()
    FakeSocket.all[0].answerHello()
    await Promise.resolve()
    advance(10_000)
    expect(client.conn.get().state).toBe("open")
    expect(FakeSocket.all).toHaveLength(1)
  })

  test("skips the rest of a long backoff", async () => {
    await connected()
    dropAndWaitForRetry()
    dropAndWaitForRetry()
    dropAndWaitForRetry()
    dropAndWaitForRetry()
    dropAndWaitForRetry()
    const before = FakeSocket.all.length
    FakeSocket.all.at(-1)?.onclose?.()
    wake()
    expect(FakeSocket.all).toHaveLength(before + 1)
  })

  test("a close during the probe counts once", async () => {
    const client = await connected()
    wake()
    FakeSocket.all[0].onclose?.()
    advance(8000)
    expect(client.conn.get().failures).toBe(1)
    expect(FakeSocket.all).toHaveLength(2)
  })
})

describe("one foreground on a phone", () => {
  test("sends one probe for the burst of wake events", async () => {
    await connected()
    wake("visibilitychange", "pageshow", "online")
    FakeSocket.all[0].answerHello()
    await Promise.resolve()
    wake("visibilitychange", "pageshow")
    expect(hellos()).toBe(2)
  })

  test("a slow answer is fine while anything else keeps arriving", async () => {
    const client = await connected()
    wake()
    for (let i = 0; i < 4; i++) {
      advance(5000)
      push()
    }
    expect(client.conn.get().state).toBe("open")
    expect(FakeSocket.all).toHaveLength(1)
  })
})

describe("a socket that dies without closing while the page stays open", () => {
  test("is noticed after a long spell of silence and replaced", async () => {
    const client = await connected()
    advance(20_000)
    expect(hellos()).toBe(1)
    advance(10_000)
    expect(hellos()).toBe(2)
    advance(8000)
    expect(client.conn.get().state).toBe("retrying")
    advance(500)
    expect(FakeSocket.all).toHaveLength(2)
  })

  test("is noticed within seconds of the next thing the user does after a few quiet seconds", async () => {
    const client = await connected()
    client.request("task.tabs").catch(() => {})
    expect(FakeSocket.all[0].sent.map((s) => s.op)).toEqual(["hello", "task.tabs", "hello"])
    advance(8100)
    expect(client.conn.get().state).toBe("retrying")
  })

  test("a user acting on a lively socket sends no probe", async () => {
    const client = await connected()
    for (let i = 0; i < 5; i++) {
      push()
      advance(3000)
      client.request("term.input", { data: "x" }).catch(() => {})
    }
    expect(hellos()).toBe(1)
  })

  test("a quiet socket that still answers is kept and probed rarely", async () => {
    const client = await connected()
    let asked = hellos()
    for (let i = 0; i < 300; i++) {
      advance(1000)
      if (hellos() === asked) continue
      asked = hellos()
      FakeSocket.all[0].answerHello()
      await Promise.resolve()
    }
    expect(client.conn.get().state).toBe("open")
    expect(FakeSocket.all).toHaveLength(1)
    expect(hellos()).toBeLessThanOrEqual(1 + 300 / 30)
  })

  test("a hidden page is not probed for silence", async () => {
    await connected()
    ;(document as { visibilityState: string }).visibilityState = "hidden"
    advance(120_000)
    expect(hellos()).toBe(1)
  })
})

describe("a socket that never finishes connecting", () => {
  test("is dropped after 10s and retried", () => {
    const client = new BridgeClient("ws://x/ws", "t")
    client.start()
    advance(9999)
    expect(client.conn.get().state).toBe("connecting")
    advance(1)
    expect(client.conn.get().state).toBe("retrying")
    advance(500)
    expect(FakeSocket.all).toHaveLength(2)
  })
})

test("a request made before the first connection answers is sent once it does", async () => {
  const client = new BridgeClient("ws://x/ws", "t")
  client.start()
  void client.request("engines.list")
  const ws = FakeSocket.all[0]
  ws.open()
  ws.answerHello()
  await Promise.resolve()
  expect(ws.sent.map((s) => s.op)).toEqual(["hello", "engines.list"])
})

describe("task creation while disconnected", () => {
  test("waits for the socket and sends once it is back", async () => {
    const client = new BridgeClient("ws://x/ws", "t")
    client.start()
    const made = client.request<{ taskIds: string[] }>("task.spawn", { title: "x" })
    const early = client.request("repos.list")
    FakeSocket.all[0].onclose?.()
    await expect(early).rejects.toMatchObject({ code: "NOT_CONNECTED" })
    await expect(client.request("repos.list")).rejects.toMatchObject({ code: "NOT_CONNECTED" })
    advance(500)

    const ws = FakeSocket.all[1]
    ws.open()
    expect(ws.sent.map((s) => s.op)).toEqual(["hello"])
    ws.answerHello()
    await Promise.resolve()
    const spawn = ws.sent.find((s) => s.op === "task.spawn")
    expect(spawn).toBeDefined()
    ws.onmessage?.({ data: JSON.stringify({ id: spawn?.id, ok: true, result: { taskIds: ["a"] } }) })
    expect(await made).toEqual({ taskIds: ["a"] })
  })
})

describe("a phone coming back while an upload is still going out", () => {
  test("keeps the socket while the probe waits behind the upload", async () => {
    const client = await connected()
    const part = client.request("attachment.part", { data: "x".repeat(1_400_000) })
    wake()
    advance(10_000)
    expect(client.conn.get().state).toBe("open")
    FakeSocket.all[0].answerHello()
    const sent = FakeSocket.all[0].sent.find((s) => s.op === "attachment.part")
    FakeSocket.all[0].onmessage?.({ data: JSON.stringify({ id: sent?.id, ok: true, result: { upload: "u" } }) })
    expect(await part).toEqual({ upload: "u" })
  })

  test("still drops a dead socket once the upload had time to go out", async () => {
    const client = await connected()
    client.request("attachment.part", { data: "x".repeat(320_000) }).catch(() => {})
    wake()
    advance(8000 + 10_100)
    expect(client.conn.get().state).toBe("retrying")
  })
})

test("a message sent while reconnecting goes out once the socket is back", async () => {
  const client = await connected()
  dropAndWaitForRetry()
  const sent = client.request("tab.send", { taskId: "t", prompt: "hi" })
  const ws = FakeSocket.all.at(-1) as FakeSocket
  ws.open()
  ws.answerHello()
  await Promise.resolve()
  const req = ws.sent.find((s) => s.op === "tab.send")
  expect(req).toBeDefined()
  ws.onmessage?.({ data: JSON.stringify({ id: req?.id, ok: true, result: { delivered: true } }) })
  expect(await sent).toEqual({ delivered: true })
})

test("a picture whose upload was cut off by a dropped socket finishes after the reconnect", async () => {
  const client = await connected()
  const stored = storeAttachment(client, new File([new Uint8Array(PART_BYTES + 10)], "shot.png", { type: "image/png" }))
  const tick = () => new Promise((r) => setTimeout(r, 0))
  const part = async (ws: FakeSocket) => {
    for (;;) {
      const req = ws.sent.find((s) => s.op === "attachment.part")
      if (req) return req as { id: number; args: { upload?: string; offset: number } }
      await tick()
    }
  }
  const first = await part(FakeSocket.all[0])
  FakeSocket.all[0].sent = []
  FakeSocket.all[0].onmessage?.({ data: JSON.stringify({ id: first.id, ok: true, result: { upload: "u" } }) })
  await part(FakeSocket.all[0])
  dropAndWaitForRetry()
  const ws = FakeSocket.all.at(-1) as FakeSocket
  ws.open()
  ws.answerHello()
  const again = await part(ws)
  expect(again.args).toMatchObject({ upload: "u", offset: PART_BYTES })
  ws.onmessage?.({ data: JSON.stringify({ id: again.id, ok: true, result: { path: "/a/shot.png", kind: "image" } }) })
  expect(await stored).toEqual({ path: "/a/shot.png", kind: "image" })
})

describe("a resumable bridge", () => {
  const hello = { protocol: 1, attachments: { resume: true, sha256: true } }
  const tick = () => new Promise((r) => setTimeout(r, 0))
  const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")

  async function resumable() {
    const client = new BridgeClient("ws://x/ws", "t")
    client.start()
    const ws = FakeSocket.all[0] as FakeSocket
    ws.open()
    ws.answerHello(hello)
    await Promise.resolve()
    expect(client.conn.get().state).toBe("open")
    advance(5000)
    return { client, ws }
  }

  async function partOn(ws: FakeSocket, count = 1) {
    for (;;) {
      const req = ws.sent.filter((s) => s.op === "attachment.part")[count - 1]
      if (req) return req as { id: number; args: Record<string, unknown> }
      await tick()
    }
  }

  test("a small file goes as one part with its own upload id and checksum", async () => {
    const { client, ws } = await resumable()
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
    const stored = storeAttachment(client, new File([bytes], "shot.png", { type: "image/png" }), "T1")
    const req = await partOn(ws)
    expect(req.args.upload).toMatch(/^[0-9a-f]{16}$/)
    expect(req.args).toMatchObject({ offset: 0, done: true, sha256: sha(bytes) })
    expect(ws.sent.some((s) => s.op === "attachment.put")).toBe(false)
    ws.onmessage?.({ data: JSON.stringify({ id: req.id, ok: true, result: { path: "/a/shot.png", kind: "image" } }) })
    expect(await stored).toEqual({ path: "/a/shot.png", kind: "image" })
  })

  test("a last part whose answer was lost is sent again with the same id and checksum", async () => {
    const { client, ws } = await resumable()
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 8])
    const stored = storeAttachment(client, new File([bytes], "shot.png", { type: "image/png" }))
    const first = await partOn(ws)
    ws.onclose?.()
    await tick()
    advance(500)
    const next = FakeSocket.all.at(-1) as FakeSocket
    next.open()
    next.answerHello(hello)
    await Promise.resolve()
    const again = await partOn(next)
    expect(again.args).toMatchObject({ upload: first.args.upload, offset: 0, done: true, sha256: sha(bytes) })
    next.onmessage?.({
      data: JSON.stringify({ id: again.id, ok: true, result: { path: "/a/shot.png", kind: "image" } }),
    })
    expect(await stored).toEqual({ path: "/a/shot.png", kind: "image" })
  })

  test("a checksum mismatch is retried once from the start with a new upload id, and a second one is an error", async () => {
    const { client, ws } = await resumable()
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 4, 5])
    const stored = storeAttachment(client, new File([bytes], "shot.png", { type: "image/png" }))
    const first = await partOn(ws)
    ws.onmessage?.({
      data: JSON.stringify({ id: first.id, ok: false, error: { code: "SHA_MISMATCH", message: "different" } }),
    })
    await tick()
    for (;;) {
      const req = ws.sent.filter((s) => s.op === "attachment.part")[1] as
        | { id: number; args: Record<string, unknown> }
        | undefined
      if (req) {
        expect(req.args.upload).not.toBe(first.args.upload)
        expect(req.args).toMatchObject({ offset: 0, done: true, sha256: sha(bytes) })
        ws.onmessage?.({
          data: JSON.stringify({ id: req.id, ok: false, error: { code: "SHA_MISMATCH", message: "different" } }),
        })
        break
      }
      await tick()
    }
    await expect(stored).rejects.toMatchObject({ code: "SHA_MISMATCH" })
  })

  test("a part that fails while connected waits before the next try", async () => {
    const { client, ws } = await resumable()
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 6])
    const stored = storeAttachment(client, new File([bytes], "shot.png", { type: "image/png" }))
    const first = await partOn(ws)
    ws.onmessage?.({
      data: JSON.stringify({ id: first.id, ok: false, error: { code: "NOT_CONNECTED", message: "offline" } }),
    })
    await tick()
    advance(499)
    await tick()
    expect(ws.sent.filter((s) => s.op === "attachment.part")).toHaveLength(1)
    advance(1)
    const again = await partOn(ws, 2)
    ws.onmessage?.({ data: JSON.stringify({ id: again.id, ok: true, result: { path: "/a/shot.png", kind: "image" } }) })
    expect(await stored).toEqual({ path: "/a/shot.png", kind: "image" })
  })

  for (const code of ["NOT_CONNECTED", "NO_ANSWER"] as const)
    test(`a ${code} failure keeps waiting past three tries and finishes later`, async () => {
      const { client, ws } = await resumable()
      const waiting: boolean[] = []
      const stored = storeAttachment(
        client,
        new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 7])], "shot.png"),
        undefined,
        {
          hooks: { onWaiting: (value) => waiting.push(value) },
        },
      )
      const delays = [500, 1000, 2000, 4000]
      for (let attempt = 1; attempt <= delays.length; attempt++) {
        const req = await partOn(ws, attempt)
        ws.onmessage?.({
          data: JSON.stringify({ id: req.id, ok: false, error: { code, message: "connection lost" } }),
        })
        await tick()
        expect(ws.sent.filter((s) => s.op === "attachment.part")).toHaveLength(attempt)
        advance(delays[attempt - 1] ?? 500)
        await tick()
      }
      const final = await partOn(ws, delays.length + 1)
      ws.onmessage?.({
        data: JSON.stringify({ id: final.id, ok: true, result: { path: "/a/shot.png", kind: "image" } }),
      })
      expect(await stored).toEqual({ path: "/a/shot.png", kind: "image" })
      expect(waiting).toContain(true)
    })

  for (const [code, message] of [
    ["FORBIDDEN", "a guest cannot attachment.part"],
    ["TASK_NOT_FOUND", "no session T1"],
    ["INTERNAL", "the file could not be saved"],
    ["MACHINE_UNREACHABLE", "could not copy the file to laptop: offline"],
  ] as const)
    test(`a ${code} failure stops after three tries instead of waiting forever`, async () => {
      const { client, ws } = await resumable()
      const waiting: boolean[] = []
      const stored = storeAttachment(
        client,
        new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 8])], "shot.png"),
        undefined,
        {
          hooks: { onWaiting: (value) => waiting.push(value) },
        },
      )
      const outcome = stored.then(
        () => null,
        (err: unknown) => err,
      )
      for (let attempt = 1; attempt <= 3; attempt++) {
        const req = await partOn(ws, attempt)
        ws.onmessage?.({ data: JSON.stringify({ id: req.id, ok: false, error: { code, message } }) })
        await tick()
        if (attempt < 3) {
          advance(attempt === 1 ? 500 : 1000)
          await tick()
        }
      }
      expect(await outcome).toMatchObject({ code })
      expect(ws.sent.filter((s) => s.op === "attachment.part")).toHaveLength(3)
      expect(waiting).not.toContain(true)
    })
})

describe("a message sent right before the phone puts the page away", () => {
  const hide = () => {
    ;(document as { visibilityState: string }).visibilityState = "hidden"
    wake("visibilitychange", "pagehide")
  }

  test("goes out over HTTP while the socket is down, and the replay carries the same key", async () => {
    const posts: { url: string; init: RequestInit }[] = []
    const savedFetch = globalThis.fetch
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      posts.push({ url, init })
      return new Response(JSON.stringify({ ok: true, result: { delivered: true } }))
    }) as typeof fetch
    try {
      const client = await connected()
      dropAndWaitForRetry()
      const sent = client.request("tab.send", { taskId: "t", prompt: "hi" })
      hide()
      wake("pagehide")
      expect(posts).toHaveLength(1)
      expect(posts[0].url).toBe("/send")
      expect(posts[0].init.keepalive).toBe(true)
      const body = JSON.parse(String(posts[0].init.body))
      expect(body).toMatchObject({ taskId: "t", prompt: "hi" })
      expect(await sent).toEqual({ delivered: true })

      const ws = FakeSocket.all.at(-1) as FakeSocket
      ws.open()
      ws.answerHello()
      await Promise.resolve()
      expect(ws.sent.filter((s) => s.op === "tab.send")).toHaveLength(0)
    } finally {
      globalThis.fetch = savedFetch
    }
  })

  test("one already written to a socket that then dies is sent again, not failed", async () => {
    const client = await connected()
    const sent = client.request("tab.send", { taskId: "t", prompt: "hi" })
    const first = FakeSocket.all[0].sent.find((s) => s.op === "tab.send") as { args: { once: string } }
    dropAndWaitForRetry()
    const ws = FakeSocket.all.at(-1) as FakeSocket
    ws.open()
    ws.answerHello()
    await Promise.resolve()
    const again = ws.sent.find((s) => s.op === "tab.send") as { id: number; args: { once: string } }
    expect(again.args.once).toBe(first.args.once)
    ws.onmessage?.({ data: JSON.stringify({ id: again.id, ok: true, result: { delivered: true } }) })
    expect(await sent).toEqual({ delivered: true })
  })
})

test("a group message sent or written while the socket drops goes out once it is back, with one key", async () => {
  const client = await connected()
  const written = client.request("bots.groupSend", { id: "g", text: "hi" })
  const first = FakeSocket.all[0].sent.find((s) => s.op === "bots.groupSend") as { args: { once: string } }
  dropAndWaitForRetry()
  const queued = client.request("bots.groupSend", { id: "g", text: "later" })
  const ws = FakeSocket.all.at(-1) as FakeSocket
  ws.open()
  ws.answerHello()
  await Promise.resolve()
  const sent = ws.sent.filter((s) => s.op === "bots.groupSend") as { id: number; args: { once: string } }[]
  expect(sent).toHaveLength(2)
  expect(sent.map((s) => s.args.once)).toContain(first.args.once)
  for (const s of sent) ws.onmessage?.({ data: JSON.stringify({ id: s.id, ok: true, result: { seq: s.id } }) })
  expect(await written).toBeDefined()
  expect(await queued).toBeDefined()
})

test("a visible phone recovers a missing send acknowledgement with the original delivery key", async () => {
  const savedFetch = globalThis.fetch
  const posts: unknown[] = []
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    posts.push(JSON.parse(String(init.body)))
    return Response.json({ ok: true, result: { delivered: true } })
  }) as typeof fetch
  try {
    const client = await connected()
    const ws = FakeSocket.all[0]
    push(ws)
    const sent = client.request("tab.send", { taskId: "t", prompt: "hi" })
    const first = ws.sent.find((s) => s.op === "tab.send")
    expect(posts).toHaveLength(0)
    advance(2000)
    expect(posts).toEqual([first?.args])
    expect(await sent).toEqual({ delivered: true })
    dropAndWaitForRetry()
    const next = FakeSocket.all.at(-1) as FakeSocket
    next.open()
    next.answerHello()
    await Promise.resolve()
    expect(next.sent.some((s) => s.op === "tab.send")).toBe(false)
  } finally {
    globalThis.fetch = savedFetch
  }
})

test("an unanswered send is not repeated on its own once the other side has forgotten its key", async () => {
  for (const op of ["tab.send", "bots.groupSend"]) {
    FakeSocket.all = []
    const client = await connected()
    const sent = client.request(op, { taskId: "t", prompt: "hi" }).catch((err) => err.code)
    clockJumps(11 * 60_000)
    dropAndWaitForRetry()
    const ws = FakeSocket.all.at(-1) as FakeSocket
    ws.open()
    ws.answerHello()
    expect(await sent).toBe("UNCONFIRMED")
    expect(ws.sent.some((s) => s.op === op)).toBe(false)
  }
})

import { afterEach, expect, test } from "bun:test"
import { connect as dial } from "node:net"
import { CredentialSockets } from "../src/auth/credential-sockets.ts"
import type { OpTable } from "../src/ops/types.ts"
import { sendAnswer } from "../src/transport/outgoing.ts"
import { pushEvent } from "../src/transport/protocol.ts"
import { cleanUp, parts, setup } from "./guest-harness.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)
afterEach(cleanUp)

const MB = 1024 * 1024
const areaOps: OpTable = {
  "test.text": {
    kind: "read",
    destructive: false,
    wraps: "a text of the asked size",
    run: async ({ mb }) => ({ text: "a".repeat(Number(mb) * MB) }),
  },
  "files.text": {
    kind: "read",
    destructive: false,
    wraps: "a file of the asked size",
    run: async ({ mb, path }) => ({ path, text: "b".repeat(Number(mb) * MB) }),
  },
  "test.signs": {
    kind: "read",
    destructive: false,
    wraps: "a text of signs that take two units, starting at an odd place",
    run: async () => ({ text: `a${"😀城".repeat(200_000)}` }),
  },
  "test.short": { kind: "read", destructive: false, wraps: "a short text", run: async () => ({ text: "short" }) },
}

const until = async (what: () => boolean) => {
  const end = Date.now() + 10_000
  while (!what()) {
    if (Date.now() > end) throw new Error("waited 10 s")
    await Bun.sleep(5)
  }
}

interface Got {
  readonly id?: number
  readonly ok?: boolean
  readonly size: number
  readonly code?: string
}

async function stalled(url: string, path = "/") {
  const { port } = new URL(url)
  const got: Got[] = []
  const pieces: string[] = []
  let closed = false
  let rest: Buffer[] = []
  let held = 0
  let need = 0
  let upgraded = false
  const sock = dial(Number(port), "127.0.0.1")
  const read = (chunk: Buffer) => {
    rest.push(chunk)
    held += chunk.length
    if (held < need) return
    let all = Buffer.concat(rest)
    if (!upgraded) {
      const end = all.indexOf("\r\n\r\n")
      if (end < 0) return
      upgraded = true
      all = all.subarray(end + 4)
    }
    need = 0
    while (all.length >= 2) {
      const short = (all[1] ?? 0) & 127
      const head = short === 127 ? 10 : short === 126 ? 4 : 2
      if (all.length < head) break
      const size = short === 127 ? Number(all.readBigUInt64BE(2)) : short === 126 ? all.readUInt16BE(2) : short
      if (all.length < head + size) {
        need = head + size
        break
      }
      if (size > 0 && ((all[0] ?? 0) & 15) === 1) {
        const text = all.subarray(head, head + size).toString()
        if (text.startsWith("~")) pieces.push(text)
        else {
          const frame = JSON.parse(text)
          got.push({ id: frame.id, ok: frame.ok, code: frame.error?.code, size })
        }
      }
      all = all.subarray(head + size)
    }
    rest = [all]
    held = all.length
  }
  sock.on("data", read)
  sock.on("error", () => {})
  sock.on("close", () => {
    closed = true
  })
  sock.write(
    `GET ${path} HTTP/1.1\r\nHost: x\r\nAuthorization: ${AUTH.Authorization}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`,
  )
  await until(() => upgraded)
  sock.pause()
  let next = 0
  const ask = (op: string, args: Record<string, unknown> = {}) => {
    const body = Buffer.from(JSON.stringify({ id: ++next, op, args }))
    if (body.length > 125) throw new Error("too long for this test client")
    sock.write(Buffer.concat([Buffer.from([0x81, 0x80 | body.length, 0, 0, 0, 0]), body]))
    return next
  }
  const arrived = (chars: number) => {
    const body = Buffer.from(`~${chars}`)
    sock.write(Buffer.concat([Buffer.from([0x81, 0x80 | body.length, 0, 0, 0, 0]), body]))
  }
  return { ask, arrived, got, pieces, read: () => sock.resume(), closed: () => closed, drop: () => sock.destroy() }
}

test("short messages behind big ones all arrive, in the order they were sent", async () => {
  const c = await stalled(start({ areaOps }).url)
  for (const mb of [52, 12]) {
    c.ask("test.text", { mb })
    c.ask("test.short")
  }
  c.ask("test.short")
  await Bun.sleep(300)
  c.read()
  await until(() => c.got.length === 5)
  expect(c.got.map(({ id, ok }) => [id, ok])).toEqual([1, 2, 3, 4, 5].map((id) => [id, true]))
  expect(c.got.map(({ size }) => size > MB)).toEqual([true, false, true, false, false])
  expect(c.pieces).toEqual([])
  c.drop()
})

test("an answer over the limit on its own comes back as an error, and the connection stays", async () => {
  const c = await connect(start({ areaOps }).url, AUTH)
  expect(await c.call("test.text", { mb: 97 })).toMatchObject({ ok: false, error: { code: "ANSWER_TOO_LARGE" } })
  expect(await c.call("test.short")).toMatchObject({ ok: true, result: { text: "short" } })
})

test("a slow client that asks for more than fits gets an error for the rest and is not cut off", async () => {
  const h = start({ areaOps })
  for (let round = 0; round < 2; round++) {
    const c = await stalled(h.url)
    for (let i = 0; i < 4; i++) c.ask("test.text", { mb: 40 })
    await Bun.sleep(500)
    expect(c.closed()).toBe(false)
    c.read()
    await until(() => c.got.length === 4)
    expect(c.got.map(({ code }) => code)).toEqual([undefined, undefined, "ANSWER_WAITS", "ANSWER_WAITS"])
    c.ask("test.text", { mb: 40 })
    await until(() => c.got.length === 5)
    expect(c.got[4]?.ok).toBe(true)
    c.drop()
  }
})

test("all connections together hold back at most one total", async () => {
  const h = start({ areaOps })
  const clients = await Promise.all([1, 2, 3, 4].map(() => stalled(h.url)))
  for (const c of clients) {
    c.ask("test.text", { mb: 80 })
    await Bun.sleep(300)
  }
  for (const c of clients) c.read()
  await until(() => clients.every(({ got }) => got.length === 1))
  expect(clients.map(({ got }) => got[0]?.code)).toEqual([undefined, undefined, undefined, "ANSWER_WAITS"])
  for (const c of clients) c.drop()
})

test("news that a client does not read past the limit ends the connection, and a new one works", async () => {
  const sockets = new CredentialSockets()
  const h = start({ areaOps, sockets })
  const c = await stalled(h.url)
  const news = pushEvent("news", "a".repeat(8 * MB))
  for (let i = 0; i < 20; i++) sockets.broadcast(news)
  c.read()
  await until(() => c.closed())
  const again = await connect(h.url, AUTH)
  expect((await again.call("test.short")).ok).toBe(true)
  sockets.broadcast(pushEvent("news", "x"))
  await until(() => again.pushes.length === 1)
})

test("a guest that does not read past the limit of a shared session is cut off", async () => {
  const { make, ports, api } = setup()
  const link = parts((await make().share("t1")).link)
  api.verb = (async () => ({ text: "a".repeat(10 * MB) })) as typeof api.verb
  const room = `http://127.0.0.1:${ports.get(link.get("code") ?? "")}`
  const c = await stalled(room, `/?token=${encodeURIComponent(link.get("token") ?? "")}`)
  c.ask("hello")
  for (let i = 0; i < 5; i++) c.ask("output.read")
  await Bun.sleep(500)
  c.read()
  await until(() => c.closed())
})

test("a client that takes pieces gets them small, in order, and whole again letter for letter", async () => {
  const c = await stalled(start({ areaOps }).url)
  c.ask("hello", { pieces: true })
  const id = c.ask("test.signs")
  c.ask("test.short")
  c.read()
  await until(() => c.got.length === 2)
  const read = c.pieces.map((piece) => /^~(\d+) (\d+) (\d+) ([\s\S]*)$/.exec(piece) as RegExpExecArray)
  const whole = read.map(([, , , , text]) => text).join("")
  expect(JSON.parse(whole)).toEqual({ id, ok: true, result: { text: `a${"😀城".repeat(200_000)}` } })
  let at = 0
  for (const [, of, from, total, text] of read) {
    expect([Number(of), Number(from), Number(total)]).toEqual([id, at, whole.length])
    expect(Buffer.byteLength(text ?? "")).toBeLessThan(50_000)
    at += text?.length ?? 0
  }
  c.drop()
})

test("a piece that is dropped ends the connection at once, one that only waits does not", () => {
  const line = (answers: number[]) => {
    const seen = { sent: 0, ended: 0 }
    const send = () => answers[seen.sent++] ?? 1
    sendAnswer({ send, terminate: () => seen.ended++, getBufferedAmount: () => 0 }, 1, "a".repeat(2 * MB), {
      pieces: true,
    })
    return seen
  }
  expect(line([1, -1, -1]).ended).toBe(0)
  expect(line([1, 1, 0])).toEqual({ sent: 3, ended: 1 })
})

const head = (piece: string) => (/^~(\d+) (\d+) (\d+) /.exec(piece) ?? []).slice(1).map(Number)
const chars = (pieces: readonly string[]) =>
  pieces.reduce(
    (all, piece) => all + piece.length - piece.indexOf(" ", piece.indexOf(" ", piece.indexOf(" ") + 1) + 1) - 1,
    0,
  )

test("a short answer and news go ahead of what is left of a large file, and the file still arrives whole", async () => {
  const sockets = new CredentialSockets()
  const c = await stalled(start({ areaOps, sockets }).url)
  c.ask("hello", { pieces: true })
  const file = c.ask("files.text", { mb: 50 })
  await Bun.sleep(300)
  const short = c.ask("test.short")
  await Bun.sleep(50)
  sockets.broadcast(pushEvent("news", "x"))
  c.read()
  await until(() => c.got.length === 3)
  expect(c.got.map(({ id }) => id)).toEqual([1, short, undefined])
  const [, , total = 0] = head(c.pieces[0] ?? "")
  expect(chars(c.pieces)).toBeLessThan(total / 2)
  await until(() => chars(c.pieces) === total)
  let at = 0
  for (const piece of c.pieces) {
    expect(head(piece)).toEqual([file, at, total])
    at += chars([piece])
  }
  c.drop()
})

test("an answer that is not a file keeps its place: nothing goes ahead of it", async () => {
  const c = await stalled(start({ areaOps }).url)
  c.ask("hello", { pieces: true })
  c.ask("test.text", { mb: 50 })
  c.ask("test.short")
  c.read()
  await until(() => c.got.length === 2)
  const [, , total = 0] = head(c.pieces[0] ?? "")
  expect(chars(c.pieces)).toBe(total)
  c.drop()
})

test("a page that says what arrived is sent no more than a little ahead of it, though everything is read at once", async () => {
  const c = await stalled(start({ areaOps }).url)
  c.read()
  c.ask("hello", { pieces: true, acks: true })
  c.ask("files.text", { mb: 20 })
  await until(() => c.pieces.length > 0)
  await Bun.sleep(200)
  expect(chars(c.pieces)).toBeLessThanOrEqual(MB)
  const before = chars(c.pieces)
  c.arrived(before * 100)
  c.arrived(Number.NaN)
  await Bun.sleep(100)
  expect(chars(c.pieces)).toBe(before)
  const [, , total = 0] = head(c.pieces[0] ?? "")
  await until(() => {
    c.arrived(chars(c.pieces))
    return chars(c.pieces) === total
  })
  c.drop()
})

test("two files share the line, so a small one does not wait for a large one", async () => {
  const c = await stalled(start({ areaOps }).url)
  c.ask("hello", { pieces: true })
  const large = c.ask("files.text", { mb: 50 })
  await Bun.sleep(300)
  const small = c.ask("files.text", { mb: 1 })
  await Bun.sleep(100)
  c.read()
  const of = (id: number) => c.pieces.filter((piece) => head(piece)[0] === id)
  const total = (id: number) => head(of(id)[0] ?? "")[2]
  await until(() => of(small).length > 0 && chars(of(small)) === total(small))
  expect(chars(of(large))).toBeLessThan((total(large) ?? 0) / 2)
  await until(() => chars(of(large)) === total(large))
  c.drop()
})

test("what still waits for a client counts against the limits, and is let go with its connection", async () => {
  const h = start({ areaOps })
  for (let round = 0; round < 4; round++) {
    const c = await stalled(h.url)
    c.ask("hello", { pieces: true, acks: true })
    for (let i = 0; i < 3; i++) c.ask("files.text", { mb: 40 })
    c.read()
    await until(() => c.got.length === 2)
    expect(c.got[1]?.code).toBe("ANSWER_WAITS")
    expect(c.closed()).toBe(false)
    c.drop()
    await Bun.sleep(50)
  }
})

test("many files that are not large count against the limits too", async () => {
  const c = await stalled(start({ areaOps }).url)
  c.ask("hello", { pieces: true, acks: true })
  for (let i = 0; i < 130; i++) c.ask("files.text", { mb: 0.9 })
  c.read()
  await until(() => c.got.some(({ code }) => code === "ANSWER_WAITS"))
  expect(c.closed()).toBe(false)
  c.drop()
})

test("a page of another port that does not read is cut off, and an empty message is not a lost one", async () => {
  let page: { send(data: string): unknown } | undefined
  const dev = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (req, srv) => (srv.upgrade(req) ? undefined : new Response("page")),
    websocket: {
      open: (ws) => {
        page = ws
      },
      message: () => {},
    },
  })
  const h = start()
  const owner = await connect(h.url, AUTH)
  const { basePath } = (await owner.call("browser.proxyGrant", { port: dev.port })).result as { basePath: string }
  const c = await stalled(h.url, `${basePath}hmr`)
  await until(() => page !== undefined)
  page?.send("")
  page?.send(JSON.stringify({ event: "hot" }))
  await Bun.sleep(300)
  expect(c.closed()).toBe(false)
  for (let i = 0; i < 10; i++) {
    page?.send(JSON.stringify("a".repeat(4 * MB)))
    await Bun.sleep(40)
  }
  c.read()
  await until(() => c.closed())
  expect((await owner.call("hello")).ok).toBe(true)
  dev.stop(true)
})

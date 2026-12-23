import { expect, test } from "bun:test"
import { join } from "node:path"

const MB = 1024 * 1024
const FILE = Uint8Array.from({ length: 2.5 * MB }, (_, i) => (i * 7) % 251)
const KB = 1024
const GRANT = "g".repeat(32)
const script = (name: string) => Bun.file(join(import.meta.dirname, "../public", name)).text()
const source = `const importScripts = () => {}\n${await script("sw-media.js")}\n${await script("sw.js")}`

const POLICY =
  "default-src 'none'; media-src https://relay.test/relay-media/; style-src 'unsafe-inline'; frame-ancestors 'self'"

type Listener = (event: Record<string, unknown>) => void

function worker(serve: (range: string, nth: number) => Response) {
  const listeners = new Map<string, Listener>()
  const asked: { path: string; range: string }[] = []
  const page = {
    id: "page",
    postMessage(message: { path: string; headers: { range: string } }, [port]: MessagePort[]) {
      asked.push({ path: message.path, range: message.headers.range })
      const reply = serve(message.headers.range, asked.length)
      port?.postMessage({ type: "head", status: reply.status, headers: Object.fromEntries(reply.headers) })
      void reply.arrayBuffer().then((all) => {
        for (let at = 0; at < all.byteLength; at += 300_000)
          port?.postMessage({ type: "chunk", bytes: all.slice(at, at + 300_000) })
        port?.postMessage({ type: "end" })
      })
    },
  }
  const self = {
    location: new URL("https://relay.test/sw.js"),
    clients: { get: async (id: string) => (id === "page" ? page : undefined), matchAll: async () => [page] },
    addEventListener: (name: string, run: Listener) => listeners.set(name, run),
  }
  const caches = { open: async () => ({ match: async () => undefined, put: async () => {} }) }
  new Function("self", "caches", source)(self, caches)
  const get = (range?: string, name = `page/${GRANT}`) =>
    new Promise<Response>((resolve, reject) =>
      listeners.get("fetch")?.({
        request: new Request(`https://relay.test/relay-media/${name}`, { headers: range ? { range } : {} }),
        respondWith: (reply: Promise<Response>) => void reply.then(resolve, reject),
      }),
    )
  const say = (data: unknown) =>
    new Promise((resolve) =>
      listeners.get("message")?.({ data, source: { id: "page" }, ports: [{ postMessage: resolve }] }),
    )
  return { asked, get, say }
}

function part(range: string, etag = '"1"'): Response {
  const [from = 0, to = 0] = /(\d+)-(\d+)/.exec(range)?.slice(1).map(Number) ?? []
  const bytes = FILE.slice(from, to + 1)
  return new Response(bytes, {
    status: 206,
    headers: {
      etag,
      "content-type": "video/webm",
      "content-range": `bytes ${from}-${from + bytes.length - 1}/${FILE.length}`,
    },
  })
}

const same = async (reply: Response, from: number, to: number) =>
  Buffer.from(await reply.arrayBuffer()).equals(Buffer.from(FILE.slice(from, to)))

const lengths = (asked: readonly { range: string }[]) =>
  asked.map(({ range }) => {
    const [from = 0, to = 0] = /(\d+)-(\d+)/.exec(range)?.slice(1).map(Number) ?? []
    return (to - from + 1) / KB
  })

test("an open range answers a megabyte at most, starts small and grows", async () => {
  const { asked, get } = worker((range) => part(range))
  const reply = await get("bytes=0-")
  expect([reply.status, reply.headers.get("content-range")]).toEqual([206, `bytes 0-${MB - 1}/${FILE.length}`])
  expect(await same(reply, 0, MB)).toBe(true)
  expect(asked[0]).toEqual({ path: `/media/${GRANT}`, range: `bytes=0-${128 * KB - 1}` })
  expect(lengths(asked)).toEqual([128, 256, 512, 128])
})

test("playing on asks for a whole megabyte at once", async () => {
  const { asked, get } = worker((range) => part(range))
  await (await get("bytes=0-")).arrayBuffer()
  asked.length = 0
  expect(await same(await get(`bytes=${MB}-`), MB, 2 * MB)).toBe(true)
  expect(lengths(asked)).toEqual([1024])
})

test("dragging the time bar reads nothing until it rests", async () => {
  const { asked, get } = worker((range) => part(range))
  await (await get("bytes=0-1")).arrayBuffer()
  asked.length = 0
  for (let i = 1; i <= 20; i++) {
    const reader = (await get(`bytes=${i * 50_000}-`)).body?.getReader()
    void reader?.read().catch(() => {})
    await Bun.sleep(5)
    await reader?.cancel()
  }
  await Bun.sleep(300)
  expect(asked).toEqual([])
  expect(await same(await get("bytes=7-99"), 7, 100)).toBe(true)
  expect(asked).toHaveLength(1)
})

test("a closed range and a plain request are answered in full, as they are read", async () => {
  const { asked, get } = worker((range) => part(range))
  const closed = await get(`bytes=5-${FILE.length - 1}`)
  expect(closed.headers.get("content-range")).toBe(`bytes 5-${FILE.length - 1}/${FILE.length}`)
  await Bun.sleep(20)
  expect(asked).toHaveLength(1)
  expect(await same(closed, 5, FILE.length)).toBe(true)
  const plain = await get()
  const of = (name: string) => plain.headers.get(name)
  expect([plain.status, of("content-range"), of("content-length")]).toEqual([200, null, String(FILE.length)])
  expect(await same(plain, 0, FILE.length)).toBe(true)
  const past = await get(`bytes=${FILE.length}-`)
  expect([past.status, past.headers.get("content-range")]).toEqual([416, `bytes */${FILE.length}`])
})

test("a file that changes while it is read breaks off, and is read afresh after", async () => {
  let etag = '"1"'
  const { get } = worker((range) => part(range, etag))
  await (await get("bytes=0-9")).arrayBuffer()
  etag = '"2"'
  await expect((await get("bytes=20-29")).arrayBuffer()).rejects.toThrow("the file changed")
  expect((await get("bytes=20-29")).headers.get("etag")).toBe('"2"')
})

test("an ended link, another window and a made-up address get nothing", async () => {
  const { asked, get } = worker(() => new Response("ended", { status: 404 }))
  expect((await get()).status).toBe(404)
  expect((await get(undefined, `stranger/${GRANT}`)).status).toBe(503)
  for (const name of ["page/..%2Fauth", "page/short", `page/${GRANT}/more`, "page"])
    expect((await get(undefined, name)).status).toBe(404)
  expect(asked).toHaveLength(1)
})

test("the frame a player sits in may load media from here and nothing else", async () => {
  const reply = await worker((range) => part(range)).get(undefined, "frame")
  expect(reply.headers.get("content-security-policy")).toBe(POLICY)
})

test("only sound and pictures pass, and what they hold is never run", async () => {
  const { headers } = await worker((range) => part(range)).get()
  expect(headers.get("x-content-type-options")).toBe("nosniff")
  expect(headers.get("content-security-policy")).toBe(`sandbox; ${POLICY}`)
  const page = await worker((range) => {
    const reply = part(range)
    reply.headers.set("content-type", "text/html")
    return reply
  }).get()
  expect([page.status, await page.text()]).toEqual([404, ""])
})

test("a worker that can stream names the page it will read through", async () => {
  expect(await worker((range) => part(range)).say({ type: "rove.mediaPing" })).toEqual({ media: "page" })
})

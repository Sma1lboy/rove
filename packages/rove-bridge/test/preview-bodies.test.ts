import { afterEach, describe, expect, test } from "bun:test"
import { connect } from "node:net"
import { brotliCompressSync, gzipSync } from "node:zlib"
import { sseStream } from "../src/transport/local-proxy-sse.ts"
import { LocalPortProxy } from "../src/transport/local-proxy.ts"
import { editPage } from "../src/transport/preview/page-stream.ts"

const PAGE = { Accept: "text/html,*/*;q=0.8" }
const HTML = "text/html; charset=utf-8"
const cleanup: Array<() => void> = []
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn()
})

type Answer = (req: Request, port: number) => Response | Promise<Response>
const say = (body: BodyInit, type: string, more: Record<string, string> = {}) =>
  new Response(body, { headers: { "Content-Type": type, ...more } })

async function preview(answer: Answer) {
  const dev = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    maxRequestBodySize: 200 * 1024 * 1024,
    fetch: (req, srv) => answer(req, srv.port as number),
  })
  cleanup.push(() => void dev.stop(true))
  const first = 31_000 + Math.floor(Math.random() * 20_000)
  const proxy = new LocalPortProxy({ preview: { portRange: { first, last: first + 40 } } })
  proxy.previews.serveOn("127.0.0.1")
  cleanup.push(() => proxy.revokeCredential("me"))
  const page = { origin: "http://127.0.0.1:9", own: true, relayed: false, closed: new AbortController().signal }
  const { origin = "", ticket } = (await proxy.openFor("me", dev.port as number, page)) as unknown as Record<
    string,
    string
  >
  const opened = await fetch(`${origin}/__rove/open`, { method: "POST", body: ticket, headers: { Origin: origin } })
  const own = { Cookie: opened.headers.getSetCookie()[0]?.split(";")[0] ?? "", Origin: origin }
  const get = (headers: Record<string, string> = {}, init: RequestInit = {}) =>
    fetch(`${origin}/`, { ...init, headers: { ...own, ...headers } })
  return { origin, get }
}

const pieces = (parts: AsyncIterable<string | Uint8Array>) =>
  new ReadableStream<Uint8Array>({
    async start(to) {
      for await (const part of parts) to.enqueue(typeof part === "string" ? Buffer.from(part) : part)
      to.close()
    },
  })
const withoutScript = (html: string) => html.replaceAll(/<script>[\s\S]*?<\/script>/g, "")

describe("what a preview passes on reads as the dev server sent it", () => {
  test.each([
    ["gzip", gzipSync],
    ["br", brotliCompressSync],
  ] as const)("a file and a page always sent as %s", async (coding, pack) => {
    for (const [type, text] of [
      ["text/javascript", "let a = 1"],
      [HTML, "<!doctype html><p>hi</p>"],
    ] as const) {
      const { get } = await preview(() => say(pack(text), type, { "Content-Encoding": coding }))
      expect(withoutScript(await (await get()).text())).toBe(text)
    }
  })

  test("an answer to a request a script made, unless it is a whole page", async () => {
    for (const [body, touched] of [
      ["ok", false],
      ["", false],
      ['<li class="new">one</li>', false],
      ["<!-- built -->\n<!DOCTYPE html><meta charset='utf-8'><p>hi</p>", true],
    ] as const) {
      const { get } = await preview(() => say(body, HTML))
      const asked = await (await get()).text()
      expect([asked === body, asked.includes("__rovePortProxy")]).toEqual([!touched, touched])
      const opened = await (await get(PAGE)).text()
      expect(opened.includes("__rovePortProxy")).toBe(true)
      expect(withoutScript(opened)).toBe(body)
    }
  })

  test.each([
    ["the header", "text/html; charset=gbk", "<head></head>"],
    ["its own meta tag", "text/html", '<html><head><title>x</title><meta charset="gbk"></head>'],
  ])("a page in another character set, named by %s", async (_, type, head) => {
    const words = Buffer.from("c4e3bac3", "hex")
    const { get } = await preview(() => say(Buffer.concat([Buffer.from(head), words]), type))
    const shown = await get(PAGE)
    const charset = /charset=([\w-]+)/.exec(shown.headers.get("content-type") ?? "")?.[1] ?? "utf-8"
    expect(withoutScript(new TextDecoder(charset).decode(await shown.arrayBuffer()))).toBe(`${head}你好`)
  })

  test("a page in UTF-16", async () => {
    const { get } = await preview(() => say(Buffer.from("\ufeff<html><p>你好 there</p>", "utf16le"), "text/html"))
    const shown = await get(PAGE)
    expect(shown.headers.get("content-type")).toBe(HTML)
    expect(withoutScript(await shown.text())).toBe("<html><p>你好 there</p>")
  })
})

test.each([
  ["UTF-8", "text/html; charset=utf-8", Buffer.from("<head></head>你好")],
  ["GBK", "text/html; charset=gbk", Buffer.concat([Buffer.from("<head></head>"), Buffer.from("c4e3bac3", "hex")])],
  ["UTF-16", "text/html; charset=utf-16le", Buffer.from("<head></head>你好", "utf16le")],
])("Chinese words in Rove's own script arrive whole on a %s page", async (_, type, bytes) => {
  const edit = { script: '<script>said="页面已关闭 🙂"</script>', change: (html: string) => html }
  const page = await editPage(new Request("http://x", { headers: PAGE }), new Blob([bytes]).stream(), type, edit)
  const charset = /charset=([\w-]+)/.exec(page.type)?.[1]
  const html = new TextDecoder(charset).decode(await new Response(page.body).arrayBuffer())
  expect(new Function(`let said;${/<script>(.*)<\/script>/.exec(html)?.[1]};return said`)()).toBe("页面已关闭 🙂")
  expect(withoutScript(html)).toBe("<head></head>你好")
})

test("a caller without a pass cannot make Rove take in a large body", async () => {
  const { origin } = await preview(() => new Response("page"))
  const { host, port } = new URL(origin)
  const part = Buffer.alloc(1024 * 1024)
  for (const path of ["/", "/__rove/open", "/__rove/cookie"]) {
    const socket = connect(Number(port), "127.0.0.1")
    let [answer, sent] = ["", 0]
    socket.on("data", (data) => {
      answer += data
    })
    const over = new Promise((done) => socket.on("error", done).on("close", done))
    socket.write(
      `POST ${path} HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${origin}\r\nContent-Length: ${64 * part.length}\r\n\r\n`,
    )
    while (!answer && sent < 64) {
      sent++
      if (!socket.write(part)) await Promise.race([over, new Promise((next) => socket.once("drain", next))])
      await new Promise(setImmediate)
    }
    socket.destroy()
    expect(answer).toMatch(/^HTTP\/1.1 40[13]/)
    expect(sent).toBeLessThan(32)
  }
})

describe("a page sent in parts", () => {
  test("shows its first part at once, with Rove's script before the page's own", async () => {
    const rest = Promise.withResolvers<void>()
    const { get } = await preview(() =>
      say(
        pieces(
          (async function* () {
            yield "<!doctype html><html><head><script src=/app.js></script></head><p>first</p>"
            await rest.promise
            yield "<p>last</p>"
          })(),
        ),
        HTML,
      ),
    )
    const reader = (await get(PAGE)).body?.getReader()
    let seen = ""
    while (!seen.includes("first")) seen += Buffer.from((await reader?.read())?.value ?? []).toString()
    expect(seen).toMatch(/^<!doctype html><html><head><script>[\s\S]*__rovePortProxy[\s\S]*<script src=/)
    expect(seen).not.toContain("last")
    rest.resolve()
    for (let part = await reader?.read(); part && !part.done; part = await reader?.read())
      seen += Buffer.from(part.value).toString()
    expect(seen).toEndWith("<p>first</p><p>last</p>")
  })

  test("is changed the same wherever it is cut", async () => {
    const source = (port: number) =>
      `\ufeff<!-- a > b -->\n<!doctype html>\n<html lang="zh"><meta http-equiv="Content-Security-Policy" content="default-src 'none'"><title>你好</title><body><a title="1 < 2"\nhref="http://localhost:${port}/x">x</a>\n<img src=http://127.0.0.1:${port}/y.png> a < b 再见`
    const { get, origin } = await preview((req, port) => {
      const bytes = Buffer.from(source(port))
      const size = Number(req.headers.get("x-size"))
      return say(
        pieces(
          (async function* () {
            for (let at = 0; at < bytes.length; at += size) {
              yield bytes.subarray(at, at + size)
              await Promise.resolve()
            }
          })(),
        ),
        HTML,
      )
    })
    const read = async (size: number) => (await get({ ...PAGE, "X-Size": String(size) })).text()
    const whole = await read(100_000)
    expect(withoutScript(whole)).toBe(
      `<!-- a > b -->\n<!doctype html>\n<html lang="zh"><title>你好</title><body><a title="1 < 2"\nhref="${origin}/x">x</a>\n<img src=${origin}/y.png> a < b 再见`,
    )
    for (const size of [1, 2, 3, 7, 50]) expect(await read(size)).toBe(whole)
  })
})

test("a keepalive never lands inside a line of an event", async () => {
  const [half, rest] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
  const body = pieces(
    (async function* () {
      yield 'data: {"n":1}\n\n'
      await half.promise
      yield 'data: {"n":'
      await rest.promise
      yield "2}\n\n"
    })(),
  )
  const reader = sseStream(body, new AbortController().signal, 5).getReader()
  let text = ""
  const read = async () => {
    const { done, value } = await reader.read()
    text += Buffer.from(value ?? []).toString()
    return !done
  }
  while (!text.includes("keepalive")) await read()
  half.resolve()
  while (!text.endsWith('"n":')) await read()
  setTimeout(rest.resolve, 40)
  while (await read());
  expect(text.replaceAll(": keepalive\n", "")).toBe('data: {"n":1}\n\ndata: {"n":2}\n\n')
  expect(text).toContain('data: {"n":2}\n\n')
})

test("a 20 MB upload is passed on while it arrives", async () => {
  const begun = Promise.withResolvers<void>()
  const { get } = await preview(async (req) => {
    let size = 0
    for await (const part of req.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.byteLength
      begun.resolve()
    }
    return say(`${size} of ${req.headers.get("content-length")}`, "text/plain")
  })
  const all = 20 * 1024 * 1024
  const body = new ReadableStream<Uint8Array>({
    async start(to) {
      to.enqueue(new Uint8Array(all / 2))
      await begun.promise
      to.enqueue(new Uint8Array(all / 2))
      to.close()
    },
  })
  const sent = await get({ "Content-Length": String(all) }, { method: "POST", body })
  expect([sent.status, await sent.text()]).toEqual([200, `${all} of ${all}`])
})

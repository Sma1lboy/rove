import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { type Socket, connect as dial } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { heldDir } from "../src/transport/held-file.ts"
import { MediaLinks } from "../src/transport/media.ts"

const MB = 1024 * 1024
const PARTS = 300
const base64 = Array.from({ length: 4 }, (_, i) => Buffer.alloc(MB, i + 1).toString("base64"))
let home = ""
let before: string | undefined
let server: ReturnType<typeof Bun.serve>
let version = "1"
let read = 0
let path = ""
const sockets: Socket[] = []

const until = async (ask: () => boolean) => {
  for (const end = Date.now() + 15_000; !ask() && Date.now() < end; ) await Bun.sleep(20)
  expect(ask()).toBe(true)
}
const held = () => readdirSync(heldDir())
const rss = () => {
  Bun.gc(true)
  return process.memoryUsage().rss / MB
}

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "rove-media-large-"))
  before = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
  version = "1"
  read = 0
  const links = new MediaLinks()
  const media = await links.open("me", "t1", "long.wav", async (offset, length) => {
    if (length > 1) read++
    await Bun.sleep(0)
    const part = base64[(offset / MB) % 4] as string
    return { mime: "audio/wav", size: PARTS * MB, version, base64: length === 1 ? "AQ==" : part }
  })
  path = media.url
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (req, srv) =>
      (await links.serve(req, () => srv.timeout(req, 0))) ?? new Response(null, { status: 404 }),
  })
})
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.destroy()
  server.stop(true)
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
  rmSync(home, { recursive: true, force: true })
})

async function ask(more = ""): Promise<{ socket: Socket; answered: () => boolean }> {
  const socket = dial(server.port as number, "127.0.0.1")
  sockets.push(socket)
  let got = 0
  socket
    .on("error", () => {})
    .on("data", (bytes) => {
      got += bytes.length
      socket.pause()
    })
  socket.write(`GET ${path} HTTP/1.1\r\nHost: x\r\n${more}\r\n`)
  return { socket, answered: () => got > 0 }
}

test("someone who stops saving a recording on another machine does not make Rove hold it in memory", async () => {
  await (await fetch(new URL(path, server.url), { headers: { Range: "bytes=0-" } })).arrayBuffer()
  const start = rss()
  const { answered } = await ask()
  await until(answered)
  await until(() => read > PARTS)
  expect(rss() - start).toBeLessThan((PARTS * MB) / MB / 2)
})

test("a recording on another machine arrives whole and leaves no copy behind", async () => {
  const res = await fetch(new URL(path, server.url), { headers: { Range: "bytes=5-9", "If-Range": '"old"' } })
  expect([res.status, res.headers.get("content-type"), res.headers.get("content-disposition")]).toEqual([
    200,
    "audio/wav",
    null,
  ])
  const bytes = Buffer.from(await res.arrayBuffer())
  expect(bytes.length).toBe(PARTS * MB)
  expect([0, 1, 2, 3, 299].map((n) => [bytes[n * MB], bytes[(n + 1) * MB - 1]])).toEqual(
    [1, 2, 3, 4, 4].map((v) => [v, v]),
  )
  await until(() => held().length === 0)
})

test("leaving while it is prepared stops the reading, and a file that changes meanwhile is not sent", async () => {
  const { socket } = await ask()
  await until(() => read > 3)
  socket.destroy()
  await until(() => held().length === 0)
  expect(read).toBeLessThan(PARTS)

  read = 0
  const answer = fetch(new URL(path, server.url))
  await until(() => read > 3)
  version = "2"
  expect((await answer).status).toBe(502)
  expect(held()).toEqual([])
})

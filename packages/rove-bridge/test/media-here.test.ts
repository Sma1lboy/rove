import { afterAll, beforeAll, expect, test } from "bun:test"
import {
  type BigIntStats,
  closeSync,
  fstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from "node:fs"
import { open } from "node:fs/promises"
import { type Socket, connect as dial } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readFilePart } from "@sma1lboy/rove-client/worktree/file-part.ts"
import { LocalPortProxy } from "../src/transport/local-proxy.ts"
import { MediaLinks } from "../src/transport/media.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

const MB = 1024 * 1024
const SIZE = 300
let dir = ""
let base = ""
let path = ""
let viaVerb = 0

const valueAt = (byte: number) => (Math.floor(byte / MB) % 250) + 1
const isOpen = (fd: number, file?: BigIntStats) => {
  try {
    const stat = fstatSync(fd, { bigint: true })
    return stat.isFile() && (!file || (stat.dev === file.dev && stat.ino === file.ino))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EBADF") return false
    throw err
  }
}
const rss = () => {
  Bun.gc(true)
  return process.memoryUsage().rss / MB
}

function recording(name: string, value: (byte: number) => number) {
  const file = openSync(join(dir, name), "w")
  for (let at = 0; at < SIZE; at++) writeSync(file, Buffer.alloc(MB, value(at * MB)))
  closeSync(file)
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "rove-media-here-"))
  recording("talk.wav", valueAt)
  const { url } = start({
    localProxy: new LocalPortProxy(),
    api: {
      localTask: () => ({ id: "t1", worktreePath: dir }) as never,
      verb: async <T>(_name: string, argv: readonly string[]) => {
        const flag = (name: string) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? ""
        const part = await readFilePart(dir, flag("path"), Number(flag("offset")), Number(flag("length")))
        viaVerb += Buffer.byteLength(part.base64, "base64")
        return part as T
      },
      rpc: async () => {
        throw new Error("no RPCs here")
      },
    },
  })
  const { call } = await connect(url, AUTH)
  base = url.replace(/^ws/, "http").replace(/\/$/, "")
  path = ((await call("media.open", { taskId: "t1", path: "talk.wav" })).result as { url: string }).url
}, 40_000)
afterAll(() => {
  stopServers()
  rmSync(dir, { recursive: true, force: true })
})

async function save(range?: string) {
  const res = await fetch(`${base}${path}`, range ? { headers: { Range: range } } : {})
  const from = range ? Number(/\d+/.exec(range)?.[0]) : 0
  let got = 0
  let wrong = 0
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    for (let at = 0; at < part.length; at += 4099) if (part[at] !== valueAt(from + got + at)) wrong++
    got += part.length
  }
  return { status: res.status, range: res.headers.get("content-range"), got, wrong }
}

async function stopReading(range = ""): Promise<Socket> {
  const socket = dial(Number(new URL(base).port), "127.0.0.1").on("error", () => {})
  const answered = new Promise((done) => socket.once("data", done))
  socket.write(`GET ${path} HTTP/1.1\r\nHost: x\r\n${range}\r\n`)
  await answered
  return socket.pause()
}

const LAST = SIZE * MB - 1
const MIDDLE = 20 * MB + 5
const RANGE = `bytes=${MIDDLE}-${LAST}`

async function downloadElsewhere(range?: string) {
  const args = ["-s", "-o", "/dev/null", "-w", "%{size_download}", ...(range ? ["-H", `Range: ${range}`] : [])]
  return Number(await new Response(Bun.spawn(["curl", ...args, `${base}${path}`]).stdout).text())
}

for (const [what, range, size] of [
  ["saving", undefined, LAST + 1],
  ["playing from the middle of", RANGE, LAST + 1 - MIDDLE],
] as const) {
  test(`someone who stops reading while ${what} a large recording costs no memory`, async () => {
    const recording = statSync(join(dir, "talk.wav"), { bigint: true })
    const recordingFds = () =>
      readdirSync("/dev/fd")
        .map(Number)
        .filter((fd) => isOpen(fd, recording))
    const [memory, read] = [rss(), viaVerb]
    const stopped = await stopReading(range && `Range: ${range}\r\n`)
    expect(recordingFds().length).toBeGreaterThan(0)
    expect(await downloadElsewhere(range)).toBe(size)
    expect(rss() - memory).toBeLessThan(SIZE / 2)
    expect(viaVerb - read).toBeLessThan(4 * MB)
    stopped.destroy()
    let remaining = recordingFds()
    for (const end = Date.now() + 15_000; remaining.length && Date.now() < end; ) {
      await Bun.sleep(50)
      remaining = recordingFds()
    }
    expect(remaining).toEqual([])
  }, 40_000)
}

test("a large recording arrives whole, and a range is answered in full", async () => {
  expect(await save()).toEqual({ status: 200, range: null, got: LAST + 1, wrong: 0 })
  const range = `bytes ${MIDDLE}-${LAST}/${LAST + 1}`
  expect(await save(RANGE)).toEqual({ status: 206, range, got: LAST + 1 - MIDDLE, wrong: 0 })
}, 40_000)

test("several readers of one recording at once each get their own bytes", async () => {
  const starts = [0, 7, 90, 151, 222].map((part) => part * MB + part)
  const all = await Promise.all(starts.map((from) => save(`bytes=${from}-${LAST}`)))
  expect(all.map(({ got, wrong }) => [got, wrong])).toEqual(starts.map((from) => [LAST + 1 - from, 0]))
}, 40_000)

test("another file that takes over the closed file's number is not sent", async () => {
  recording("private.wav", () => 255)
  const links = new MediaLinks()
  let fd = -1
  const { url } = await links.open(
    "me",
    "t1",
    "talk.wav",
    (offset, length) => readFilePart(dir, "talk.wav", offset, length),
    async () => {
      const file = await open(join(dir, "talk.wav"), "r")
      fd = file.fd
      return file
    },
  )
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: 0,
    fetch: async (req) => (await links.serve(req)) ?? new Response(null, { status: 404 }),
  })
  const socket = dial(server.port as number, "127.0.0.1")
  const taken: number[] = []
  try {
    const seen = new Set<number>()
    let got = 0
    let head: Buffer | null = Buffer.alloc(0)
    const first = new Promise((done) => socket.once("data", done))
    socket.on("data", (part: Buffer) => {
      let bytes = part
      if (head) {
        head = Buffer.concat([head, part])
        const end = head.indexOf("\r\n\r\n")
        if (end < 0) return
        bytes = head.subarray(end + 4)
        head = null
      }
      got += bytes.length
      for (let at = 0; at < bytes.length; at += 4099) seen.add(bytes[at] as number)
    })
    socket.write(`GET ${url} HTTP/1.1\r\nHost: x\r\n\r\n`)
    await first
    socket.pause()
    for (const end = Date.now() + 15_000; isOpen(fd) && Date.now() < end; ) await Bun.sleep(1)
    while (!taken.includes(fd) && taken.length < 200) taken.push(openSync(join(dir, "private.wav"), "r"))
    expect(taken).toContain(fd)
    socket.resume()
    for (const end = Date.now() + 15_000; got < SIZE * MB && Date.now() < end; ) await Bun.sleep(20)
    expect([got, seen.has(255)]).toEqual([SIZE * MB, false])
  } finally {
    for (const one of taken) closeSync(one)
    socket.destroy()
    server.stop(true)
  }
}, 40_000)

test("a file put in the recording's place after it was checked is not sent", async () => {
  recording("other.wav", () => 255)
  const links = new MediaLinks()
  const { url } = await links.open(
    "me",
    "t1",
    "talk.wav",
    (offset, length) => readFilePart(dir, "talk.wav", offset, length),
    async () => {
      renameSync(join(dir, "other.wav"), join(dir, "talk.wav"))
      return open(join(dir, "talk.wav"), "r")
    },
  )
  expect((await links.serve(new Request(`http://x${url}`)))?.status).toBe(502)
}, 40_000)

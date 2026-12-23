import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readFilePart } from "@sma1lboy/rove-client/worktree/file-part.ts"
import { filesOps } from "../src/ops/files/files.ts"
import { LocalPortProxy } from "../src/transport/local-proxy.ts"
import { MediaBudget } from "../src/transport/media-budget.ts"
import { rangeOf } from "../src/transport/media.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

const MB = 1024 * 1024
const dirs: string[] = []
afterEach(() => {
  stopServers()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

async function setup(size = 3 * MB + 5, mediaBudget?: MediaBudget) {
  const dir = mkdtempSync(join(tmpdir(), "rove-media-"))
  dirs.push(dir)
  const bytes = Buffer.alloc(size, 0).map((_, i) => i % 251)
  writeFileSync(join(dir, "clip.mp4"), bytes)
  writeFileSync(join(dir, "page.html"), "<script>x()</script>")
  const reads: number[] = []
  const localProxy = new LocalPortProxy()
  const { url } = start({
    localProxy,
    mediaBudget,
    areaOps: filesOps,
    api: {
      verb: async <T>(_name: string, argv: readonly string[]) => {
        const flag = (name: string) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? ""
        if (Number(flag("length")) < 1) throw new Error("--length must be a positive integer")
        const part = await readFilePart(dir, flag("path"), Number(flag("offset")), Number(flag("length")))
        reads.push(Buffer.from(part.base64, "base64").length)
        return part as T
      },
      rpc: async () => {
        throw new Error("no RPCs here")
      },
    },
  })
  const { call } = await connect(url, AUTH)
  const http = url.replace(/^ws/, "http").replace(/\/$/, "")
  const opened = (await call("media.open", { taskId: "t1", path: "clip.mp4" })).result as { url: string; size: number }
  const get = (init: RequestInit = {}, at = opened.url) => fetch(`${http}${at}`, init)
  return { dir, bytes, reads, localProxy, call, opened, get }
}

const ranged = (range: string, more: Record<string, string> = {}) => ({ headers: { Range: range, ...more } })

test("a recording is served in ranges, a megabyte at most, and never read whole", async () => {
  const { bytes, reads, opened, get } = await setup()
  expect(opened.size).toBe(bytes.length)
  const first = await get(ranged("bytes=0-"))
  expect(first.status).toBe(206)
  expect(first.headers.get("content-range")).toBe(`bytes 0-${MB - 1}/${bytes.length}`)
  expect(first.headers.get("content-type")).toBe("video/mp4")
  expect(first.headers.get("content-security-policy")).toContain("sandbox")
  expect(Buffer.from(await first.arrayBuffer()).equals(bytes.subarray(0, MB))).toBe(true)
  const middle = await get(ranged("bytes=1000-1999"))
  expect(Buffer.from(await middle.arrayBuffer()).equals(bytes.subarray(1000, 2000))).toBe(true)
  const long = await get(ranged(`bytes=10-${bytes.length - 1}`))
  expect(long.headers.get("content-range")).toBe(`bytes 10-${bytes.length - 1}/${bytes.length}`)
  expect(Buffer.from(await long.arrayBuffer()).equals(bytes.subarray(10))).toBe(true)
  const tail = await get(ranged("bytes=-7"))
  expect(tail.headers.get("content-range")).toBe(`bytes ${bytes.length - 7}-${bytes.length - 1}/${bytes.length}`)
  expect(Buffer.from(await tail.arrayBuffer()).equals(bytes.subarray(-7))).toBe(true)
  const past = await get(ranged(`bytes=${bytes.length}-`))
  expect([past.status, past.headers.get("content-range")]).toEqual([416, `bytes */${bytes.length}`])
  expect(Math.max(...reads)).toBe(MB)
  const whole = await get()
  expect(whole.status).toBe(200)
  expect(Buffer.from(await whole.arrayBuffer()).equals(bytes)).toBe(true)
  expect(Math.max(...reads)).toBe(MB)
})

test("a file that changed is not joined to the old one", async () => {
  const { dir, get, call, opened } = await setup()
  const etag = (await get(ranged("bytes=0-9"))).headers.get("etag") ?? ""
  expect((await get(ranged("bytes=5-9", { "If-Range": etag }))).status).toBe(206)
  writeFileSync(join(dir, "clip.mp4"), "short now")
  const again = (await call("media.open", { taskId: "t1", path: "clip.mp4" })).result as { url: string }
  expect(again.url).not.toBe(opened.url)
  expect(await (await get({}, again.url)).text()).toBe("short now")
  const after = await get(ranged("bytes=5-9", { "If-Range": etag }))
  expect([after.status, await after.text()]).toEqual([200, "short now"])
})

test("only a signed-in owner gets a link, only to a recording, and signing a device out ends it", async () => {
  const { call, opened, get, localProxy } = await setup()
  expect((await call("media.open", { taskId: "t1", path: "page.html" })).error?.code).toBe("NOT_PREVIEWABLE")
  expect((await call("media.open", { taskId: "t1", path: "clip.mp4" })).result).toEqual(opened)
  expect((await get({}, `/media/${"x".repeat(32)}/clip.mp4`)).status).toBe(404)
  expect((await get({ method: "POST" })).status).toBe(405)
  const upload = new Request(`http://localhost/media/${"a".repeat(32)}/me.jpg`, {
    headers: { Referer: "http://x/proxy" },
  })
  expect(await localProxy.media.serve(upload)).toBeNull()
  const other = localProxy.media.open("phone", "t1", "clip.mp4", async () => ({
    mime: "video/mp4",
    size: 1,
    version: "1",
    base64: "AA==",
  }))
  const phone = (await other).url
  expect((await get(ranged("bytes=0-"), phone)).status).toBe(206)
  localProxy.revokeCredential("phone")
  expect((await get(ranged("bytes=0-"), phone)).status).toBe(404)
  expect((await get(ranged("bytes=0-"))).status).toBe(206)
})

test("a range header is read as written, and one that makes no sense is ignored", () => {
  expect(rangeOf("bytes=0-")).toEqual({ from: 0, to: Number.MAX_SAFE_INTEGER })
  expect(rangeOf("bytes=-5")).toEqual({ last: 5 })
  for (const none of [null, "bytes=-", "bytes=9-3", "bytes=0-1,4-5", "items=0-1"]) expect(rangeOf(none)).toBeNull()
})

test("recordings sent through the relay stop at their share of the day, whoever plays them", async () => {
  const kept = join(mkdtempSync(join(tmpdir(), "rove-budget-")), "relay-media.json")
  dirs.push(join(kept, ".."))
  let now = Date.parse("2026-12-23T22:00:00Z")
  const budget = () => new MediaBudget(kept, () => now, 3 * MB)
  const { call, get, opened } = await setup(3 * MB, budget())
  expect(opened).toMatchObject({ relaySpent: false })
  expect((opened as { relayShare?: number }).relayShare).toBeCloseTo((3 * 1.8) / 2048, 5)
  expect((await get(ranged("bytes=0-"))).status).toBe(206)
  expect((await call("file.part", { taskId: "t1", path: "clip.mp4", length: MB })).ok).toBe(true)
  expect((await get(ranged("bytes=0-"))).status).toBe(429)
  expect((await call("file.part", { taskId: "t1", path: "clip.mp4" })).error?.code).toBe("RELAY_MEDIA_SPENT")
  expect((await call("file.part", { taskId: "t1", path: "page.html" })).ok).toBe(true)
  expect((await call("media.open", { taskId: "t1", path: "clip.mp4" })).result).toMatchObject({ relaySpent: true })
  expect(budget().of(0).relaySpent).toBe(true)
  const unsaved = new MediaBudget(join(kept, "nowhere"), () => now, 1)
  const part = { mime: "video/mp4", base64: "AAAA" }
  expect(await unsaved.spend(async () => part)).toBe(part)
  expect(unsaved.of(0).relaySpent).toBe(true)
  now += 3 * 60 * 60 * 1000
  expect(budget().of(0).relaySpent).toBe(false)
  expect(JSON.parse(readFileSync(kept, "utf8"))).toMatchObject({ day: "2026-12-23" })
})

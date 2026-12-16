import { expect, test } from "bun:test"
import { BridgeRequestError } from "../src/bridge.ts"
import {
  type ImageClient,
  ImageLoader,
  type ImageMetric,
  viewportDistance,
} from "../src/transcript/transcript-image-store.ts"

interface Deferred<T> {
  readonly promise: Promise<T>
  readonly resolve: (value: T) => void
  readonly reject: (err: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function flush(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0))
}

function fakeHarness(metrics: Map<Element, ImageMetric>) {
  const requested: string[] = []
  const pending = new Map<string, Deferred<{ base64: string }>[]>()
  const created: string[] = []
  const revoked: string[] = []
  const openHooks = new Set<() => void>()
  let seq = 0

  const client: ImageClient = {
    request<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
      expect(op).toBe("attachment.get")
      const path = String(args.path)
      requested.push(path)
      const d = deferred<{ base64: string }>()
      const list = pending.get(path) ?? []
      list.push(d)
      pending.set(path, list)
      return d.promise as Promise<T>
    },
    onOpen(hook: () => void) {
      openHooks.add(hook)
      return () => openHooks.delete(hook)
    },
  }

  const loader = new ImageLoader(client, {
    maxCached: 3,
    maxVisible: 4,
    maxOffscreen: 2,
    measure: (el) => metrics.get(el) ?? { distance: 0, center: 0 },
    createUrl: (_b64, type) => {
      const url = `blob:test/${++seq}/${type}`
      created.push(url)
      return url
    },
    revokeUrl: (url) => {
      revoked.push(url)
    },
  })

  const settle = (path: string, base64 = "AQID") => {
    const list = pending.get(path)
    const next = list?.shift()
    if (!next) throw new Error(`no pending request for ${path}`)
    next.resolve({ base64 })
  }

  const fail = (path: string, err: unknown = new Error("boom")) => {
    const list = pending.get(path)
    const next = list?.shift()
    if (!next) throw new Error(`no pending request for ${path}`)
    next.reject(err)
  }

  const reopen = () => {
    for (const hook of openHooks) hook()
  }

  return { loader, requested, created, revoked, settle, fail, reopen }
}

const el = (): Element => ({}) as Element

test("viewportDistance scores visible items at 0 by center distance and offscreen items by gap on both sides", () => {
  expect(viewportDistance(200, 280, 0, 500)).toEqual({ distance: 0, center: 10 })
  expect(viewportDistance(0, 80, 0, 500)).toEqual({ distance: 0, center: 210 })
  expect(viewportDistance(-180, -100, 0, 500)).toEqual({ distance: 100, center: 100 })
  expect(viewportDistance(650, 730, 0, 500)).toEqual({ distance: 150, center: 150 })
})

test("loads visible bottom images first, then expands outward from the viewport instead of DOM start", async () => {
  const metrics = new Map<Element, ImageMetric>()
  const els = Array.from({ length: 6 }, () => el())
  metrics.set(els[0], { distance: 900, center: 900 })
  metrics.set(els[1], { distance: 600, center: 600 })
  metrics.set(els[2], { distance: 300, center: 300 })
  metrics.set(els[3], { distance: 80, center: 80 })
  metrics.set(els[4], { distance: 0, center: 40 })
  metrics.set(els[5], { distance: 0, center: 10 })

  const { loader, requested, settle } = fakeHarness(metrics)
  const unmounts = els.map((node, i) => loader.mount(`/a/img-${i}.png`, () => node))
  await flush()

  expect(requested).toEqual(["/a/img-5.png", "/a/img-4.png"])

  settle("/a/img-5.png")
  await flush()
  expect(requested).toEqual(["/a/img-5.png", "/a/img-4.png"])

  settle("/a/img-4.png")
  await flush()
  expect(requested).toEqual(["/a/img-5.png", "/a/img-4.png", "/a/img-3.png", "/a/img-2.png"])

  settle("/a/img-3.png")
  settle("/a/img-2.png")
  await flush()
  expect(requested).toEqual([
    "/a/img-5.png",
    "/a/img-4.png",
    "/a/img-3.png",
    "/a/img-2.png",
    "/a/img-1.png",
    "/a/img-0.png",
  ])

  for (const off of unmounts) off()
})

test("expands outward in both directions from a mid-thread viewport and reprioritizes after scroll", async () => {
  const metrics = new Map<Element, ImageMetric>()
  const els = Array.from({ length: 7 }, () => el())
  metrics.set(els[0], { distance: 600, center: 600 })
  metrics.set(els[1], { distance: 300, center: 300 })
  metrics.set(els[2], { distance: 120, center: 120 })
  metrics.set(els[3], { distance: 0, center: 0 })
  metrics.set(els[4], { distance: 100, center: 100 })
  metrics.set(els[5], { distance: 280, center: 280 })
  metrics.set(els[6], { distance: 620, center: 620 })

  const { loader, requested, settle } = fakeHarness(metrics)
  const unmounts = els.map((node, i) => loader.mount(`/a/mid-${i}.png`, () => node))
  await flush()

  expect(requested).toEqual(["/a/mid-3.png"])

  settle("/a/mid-3.png")
  await flush()
  expect(requested).toEqual(["/a/mid-3.png", "/a/mid-4.png", "/a/mid-2.png"])

  metrics.set(els[0], { distance: 0, center: 0 })
  metrics.set(els[1], { distance: 120, center: 120 })
  metrics.set(els[5], { distance: 800, center: 800 })
  metrics.set(els[6], { distance: 1100, center: 1100 })
  loader.reprioritize()
  await flush()

  expect(requested).toEqual(["/a/mid-3.png", "/a/mid-4.png", "/a/mid-2.png", "/a/mid-0.png"])

  settle("/a/mid-0.png")
  settle("/a/mid-4.png")
  settle("/a/mid-2.png")
  await flush()
  expect(requested.slice(4)).toEqual(["/a/mid-1.png", "/a/mid-5.png"])

  for (const off of unmounts) off()
})

test("deduplicates shared image refs and keeps loaded URLs intact across repeated lightbox opens and partial unmounts", async () => {
  const metrics = new Map<Element, ImageMetric>()
  const userThumb = el()
  const toolThumb = el()
  metrics.set(userThumb, { distance: 0, center: 20 })
  metrics.set(toolThumb, { distance: 0, center: 60 })

  const { loader, requested, revoked, settle } = fakeHarness(metrics)
  const path = "/a/shared.png"
  const offUser = loader.mount(path, () => userThumb)
  const offTool = loader.mount(path, () => toolThumb)
  await flush()

  expect(requested).toEqual([path])
  settle(path)
  await flush()

  const loaded = loader.snapshot(path)
  expect(loaded.kind).toBe("ready")
  if (loaded.kind !== "ready") return

  for (let i = 0; i < 10; i++) {
    const releaseDialog = loader.retain(path)
    releaseDialog()
  }
  expect(loader.snapshot(path)).toEqual(loaded)
  expect(revoked).toEqual([])
  expect(requested).toEqual([path])

  offTool()
  expect(loader.snapshot(path)).toEqual(loaded)
  expect(revoked).toEqual([])

  offUser()
  expect(loader.snapshot(path)).toEqual(loaded)
  expect(revoked).toEqual([])

  const offAgain = loader.mount(path, () => userThumb)
  await flush()
  expect(loader.snapshot(path)).toEqual(loaded)
  expect(requested).toEqual([path])
  offAgain()
})

test("pinned lightbox or thumbnail URLs are never evicted when LRU cache reaches capacity", async () => {
  const metrics = new Map<Element, ImageMetric>()
  const nodes = Array.from({ length: 4 }, () => el())
  for (const node of nodes) metrics.set(node, { distance: 0, center: 0 })

  const { loader, revoked, settle } = fakeHarness(metrics)
  const off0 = loader.mount("/a/0.png", () => nodes[0])
  const pinDialog = loader.retain("/a/0.png")
  const off1 = loader.mount("/a/1.png", () => nodes[1])
  const off2 = loader.mount("/a/2.png", () => nodes[2])
  await flush()
  settle("/a/0.png")
  settle("/a/1.png")
  settle("/a/2.png")
  await flush()

  const url0 = loader.snapshot("/a/0.png")
  const url1 = loader.snapshot("/a/1.png")
  const url2 = loader.snapshot("/a/2.png")
  off0()
  off1()
  off2()

  const off3 = loader.mount("/a/3.png", () => nodes[3])
  await flush()
  settle("/a/3.png")
  await flush()

  expect(loader.snapshot("/a/0.png")).toEqual(url0)
  expect(loader.snapshot("/a/2.png")).toEqual(url2)
  expect(url1.kind).toBe("ready")
  if (url1.kind === "ready") expect(revoked).toEqual([url1.url])

  pinDialog()
  off3()
})

test("failed loads surface failed state, support manual retry, decode errors, and auto-retry on reconnect", async () => {
  const metrics = new Map<Element, ImageMetric>()
  const node = el()
  metrics.set(node, { distance: 0, center: 0 })

  const { loader, requested, settle, fail, reopen } = fakeHarness(metrics)
  const path = "/a/flaky.png"
  const off = loader.mount(path, () => node)
  await flush()

  fail(path, new Error("disk error"))
  await flush()
  expect(loader.snapshot(path)).toEqual({ kind: "failed" })

  loader.retry(path)
  await flush()
  expect(requested).toEqual([path, path])
  expect(loader.snapshot(path)).toEqual({ kind: "loading" })

  fail(path, new BridgeRequestError("NOT_CONNECTED", "offline"))
  await flush()
  expect(loader.snapshot(path)).toEqual({ kind: "failed", code: "NOT_CONNECTED" })

  reopen()
  await flush()
  expect(requested).toEqual([path, path, path])
  settle(path)
  await flush()

  const ready = loader.snapshot(path)
  expect(ready.kind).toBe("ready")
  if (ready.kind === "ready") {
    loader.markDecodeFailed(path, ready.url)
    expect(loader.snapshot(path)).toEqual({ kind: "failed" })
    loader.retry(path)
    await flush()
    settle(path)
    await flush()
    expect(loader.snapshot(path).kind).toBe("ready")
  }
  off()
})

test("unmounting a queued offscreen image drops it so leaving a chat does not waste bandwidth", async () => {
  const metrics = new Map<Element, ImageMetric>()
  const vis = el()
  const off = el()
  metrics.set(vis, { distance: 0, center: 0 })
  metrics.set(off, { distance: 500, center: 500 })

  const { loader, requested, settle } = fakeHarness(metrics)
  const unmountVis = loader.mount("/a/vis.png", () => vis)
  const unmountOff = loader.mount("/a/off.png", () => off)
  await flush()

  expect(requested).toEqual(["/a/vis.png"])
  unmountOff()
  settle("/a/vis.png")
  await flush()

  expect(requested).toEqual(["/a/vis.png"])
  unmountVis()
})

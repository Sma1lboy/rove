import { expect, test } from "bun:test"
import type { BridgeClient, ConnView } from "../src/bridge.ts"
import {
  type BuildWatch,
  readServedBuild,
  reloadOnStaleChunk,
  versionAction,
  watchBridgeVersion,
} from "../src/desktop/version-reload.ts"
import { importOutsideBuild, loadAhead, requireChunk } from "../src/lib/chunk-load.ts"
import { createStore } from "../src/store.ts"

test("the first hello names the version the page was served with", () => {
  expect(versionAction(null, "0.9.264", null)).toBe("adopt")
})

test("a reconnect to the same version stays; a new version reloads once", () => {
  expect(versionAction("0.9.264", "0.9.264", null)).toBe("stay")
  expect(versionAction("0.9.264", "0.9.265", null)).toBe("reload")
  expect(versionAction("0.9.264", "0.9.265", "0.9.265")).toBe("stay")
  expect(versionAction("0.9.264", "0.9.266", "0.9.265")).toBe("reload")
})

function fakeClient() {
  const conn = createStore<ConnView>({ state: "connecting", hello: null, failures: 0 })
  const hello = (roveVersion: string) =>
    conn.set({ state: "open", hello: { protocol: 1, roveVersion, host: "h" }, failures: 0 })
  const drop = () => conn.set({ state: "retrying", hello: conn.get().hello, failures: 1 })
  return { client: { conn } as unknown as BridgeClient, hello, drop }
}

function memoryStorage() {
  const items = new Map<string, string>()
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) }
}

test("the page reloads once when the bridge it reconnects to reports another version", () => {
  const { client, hello, drop } = fakeClient()
  const storage = memoryStorage()
  let reloads = 0
  watchBridgeVersion(client, { storage, reload: () => reloads++ })
  hello("0.9.264")
  drop()
  hello("0.9.264")
  expect(reloads).toBe(0)
  drop()
  hello("0.9.265")
  expect(reloads).toBe(1)
  drop()
  hello("0.9.265")
  expect(reloads).toBe(1)
})

test("after the reload the new page adopts the new version and stays", () => {
  const storage = memoryStorage()
  storage.setItem("rove-web.reloadedFor", "0.9.265")
  const { client, hello, drop } = fakeClient()
  let reloads = 0
  watchBridgeVersion(client, { storage, reload: () => reloads++ })
  hello("0.9.265")
  drop()
  hello("0.9.265")
  expect(reloads).toBe(0)
})

test("blocked storage still reloads at most once per version", () => {
  const { client, hello, drop } = fakeClient()
  let reloads = 0
  watchBridgeVersion(client, { storage: null, reload: () => reloads++ })
  hello("1")
  drop()
  hello("2")
  drop()
  hello("2")
  expect(reloads).toBe(1)
})

test("a chunk the server no longer has reloads the page once, not in a loop", () => {
  const target = new EventTarget()
  const storage = memoryStorage()
  let reloads = 0
  let at = 100_000
  reloadOnStaleChunk(target, { storage, reload: () => reloads++ }, () => at)
  const first = new Event("vite:preloadError", { cancelable: true })
  target.dispatchEvent(first)
  expect(reloads).toBe(1)
  expect(first.defaultPrevented).toBe(true)
  const concurrent = new Event("vite:preloadError", { cancelable: true })
  target.dispatchEvent(concurrent)
  expect(reloads).toBe(1)
  expect(concurrent.defaultPrevented).toBe(true)
  const reloaded = new EventTarget()
  reloadOnStaleChunk(reloaded, { storage, reload: () => reloads++ }, () => at + 2_000)
  const afterReload = new Event("vite:preloadError", { cancelable: true })
  reloaded.dispatchEvent(afterReload)
  expect(reloads).toBe(1)
  expect(afterReload.defaultPrevented).toBe(false)
  at += 60_000
  const later = new Event("vite:preloadError", { cancelable: true })
  target.dispatchEvent(later)
  expect(reloads).toBe(2)
  expect(later.defaultPrevented).toBe(true)
})

test("a chunk asked for while the bridge is away reloads the page once the bridge is back, not before", async () => {
  const target = new EventTarget()
  const answers = [false, false, true]
  let asked = 0
  const reloaded = new Promise<number>((done) => {
    const reachable = async () => answers[asked++] ?? true
    reloadOnStaleChunk(target, { storage: memoryStorage(), reachable, reload: () => done(asked) }, () => 100_000, 1)
  })
  const missing = () => {
    const event = new Event("vite:preloadError", { cancelable: true })
    target.dispatchEvent(event)
    return event.defaultPrevented
  }
  expect([missing(), missing()]).toEqual([true, true])
  expect(await reloaded).toBe(3)
})

test("a file loaded ahead that is gone waits for the typing to end, or for someone to open it", async () => {
  const run = async (end: (typing: { now: boolean }) => void) => {
    const target = new EventTarget()
    const typing = { now: true }
    let reloads = 0
    reloadOnStaleChunk(target, {
      storage: memoryStorage(),
      reload: () => reloads++,
      reachable: async () => true,
      safe: () => !typing.now,
    })
    const missing = async () => {
      await Promise.resolve()
      const event = new Event("vite:preloadError", { cancelable: true })
      target.dispatchEvent(event)
      return event.defaultPrevented ? undefined : "thrown"
    }
    void loadAhead(missing())
    await new Promise((r) => setTimeout(r, 300))
    expect(reloads).toBe(0)
    end(typing)
    await new Promise((r) => setTimeout(r, 300))
    const soon = reloads
    await new Promise((r) => setTimeout(r, 1200))
    return [soon, reloads]
  }
  expect(await run((typing) => void Object.assign(typing, { now: false }))).toEqual([0, 1])
  expect(await run(() => void requireChunk(Promise.resolve(undefined)))).toEqual([1, 1])
})

test("a theme bundle that fails to import is not taken for a stale chunk", async () => {
  const target = new EventTarget()
  let reloads = 0
  reloadOnStaleChunk(target, { storage: memoryStorage(), reload: () => reloads++ }, () => 100_000)
  const loading = importOutsideBuild("data:text/javascript,throw new Error('broken bundle')")
  const themeErr = new Event("vite:preloadError", { cancelable: true })
  target.dispatchEvent(themeErr)
  await expect(loading).rejects.toThrow("broken bundle")
  expect(reloads).toBe(0)
  expect(themeErr.defaultPrevented).toBe(false)
  const stale = new Event("vite:preloadError", { cancelable: true })
  target.dispatchEvent(stale)
  expect(reloads).toBe(1)
  expect(stale.defaultPrevented).toBe(true)
})

test("requireChunk holds pending when Vite swallowed a stale-chunk error, and passes modules and errors through", async () => {
  const mod = { ok: true }
  await expect(requireChunk(Promise.resolve(mod))).resolves.toBe(mod)
  await expect(requireChunk(Promise.reject(new Error("boom")))).rejects.toThrow("boom")
  let settled = false
  void requireChunk(Promise.resolve(undefined)).then(
    () => {
      settled = true
    },
    () => {
      settled = true
    },
  )
  await Promise.resolve()
  await Promise.resolve()
  expect(settled).toBe(false)
})

function fakeBuild(own: string, served: () => string | null) {
  const clock = { at: 0 }
  const visibility = Object.assign(new EventTarget(), { hidden: false })
  const state = { safe: true, offers: 0, offered: null as (() => void) | null }
  const build: BuildWatch = {
    own,
    served: async () => served(),
    safe: () => state.safe,
    offer: (run) => {
      state.offers++
      state.offered = run
    },
    visibility: visibility as unknown as BuildWatch["visibility"],
    now: () => clock.at,
  }
  const show = (hidden: boolean) => {
    visibility.hidden = hidden
    visibility.dispatchEvent(new Event("visibilitychange"))
  }
  return { build, state, show, clock }
}

const settle = () => new Promise((r) => setTimeout(r, 0))

test("a page already older than the build the bridge serves reloads on its first connection, once", async () => {
  const storage = memoryStorage()
  let reloads = 0
  const first = fakeClient()
  watchBridgeVersion(first.client, { storage, reload: () => reloads++, build: fakeBuild("a", () => "b").build })
  first.hello("0.9.339")
  await settle()
  expect(reloads).toBe(1)
  const after = fakeClient()
  watchBridgeVersion(after.client, { storage, reload: () => reloads++, build: fakeBuild("a", () => "b").build })
  after.hello("0.9.339")
  await settle()
  expect(reloads).toBe(1)
})

test("reconnecting to the same build stays; a bridge without build.json falls back to the version rule", async () => {
  let reloads = 0
  const same = fakeClient()
  watchBridgeVersion(same.client, {
    storage: memoryStorage(),
    reload: () => reloads++,
    build: fakeBuild("a", () => "a").build,
  })
  same.hello("1")
  same.drop()
  same.hello("1")
  await settle()
  const old = fakeClient()
  watchBridgeVersion(old.client, {
    storage: memoryStorage(),
    reload: () => reloads++,
    build: fakeBuild("a", () => null).build,
  })
  old.hello("1")
  old.drop()
  old.hello("1")
  await settle()
  expect(reloads).toBe(0)
  old.drop()
  old.hello("2")
  expect(reloads).toBe(1)
})

test("a new build while something can't survive a reload offers it, and reloads when the page is put away", async () => {
  let reloads = 0
  let served = "a"
  const { client, hello, drop } = fakeClient()
  const fake = fakeBuild("a", () => served)
  watchBridgeVersion(client, { storage: memoryStorage(), reload: () => reloads++, build: fake.build })
  hello("1")
  await settle()
  served = "b"
  fake.state.safe = false
  drop()
  hello("1")
  await settle()
  expect([reloads, fake.state.offers]).toEqual([0, 1])
  fake.state.safe = true
  fake.show(true)
  await settle()
  expect(reloads).toBe(1)
})

test("build.json is read only when it is a build id, not the index.html fallback", async () => {
  expect(await readServedBuild(async () => Response.json({ id: "mj3k-x1y2z3" }))).toBe("mj3k-x1y2z3")
  expect(
    await readServedBuild(async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } })),
  ).toBeNull()
  expect(await readServedBuild(async () => new Response("", { status: 404 }))).toBeNull()
  expect(await readServedBuild(async () => Promise.reject(new Error("offline")))).toBeNull()
})

test("a build swapped seconds after the page connected is still caught on the next reconnect", async () => {
  let reloads = 0
  let served = "a"
  const { client, hello, drop } = fakeClient()
  watchBridgeVersion(client, {
    storage: memoryStorage(),
    reload: () => reloads++,
    build: fakeBuild("a", () => served).build,
  })
  hello("1")
  await settle()
  served = "b"
  drop()
  hello("1")
  await settle()
  expect(reloads).toBe(1)
})

test("a reconnect while a check is in flight checks again after it, with the newest answer", async () => {
  let reloads = 0
  const answers: ((id: string | null) => void)[] = []
  const fake = fakeBuild("a", () => null)
  const build = { ...fake.build, served: () => new Promise<string | null>((r) => answers.push(r)) }
  const { client, hello, drop } = fakeClient()
  watchBridgeVersion(client, { storage: memoryStorage(), reload: () => reloads++, build })
  hello("1")
  drop()
  hello("1")
  expect(answers.length).toBe(1)
  answers[0]?.("a")
  await settle()
  expect(answers.length).toBe(2)
  answers[1]?.("b")
  await settle()
  expect(reloads).toBe(1)
})

test("a pending reload is dropped when the bridge goes back to this page's build or can't say", async () => {
  let reloads = 0
  let served: string | null = "b"
  const fake = fakeBuild("a", () => served)
  fake.state.safe = false
  const { client, hello, drop } = fakeClient()
  watchBridgeVersion(client, { storage: memoryStorage(), reload: () => reloads++, build: fake.build })
  hello("1")
  await settle()
  served = "a"
  drop()
  hello("1")
  await settle()
  fake.state.safe = true
  fake.show(true)
  served = null
  drop()
  hello("1")
  await settle()
  expect([reloads, fake.state.offers]).toEqual([0, 1])
})

test("without storage a new build is only offered, so a page can't reload itself in a loop", async () => {
  let reloads = 0
  const fake = fakeBuild("a", () => "b")
  const { client, hello } = fakeClient()
  watchBridgeVersion(client, { storage: null, reload: () => reloads++, build: fake.build })
  hello("1")
  await settle()
  expect([reloads, fake.state.offers]).toEqual([0, 1])
  fake.state.offered?.()
  expect(reloads).toBe(1)
})

test("an update waits for the typing to end, and is dropped when the old version comes back", async () => {
  const run = async (end: (typing: { now: boolean; back: boolean }, hello: (version: string) => void) => void) => {
    const { client, hello, drop } = fakeClient()
    const typing = { now: true, back: false }
    let reloads = 0
    watchBridgeVersion(client, { storage: memoryStorage(), reload: () => reloads++, safe: () => !typing.now })
    hello("1")
    drop()
    hello("2")
    drop()
    hello("2")
    await new Promise((r) => setTimeout(r, 300))
    expect(reloads).toBe(0)
    end(typing, hello)
    await new Promise((r) => setTimeout(r, 1500))
    drop()
    hello(typing.back ? "1" : "2")
    return reloads
  }
  expect(await run((typing) => void Object.assign(typing, { now: false }))).toBe(1)
  expect(
    await run((typing, hello) => {
      hello("1")
      Object.assign(typing, { now: false, back: true })
    }),
  ).toBe(0)
})

test("a request the new version refuses offers the reload again while the page waits", async () => {
  const { client, hello } = fakeClient()
  const misunderstood = createStore(0)
  let offers = 0
  let reloads = 0
  watchBridgeVersion(Object.assign(client, { misunderstood }), {
    storage: memoryStorage(),
    reload: () => reloads++,
    safe: () => false,
    build: {
      own: "a",
      served: async () => "b",
      safe: () => false,
      offer: () => offers++,
      visibility: { hidden: false, addEventListener: () => {}, removeEventListener: () => {} },
    },
  })
  hello("1")
  await Bun.sleep(5)
  hello("2")
  await Bun.sleep(5)
  expect(offers).toBe(1)
  misunderstood.set(1)
  expect([offers, reloads]).toEqual([2, 0])
})

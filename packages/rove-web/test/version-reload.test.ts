import { expect, test } from "bun:test"
import type { BridgeClient, ConnView } from "../src/bridge.ts"
import {
  importOutsideBuild,
  reloadOnStaleChunk,
  requireChunk,
  versionAction,
  watchBridgeVersion,
} from "../src/desktop/version-reload.ts"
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

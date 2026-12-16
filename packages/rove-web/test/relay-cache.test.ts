import { expect, test } from "bun:test"
import { type ClientCache, cachingTransport, keepOnlyBuild } from "../src/relay/relay-cache.ts"
import type { RelayTransport } from "../src/relay/relay-transport.ts"

function memoryCache(): ClientCache & { readonly size: () => number } {
  const kept = new Map<string, Response>()
  return {
    match: async (key) => kept.get(String(key))?.clone(),
    put: async (key, res) => void kept.set(String(key), res),
    keys: async () => [...kept.keys()].map((k) => new Request(`http://relay${k}`)),
    delete: async (key) => kept.delete(key instanceof Request ? new URL(key.url).pathname : String(key)),
    size: () => kept.size,
  }
}

function tunnel(status = 200): { readonly asked: string[]; readonly transport: RelayTransport } {
  const asked: string[] = []
  const fetch = async (path: string) => {
    asked.push(path)
    return new Response(`body of ${path}`, { status })
  }
  return { asked, transport: { fetch } as unknown as RelayTransport }
}

test("a hashed client asset crosses the tunnel once, the page and other paths every time", async () => {
  const { asked, transport } = tunnel()
  const cached = cachingTransport(transport, memoryCache())
  for (const path of ["/relay-client/assets/index-abc.js", "/relay-client/index.html", "/auth"]) {
    expect(await (await cached.fetch(path)).text()).toBe(`body of ${path}`)
    expect(await (await cached.fetch(path)).text()).toBe(`body of ${path}`)
  }
  await cached.fetch("/relay-client/assets/index-abc.js", { method: "POST" })
  expect(asked).toEqual([
    "/relay-client/assets/index-abc.js",
    "/relay-client/index.html",
    "/relay-client/index.html",
    "/auth",
    "/auth",
    "/relay-client/assets/index-abc.js",
  ])
})

test("a failed asset is not kept, and a browser without a cache still loads", async () => {
  const failing = tunnel(404)
  const cached = cachingTransport(failing.transport, memoryCache())
  await cached.fetch("/assets/font-x.woff2")
  await cached.fetch("/assets/font-x.woff2")
  expect(failing.asked).toHaveLength(2)
  const plain = tunnel()
  expect(cachingTransport(plain.transport, null)).toBe(plain.transport)
})

test("a new build drops the previous build's assets", async () => {
  const cache = memoryCache()
  const { transport } = tunnel()
  await keepOnlyBuild(cache, "/relay-client/assets/index-old.js")
  await cachingTransport(transport, cache).fetch("/relay-client/assets/index-old.js")
  await keepOnlyBuild(cache, "/relay-client/assets/index-old.js")
  expect(cache.size()).toBe(2)
  await keepOnlyBuild(cache, "/relay-client/assets/index-new.js")
  expect(cache.size()).toBe(1)
  expect(await (await cache.match("/relay-client/.build"))?.text()).toBe("/relay-client/assets/index-new.js")
})

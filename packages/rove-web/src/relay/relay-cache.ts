import type { RelayTransport } from "./relay-transport.ts"

export type ClientCache = Pick<Cache, "match" | "put" | "keys" | "delete">

const HASHED = /^(?:\/relay-client)?\/assets\//
const BUILD_KEY = "/relay-client/.build"

export async function pairingCache(code: string): Promise<ClientCache | null> {
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code))
    const id = Array.from(new Uint8Array(digest).subarray(0, 8), (b) => b.toString(16).padStart(2, "0")).join("")
    return await caches.open(`rove.relay-client.${id}`)
  } catch {
    return null
  }
}

export async function keepOnlyBuild(cache: ClientCache | null, build: string): Promise<void> {
  if (!cache) return
  try {
    if ((await (await cache.match(BUILD_KEY))?.text()) === build) return
    for (const key of await cache.keys()) await cache.delete(key)
    await cache.put(BUILD_KEY, new Response(build))
  } catch {}
}

export function cachingTransport(transport: RelayTransport, cache: ClientCache | null): RelayTransport {
  if (!cache) return transport
  return {
    ...transport,
    async fetch(path, init) {
      if (!HASHED.test(path) || (init?.method ?? "GET") !== "GET") return transport.fetch(path, init)
      const hit = await cache.match(path).catch(() => undefined)
      if (hit) return hit
      const res = await transport.fetch(path, init)
      if (res.ok) void cache.put(path, res.clone()).catch(() => {})
      return res
    },
  }
}

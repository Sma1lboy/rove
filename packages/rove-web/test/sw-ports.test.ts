import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const SOURCE = readFileSync(join(import.meta.dir, "../public/sw.js"), "utf8")
const ORIGIN = "https://rove.example.com"
const PORT_URL = `${ORIGIN}/__port/${"g".repeat(32)}/src/main.js`

function worker(kept?: "direct" | "relay") {
  const listeners = new Map<string, (event: unknown) => void>()
  const fetched: unknown[] = []
  const saved: Response[] = []
  const self = {
    location: { origin: ORIGIN },
    clients: { matchAll: async () => [], get: async () => undefined },
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
  }
  const caches = {
    open: async () => ({
      match: async () => (kept ? Response.json({ mode: kept }) : undefined),
      put: async (_: string, state: Response) => void saved.push(state),
    }),
  }
  const fetch = async (request: unknown) => {
    fetched.push(request)
    return new Response("from the network")
  }
  new Function("self", "caches", "fetch", SOURCE)(self, caches, fetch)
  return {
    fetched,
    saved,
    tell: (mode: string) => listeners.get("message")?.({ data: { type: "rove.proxyHost", mode }, ports: [] }),
    register: () =>
      listeners.get("message")?.({
        data: { type: "rove.proxyRegisterGrant", grant: "g".repeat(32), port: 5173 },
        ports: [],
      }),
    ask() {
      const request = new Request(PORT_URL)
      let answer: Promise<Response> | undefined
      listeners.get("fetch")?.({
        request,
        clientId: "",
        respondWith: (given: Promise<Response>) => {
          answer = given
        },
      })
      return { request, answer }
    },
  }
}

test("without the relay, the service worker leaves a preview's requests to the browser", () => {
  const sw = worker("relay")
  sw.tell("direct")
  expect(sw.ask().answer).toBeUndefined()
})

test("a service worker that just started sends a direct preview's request on unchanged", async () => {
  const sw = worker("direct")
  const { request, answer } = sw.ask()
  expect(await (await answer)?.text()).toBe("from the network")
  expect(sw.fetched[0]).toBe(request)
  expect(sw.ask().answer).toBeUndefined()
})

test("over the relay, the service worker still answers for a preview", async () => {
  for (const [kept, told] of [
    ["relay", undefined],
    ["direct", "relay"],
  ] as const) {
    const sw = worker(kept)
    if (told) sw.tell(told)
    expect((await sw.ask().answer)?.status).toBe(503)
    expect(sw.fetched).toEqual([])
  }
})

test("a service worker that just started keeps the relay when the first thing it hears is a new preview", async () => {
  const sw = worker("relay")
  sw.register()
  for (let i = 0; i < 100 && sw.saved.length === 0; i++) await Promise.resolve()
  expect(await sw.saved[0]?.json()).toMatchObject({ mode: "relay", grants: { ["g".repeat(32)]: 5173 } })
  expect((await sw.ask().answer)?.status).toBe(503)
})

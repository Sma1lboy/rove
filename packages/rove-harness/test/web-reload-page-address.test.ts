import { afterEach, expect, test } from "vitest"

const PAGE = "https://relay.test/c/abc/?task=t1"
const throughRelay: string[] = []
Reflect.set(globalThis, "__roveRelay", {
  fetch: async (path: string) => {
    throughRelay.push(path)
    throw new Error("the computer is away")
  },
})
const { relayed } = await import("rove-web/src/relay/relay-transport.ts")
const { browserDeps, pageAnswers, reloadOnStaleChunk } = await import("rove-web/src/desktop/version-reload.ts")
Reflect.deleteProperty(globalThis, "__roveRelay")

const realFetch = globalThis.fetch
const realWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
afterEach(() => {
  globalThis.fetch = realFetch
  if (realWindow) Object.defineProperty(globalThis, "window", realWindow)
  else Reflect.deleteProperty(globalThis, "window")
})

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Answer = number | "offline" | "hangs"

function page(answers: Answer[]) {
  const asked: string[] = []
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const answer = answers[Math.min(asked.length, answers.length - 1)]
    asked.push(`${url} ${init.cache}`)
    if (answer === "offline") throw new TypeError("Failed to fetch")
    if (answer === "hangs")
      return new Promise((_, no) => init.signal?.addEventListener("abort", () => no(init.signal?.reason)))
    return new Response("", { status: answer })
  }) as unknown as typeof fetch
  let reloads = 0
  const location = { href: PAGE, reload: () => reloads++ }
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location } })
  return { asked, reloads: () => reloads }
}

const missChunk = (deps = browserDeps()) => {
  const target = new EventTarget()
  reloadOnStaleChunk(target, deps, () => 100_000, 1)
  target.dispatchEvent(new Event("vite:preloadError", { cancelable: true }))
}

test("over a relay the page's own address is asked, not the computer behind it", async () => {
  expect(relayed).toBe(true)
  const { asked, reloads } = page([200])
  missChunk()
  await sleep(20)
  expect(reloads()).toBe(1)
  expect(asked).toEqual([`${PAGE} no-store`])
  expect(throughRelay).toEqual([])
})

test("a page that answers 401 or 404 can be reloaded", async () => {
  for (const status of [401, 404]) {
    const { reloads } = page([status])
    missChunk()
    await sleep(20)
    expect(reloads(), String(status)).toBe(1)
  }
})

test("a page that is away is not reloaded until it answers, then once", async () => {
  const { asked, reloads } = page(["offline", 502, "offline", 200])
  missChunk()
  await sleep(50)
  expect(asked).toHaveLength(4)
  expect(reloads()).toBe(1)
})

test("a request that hangs is given up and asked again", async () => {
  const { asked, reloads } = page(["hangs", 200])
  missChunk({ ...browserDeps(), reachable: () => pageAnswers(PAGE, 5) })
  await sleep(100)
  expect(asked).toHaveLength(2)
  expect(reloads()).toBe(1)
})

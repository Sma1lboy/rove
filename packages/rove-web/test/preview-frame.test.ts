import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { FRAME_CSP } from "rove-bridge/web-static"

const SOURCE = readFileSync(join(import.meta.dir, "../public/preview-frame.js"), "utf8")
const ORIGIN = "https://rove.example.com"

function worker() {
  const listeners = new Map<string, (event: unknown) => void>()
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
  }
  new Function("self", SOURCE)(self)
  return {
    pass: (url: string) => listeners.get("message")?.({ data: { type: "rove.passFrame", url }, ports: [] }),
    ask(path: string, given: object = {}, clientId = "") {
      let answer: Promise<Response> | undefined
      const request = { url: ORIGIN + path, method: "GET", mode: "navigate", destination: "iframe", ...given }
      const respondWith = (response: Promise<Response>) => {
        answer = response
      }
      listeners.get("fetch")?.({ request, clientId, respondWith })
      return answer
    },
  }
}

test("a frame whose page is not known never gets Rove's page", async () => {
  const text = await (await worker().ask("/next"))?.text()
  expect(text).toContain("location.replace(to)")
})

test("everything else is left to the browser", () => {
  const sw = worker()
  expect(sw.ask("/next", {}, "known")).toBeUndefined()
  expect(sw.ask("/", { destination: "document" })).toBeUndefined()
  expect(sw.ask("/a.png", { mode: "no-cors", destination: "image" })).toBeUndefined()
  expect(sw.ask(`/__port/${"g".repeat(32)}/next`)).toBeUndefined()
})

test("a frame of Rove's own is let through once", () => {
  const sw = worker()
  sw.pass(`${ORIGIN}/#token`)
  expect(sw.ask("/")).toBeUndefined()
  expect(sw.ask("/")).toBeDefined()
})

test("what a form sends cannot end the script it is handed over in", async () => {
  const body = new URLSearchParams({ note: "</script><script>alert(1)</script>" })
  const request = new Request(`${ORIGIN}/save`, { method: "POST", body })
  const given = { method: "POST", headers: request.headers, formData: () => request.formData() }
  const text = (await (await worker().ask("/save", given))?.text()) ?? ""
  expect(text.match(/<\/script>/g)).toHaveLength(1)
  expect(text).toContain("alert(1)")
})

test("every frame the bridge serves sandboxed goes straight to the bridge", () => {
  for (const path of Object.keys(FRAME_CSP)) expect(worker().ask(path)).toBeUndefined()
})

test("the frame a recording plays in over the relay is left to the recording worker", () => {
  expect(worker().ask("/relay-media/frame")).toBeUndefined()
})

async function page(given: { frameElement?: () => unknown; ready?: Promise<unknown> }) {
  const html = (await (await worker().ask("/next"))?.text()) ?? ""
  const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? ""
  const seen = { text: "", reloads: 0 }
  const stored = new Map<string, string>()
  const timers: Array<() => void> = []
  const win = {
    parent: {},
    get frameElement() {
      return given.frameElement?.() ?? null
    },
  }
  const body = {
    set textContent(text: string) {
      seen.text = text
    },
  }
  const location = { href: `${ORIGIN}/next`, origin: ORIGIN, reload: () => void seen.reloads++ }
  const sessionStorage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  }
  const load = async () => {
    new Function("window", "document", "location", "navigator", "sessionStorage", "setTimeout", "clearTimeout", script)(
      win,
      { body },
      location,
      { serviceWorker: { ready: given.ready } },
      sessionStorage,
      (fn: () => void) => timers.push(fn),
      (n: number) => {
        timers[n - 1] = () => {}
      },
    )
    await new Promise((done) => setImmediate(done))
  }
  const wait = () => {
    for (const fn of timers.splice(0)) fn()
  }
  return { seen, load, wait }
}

test("a frame that fails to find its preview says so instead of staying blank", async () => {
  const { seen, load } = await page({
    frameElement: () => {
      throw new Error("denied")
    },
  })
  await load()
  expect(seen).toEqual({ text: expect.stringContaining("could not open this page"), reloads: 0 })
})

test("a frame says so when the service worker never becomes ready", async () => {
  const { seen, load, wait } = await page({ ready: new Promise(() => {}) })
  await load()
  expect(seen.text).toBe("")
  wait()
  expect(seen).toEqual({ text: expect.stringContaining("could not open this page"), reloads: 0 })
})

test("a frame that keeps coming back stops reloading and says so", async () => {
  const active = { postMessage: (_: unknown, [port]: MessagePort[]) => port?.postMessage(true) }
  const { seen, load } = await page({ ready: Promise.resolve({ active }) })
  for (let i = 0; i < 6; i++) {
    await load()
    for (let n = 0; n < 50 && seen.reloads <= i && !seen.text; n++) await new Promise((done) => setImmediate(done))
  }
  expect(seen).toEqual({ text: expect.stringContaining("could not open this page"), reloads: 3 })
})

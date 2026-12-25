import { expect, test } from "bun:test"
import { PREVIEW_PASS_SCRIPT, reopenScript } from "@sma1lboy/rove-core/lib/pure/preview/preview-pass.ts"
import { entryPage } from "../src/transport/preview/preview-page.ts"

const drop = (serviceWorker: unknown): Promise<string> =>
  new Function(
    "navigator",
    "setTimeout",
    `${PREVIEW_PASS_SCRIPT}return dropWorkers().then(function(){return "opens"})`,
  )({ serviceWorker }, (done: () => void) => queueMicrotask(() => queueMicrotask(done)))

test("a preview drops the workers left at its address", async () => {
  const gone: string[] = []
  const left = (name: string) => ({ unregister: async () => gone.push(name) })
  await drop({ getRegistrations: () => [left("a"), left("b")] })
  expect(gone).toEqual(["a", "b"])
})

test("a preview opens when workers are missing, refuse to go or never answer", async () => {
  const refuses = { unregister: () => Promise.reject(new Error("no")) }
  for (const workers of [
    undefined,
    { getRegistrations: () => Promise.reject(new Error("no")) },
    { getRegistrations: async () => [refuses] },
    { getRegistrations: () => new Promise(() => {}) },
  ])
    expect(await drop(workers)).toBe("opens")
})

test("a page its worker kept drops that worker only when its pass is gone, and is given one otherwise", async () => {
  const reopen = async (status: number | null) => {
    const did: string[] = []
    const fetch = async (path: string, init: { body?: string }) => {
      if (path === "/__rove/open") did.push(`pass ${init.body}`)
      else if (status === null) throw new Error("offline")
      return { status }
    }
    const workers = { getRegistrations: async () => [{ unregister: async () => did.push("unregister") }] }
    new Function("navigator", "fetch", "location", reopenScript("T1"))({ serviceWorker: workers }, fetch, {
      reload: () => did.push("reload"),
    })
    for (let i = 0; i < 50; i++) await Promise.resolve()
    return did
  }
  expect(await reopen(401)).toEqual(["unregister", "reload"])
  for (const status of [204, 200, 403, 502, null]) expect(await reopen(status)).toEqual(["pass T1"])
})

test("the page that opens a preview always goes on at the preview's own address", async () => {
  const own = "https://preview-5173.example.com"
  const html = await entryPage(new Request(own), ["https://rove.example.com"]).text()
  const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] as string
  const goesTo = async (at: string) => {
    const went: string[] = []
    const { origin, pathname, search, hash } = new URL(at)
    const location = { origin, pathname, search, hash, replace: (to: string) => went.push(to) }
    new Function("location", "document", "fetch", script)(location, { referrer: "" }, async () => ({ status: 204 }))
    for (let i = 0; i < 50; i++) await Promise.resolve()
    return went
  }
  expect(await goesTo(`${own}/holder?x=1#top`)).toEqual([`${own}/__rove/to#/holder?x=1#top`])
  expect(await goesTo(`${own}/__rove/to#/holder?x=1#top`)).toEqual([`${own}/holder?x=1#top`])
  expect(await goesTo(`${own}/__rove/to#//elsewhere.example`)).toEqual([`${own}/`])
})

import { expect, test } from "bun:test"
import { PREVIEW_PASS_SCRIPT, reopenScript } from "@sma1lboy/rove-core/lib/pure/preview/preview-pass.ts"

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

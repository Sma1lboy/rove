import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DeliveriesStore } from "@sma1lboy/rove-daemon/daemon/stores/deliveries-store.ts"
import { PagesStore } from "@sma1lboy/rove-daemon/daemon/stores/pages.ts"
import { PendingStartsStore } from "@sma1lboy/rove-daemon/daemon/stores/pending-starts-store.ts"
import { afterEach, describe, expect, it } from "vitest"

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const pending = async (path: string) => {
  const store = new PendingStartsStore(path)
  await store.init()
  await store.add({
    at: "2026-12-26T08:00:00Z",
    prompt: "p",
    title: "t",
    repo: "/r",
    create: { via: "add", params: {} },
  })
}
const deliveries = async (path: string) => {
  const store = new DeliveriesStore(path)
  await store.init()
  await store.arm({ taskId: "t", tabId: "tab-1", source: "send", promptHead: "x" })
}
const pages = async (path: string) => {
  const file = `${path}.html`
  writeFileSync(file, "<h1>hi</h1>")
  const store = new PagesStore(path, async (url) => Response.json({ id: "abc", url }))
  await store.init()
  await store.publish({ server: "https://p.example", token: "tok" }, { taskId: "t", tabId: null, file })
}

describe.each([
  ["pending starts", pending],
  ["deliveries", deliveries],
  ["pages", pages],
])("%s", (_name, startAndWrite) => {
  it.each(["{ cut off", '{"other":1}', "null"])("keeps an unreadable file (%s) beside the new one", async (text) => {
    const dir = mkdtempSync(join(tmpdir(), "rove-unreadable-"))
    dirs.push(dir)
    const path = join(dir, "store.json")
    writeFileSync(path, text)
    await startAndWrite(path)
    const kept = readdirSync(dir).filter((name) => name.startsWith("store.json.corrupt-"))
    expect(kept.map((name) => readFileSync(join(dir, name), "utf8"))).toEqual([text])
    expect(readFileSync(path, "utf8")).not.toBe(text)
  })
})

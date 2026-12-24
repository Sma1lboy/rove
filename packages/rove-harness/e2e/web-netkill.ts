import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type BrowserContext, webkit } from "@playwright/test"

const server = Bun.serve({ port: 0, fetch: () => new Response("<p>x</p>", { headers: { "content-type": "text/html" } }) })
const url = `http://localhost:${server.port}/`
const TEXT = 4_500_000

const write = (chars: number) => new Promise<string>((done, fail) => {
  const open = indexedDB.open("drafts", 1)
  open.onupgradeneeded = () => open.result.createObjectStore("s")
  open.onerror = () => fail(open.error)
  open.onsuccess = () => {
    const tx = open.result.transaction("s", "readwrite")
    tx.objectStore("s").put(`typed ${"第".repeat(chars)}`, "k")
    tx.oncomplete = () => { localStorage.setItem("k", "typed"); done("stored") }
    tx.onabort = () => fail(tx.error)
  }
})
const read = () => new Promise<string>((done) => {
  const open = indexedDB.open("drafts")
  open.onerror = () => done(`cannot open: ${open.error}`)
  open.onsuccess = () => {
    const db = open.result
    const small = `localStorage ${JSON.stringify(localStorage.getItem("k"))}`
    if (!db.objectStoreNames.contains("s")) return done(`IndexedDB empty, ${small}`)
    const got = db.transaction("s").objectStore("s").get("k")
    got.onsuccess = () => done(`IndexedDB ${typeof got.result === "string" ? `${got.result.slice(0, 6)}… ${got.result.length} chars` : "nothing"}, ${small}`)
    got.onerror = () => done(`cannot read: ${got.error}`)
  }
})
const pids = () => Bun.spawnSync(["pgrep", "-f", "WPENetworkProcess"]).stdout.toString().trim().split("\n").join(" ")

async function go(name: string, context: BrowserContext, kill: boolean, again?: () => Promise<BrowserContext>): Promise<void> {
  const one = await context.newPage()
  await one.goto(url)
  console.log(`${name}: ${await one.evaluate(write, TEXT)}, network process ${pids()}`)
  await Bun.sleep(5000)
  await one.close()
  if (kill) Bun.spawnSync(["pkill", "-9", "-f", "WPENetworkProcess"])
  await Bun.sleep(1500)
  const next = again ? await again() : context
  const two = await next.newPage()
  await two.goto(url)
  console.log(`RESULT ${name}, ${kill ? "network process killed" : "nothing killed"}: ${await Promise.race([two.evaluate(read), Bun.sleep(20_000).then(() => "no answer in 20 s")])}, network process ${pids()}`)
  await next.close().catch(() => {})
}
const browser = await webkit.launch()
for (const kill of [false, true, true]) await go("one-off data, as the walks use", await browser.newContext(), kill).catch((err) => console.log(`BROKEN ${String(err).split("\n")[0]}`))
await browser.close().catch(() => {})
for (const kill of [false, true, true]) {
  const dir = await mkdtemp(join(tmpdir(), "netkill-"))
  await go("data kept on disk, as a user's browser", await webkit.launchPersistentContext(dir), kill, async () => webkit.launchPersistentContext(dir)).catch((err) => console.log(`BROKEN ${String(err).split("\n")[0]}`))
}
process.exit(0)

import { chromium } from "playwright-core"
import { atMost, launch } from "./app.ts"
import { type Backend } from "./backend.ts"
import type { Report } from "./report.ts"
import { clear, newRoot } from "./roots.ts"

const HELPERS = `
  const answer = (r) => new Promise((done, fail) => { r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error) })
  const finished = (tx) => new Promise((done, fail) => { tx.oncomplete = done; tx.onabort = () => fail(tx.error) })
  const open = () => new Promise((done, fail) => {
    const r = indexedDB.open("check", 1)
    r.onupgradeneeded = () => { r.result.createObjectStore("in", { keyPath: "id" }); r.result.createObjectStore("out") }
    r.onsuccess = () => done(r.result)
    r.onerror = () => fail(r.error)
  })
  const rows = async (db, name) => {
    const store = db.transaction(name).objectStore(name)
    const [keys, values] = [await answer(store.getAllKeys()), await answer(store.getAll())]
    return JSON.stringify(keys.map((key, i) => [key, values[i]]), (_, x) => x instanceof Uint8Array ? "u8:" + x.length + ":" + x[x.length - 1] : x)
  }`

const WRITE = `(async () => {${HELPERS}
  const db = await open()
  let tx = db.transaction(["in", "out"], "readwrite")
  for (const id of ["a", "a#0", "a#1", "b"]) tx.objectStore("in").put({ id, bytes: new Uint8Array([1, 2, id.length]) })
  for (let i = 0; i < 4; i++) tx.objectStore("out").put("text " + i, ["slot", i])
  await finished(tx)
  tx = db.transaction(["in", "out"], "readwrite")
  tx.objectStore("in").delete("a")
  tx.objectStore("in").delete(IDBKeyRange.bound("a#", "a#\\uffff"))
  tx.objectStore("out").delete(IDBKeyRange.bound(["slot"], ["slot", 1]))
  const cursor = tx.objectStore("out").openCursor()
  cursor.onsuccess = () => { if (cursor.result?.key[1] === 2) cursor.result.delete(); cursor.result?.continue() }
  await finished(tx)
  tx = db.transaction("out", "readwrite")
  tx.objectStore("out").put("thrown away", ["slot", 9])
  tx.abort()
  const cache = await caches.open("check.v1")
  await cache.put("/.archived/k", new Response(JSON.stringify([{ id: "one" }]), { headers: { "x-a": "b" } }))
  await (await caches.open("gone")).put("/x", new Response("x"))
  await caches.delete("gone")
  return [await rows(db, "in"), await rows(db, "out")]
})()`

const READ = `(async () => {${HELPERS}
  const db = await open()
  const cache = await caches.open("check.v1")
  const hit = await cache.match("/.archived/k")
  return [await rows(db, "in"), await rows(db, "out"), JSON.stringify(await hit?.json()), hit?.headers.get("x-a"),
    String((await cache.keys()).length), String(!!(await (await caches.open("gone")).match("/x")))]
})()`

const BIG = `(async () => {${HELPERS}
  const db = await open()
  const bytes = new Uint8Array(1 << 20).fill(7)
  const text = "x".repeat(1 << 20)
  const took = [[], [], []]
  const time = (i, run) => { const from = performance.now(); run(); took[i].push(performance.now() - from) }
  for (let i = 0; i < 5; i++) {
    const tx = db.transaction(["in", "out"], "readwrite")
    time(0, () => tx.objectStore("in").put({ id: "big", bytes }))
    time(1, () => tx.objectStore("out").put(text, ["big", 0]))
    let done
    tx.addEventListener("complete", () => done = performance.now())
    const sent = finished(tx)
    await sent
    took[2].push(performance.now() - done)
  }
  const tx = db.transaction(["in", "out"], "readwrite")
  tx.objectStore("in").delete("big")
  tx.objectStore("out").delete(["big", 0])
  await finished(tx)
  return took.map((all) => all.sort((a, b) => a - b)[2])
})()`

async function inChromium(url: string) {
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  try {
    const page = await browser.newPage()
    await page.goto(url)
    const written = (await page.evaluate(WRITE)) as string[]
    await page.reload()
    return [written, (await page.evaluate(READ)) as string[]]
  } finally {
    await atMost(5000, browser.close())
  }
}

export async function checkStorage(report: Report, backend: Backend) {
  const root = newRoot("storage")
  const env = { ROVE_MYGO_URL: backend.url, ROVE_MYGO_STORE: `${root}/storage.json` }
  try {
    const [written, read] = await inChromium(backend.url)
    let app = await launch(env)
    const ours = (await app.ev(WRITE)) as string[]
    const took = (await app.ev(BIG)) as number[]
    await app.ev("new Promise((done) => setTimeout(done, 300))")
    await app.close()
    app = await launch(env)
    const again = (await app.ev(READ)) as string[]
    await app.close()
    const same = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b)
    report.add("storage as in Chromium", same(written!, ours), same(written!, ours) ? "" : `${written} / ${ours}`)
    report.add("storage after a restart", same(read!, again), same(read!, again) ? "" : `${read} / ${again}`)
    report.add(
      "storage holds the script thread under 4 ms for 1 MB",
      Math.max(...took) < 4,
      `bytes ${took[0]!.toFixed(1)}, text ${took[1]!.toFixed(1)}, after commit ${took[2]!.toFixed(1)} ms (medians of 5)`,
    )
  } finally {
    clear(root)
  }
}

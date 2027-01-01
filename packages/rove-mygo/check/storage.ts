import { existsSync, readdirSync } from "node:fs"
import { chromium } from "playwright-core"
import { atMost, launch, sleep } from "./app.ts"
import { type Backend } from "./backend.ts"
import type { Report } from "./report.ts"
import { clear, newRoot } from "./roots.ts"

// Times are measured on our own Mac only.
const SHARED = !!process.env.GITHUB_ACTIONS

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

const EVERY = `
  let upgrades = 0
  const db = (name, version, upgrade) => new Promise((done, fail) => {
    const r = indexedDB.open(name, version)
    r.onupgradeneeded = () => { upgrades++; upgrade(r.result) }
    r.onsuccess = () => done(r.result)
    r.onerror = () => fail(r.error)
  })
  const attachments = () => db("rove-attachments", 1, (d) => { if (!d.objectStoreNames.contains("pending-files")) d.createObjectStore("pending-files", { keyPath: "id" }) })
  const drafts = () => db("rove.web.longDrafts", 1, (d) => { for (const s of ["heads", "parts", "marks"]) d.createObjectStore(s) })
  const kinds = () => db("kinds", 3, (d) => d.createObjectStore("rows", { autoIncrement: true }).createIndex("tag", "tag"))
  const one = (d, store, key) => answer(d.transaction(store).objectStore(store).get(key))
  const put = async (d, store, value, key) => { const tx = d.transaction(store, "readwrite"); tx.objectStore(store).put(value, key); await finished(tx) }
  const big = (n) => new Uint8Array(200000).fill(n)
  const seen = (b) => b && b.length + ":" + b[0]
  const cloned = () => {
    const loop = { map: new Map([["a", new Set([1])]]) }
    loop.self = loop
    const copy = structuredClone(loop)
    const thrown = [() => {}, Symbol(), new WeakMap(), Promise.resolve()].map((x) => { try { structuredClone({ x }); return "copied" } catch (e) { return e.name } })
    return [copy !== loop && copy.self === copy && copy.map.get("a").has(1), ...thrown].join()
  }`

const AGAIN = `(async () => {${HELPERS}${EVERY}
  const a = await attachments(), d = await drafts(), k = await kinds()
  const chunk = await one(a, "pending-files", "f#0")
  const row = await one(k, "rows", 1)
  const gone = await new Promise((done) => { let made = false; const r = indexedDB.open("doomed", 1); r.onupgradeneeded = () => { made = true; r.result.createObjectStore("x") }; r.onsuccess = () => { r.result.close(); indexedDB.deleteDatabase("doomed").onsuccess = () => done(made) } })
  return [upgrades, seen(chunk?.bytes), seen((await one(a, "pending-files", "over"))?.bytes), await one(a, "pending-files", "dropped") === undefined,
    await one(d, "heads", ["s", 1]), await one(d, "parts", ["s", 1, 0]), await one(d, "marks", "s").then((m) => m.seen),
    row.map.get("a"), row.set.has(2), row.when.getTime(), seen(row.raw && new Uint8Array(row.raw)), (await answer(k.transaction("rows").objectStore("rows").index("tag").get("t")))?.tag,
    gone].map(String)
})()`

const FILL = `(async () => {${HELPERS}${EVERY}
  const a = await attachments(), d = await drafts(), k = await kinds()
  await put(a, "pending-files", { id: "f#0", bytes: big(3) })
  await put(a, "pending-files", { id: "over", bytes: big(4) })
  await put(a, "pending-files", { id: "over", bytes: big(5) })
  await put(a, "pending-files", { id: "dropped", bytes: big(6) })
  const tx = a.transaction("pending-files", "readwrite")
  tx.objectStore("pending-files").delete("dropped")
  await finished(tx)
  await put(d, "heads", "head", ["s", 1])
  await put(d, "parts", "part", ["s", 1, 0])
  await put(d, "marks", { seen: 7 }, "s")
  await put(k, "rows", { tag: "t", map: new Map([["a", 1]]), set: new Set([2]), when: new Date(5), raw: new Uint8Array(70000).fill(9).buffer }, undefined)
  const doomed = await db("doomed", 1, (x) => x.createObjectStore("x"))
  await put(doomed, "x", "y", "z")
  doomed.close()
  await answer(indexedDB.deleteDatabase("doomed"))
  const before = await one(a, "pending-files", "f#0")
  return [seen(before.bytes), cloned()]
})()`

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
    let done
    tx.addEventListener("complete", () => done = performance.now())
    time(0, () => tx.objectStore("in").put({ id: "big", bytes }))
    time(1, () => tx.objectStore("out").put(text, ["big", 0]))
    await finished(tx)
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
    const filled = (await page.evaluate(FILL)) as string[]
    await page.reload()
    return [written, (await page.evaluate(READ)) as string[], filled, (await page.evaluate(AGAIN)) as string[]]
  } finally {
    await atMost(5000, browser.close())
  }
}

export async function checkStorage(report: Report, backend: Backend) {
  const root = newRoot("storage")
  const env = { ROVE_MYGO_URL: backend.url, ROVE_MYGO_STORE: `${root}/storage.json` }
  try {
    const [written, read, filled, later] = await inChromium(backend.url)
    let app = await launch(env)
    const ours = (await app.ev(WRITE)) as string[]
    const took = (await app.ev(BIG)) as number[]
    const ourFill = (await app.ev(FILL)) as string[]
    await app.ev("new Promise((done) => setTimeout(done, 300))")
    await app.close()
    const torn = [`${root}/idb/blobs/torn~`, `${root}/idb/a/b/torn~`, `${root}/idb/blobs/orphan`]
    for (const file of torn) await Bun.write(file, "x")
    app = await launch(env)
    const again = (await app.ev(READ)) as string[]
    const ourLater = (await app.ev(AGAIN)) as string[]
    const left = torn.filter((file) => existsSync(file))
    const blobs = readdirSync(`${root}/idb/blobs`).length
    app.ev(`(async () => { const d = await new Promise((done) => { const r = indexedDB.open("kinds", 3); r.onsuccess = () => done(r.result) })
      for (let i = 0; ; i++) await new Promise((done) => { const tx = d.transaction("rows", "readwrite"); tx.objectStore("rows").put({ tag: "x", bytes: new Uint8Array(1 << 20) }, 1000 + i % 20); tx.oncomplete = done }) })()`).catch(() => {})
    await sleep(700)
    process.kill(app.pid, "SIGKILL")
    await app.exited
    app = await launch(env)
    const survived = (await app.ev(AGAIN)) as string[]
    const tornAfter = readdirSync(`${root}/idb`, { recursive: true }).filter((file) => String(file).endsWith("~"))
    await app.close()
    const same = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b)
    report.add("storage as in Chromium", same(written!, ours), same(written!, ours) ? "" : `${written} / ${ours}`)
    report.add("storage after a restart", same(read!, again), same(read!, again) ? "" : `${read} / ${again}`)
    report.add("storage databases and clones as in Chromium", same(filled!, ourFill), `${ourFill}`)
    report.add("storage every database opens again with its data", same(later!, ourLater), same(later!, ourLater) ? "" : `${later} / ${ourLater}`)
    report.add("storage torn and orphaned files are cleared", !left.length, `${left.join()} ${blobs} blobs`)
    report.add("storage survives being killed mid-write", same(later!, survived) && !tornAfter.length, same(later!, survived) ? `${tornAfter}` : `${survived}`)
    report.add(
      "storage holds the script thread under 4 ms for 1 MB",
      Math.max(...took) < 4 || SHARED,
      `${SHARED ? "not judged on GitHub's machines; " : ""}bytes ${took[0]!.toFixed(1)}, text ${took[1]!.toFixed(1)}, after commit ${took[2]!.toFixed(1)} ms (medians of 5)`,
    )
  } finally {
    clear(root)
  }
}

const page = `<!doctype html><meta name=viewport content="width=device-width"><p>x<script>
const say = (what, got) => fetch("/say", { method: "POST", body: what + " " + JSON.stringify(got) })
const db = () => new Promise((ok, no) => { const r = indexedDB.open("d", 1); r.onupgradeneeded = () => r.result.createObjectStore("s"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
const done = (tx) => new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => no(tx.error) })
const get = (d, k) => new Promise((ok) => { const r = d.transaction("s").objectStore("s").get(k); r.onsuccess = () => ok(r.result) })
const fits = (s) => { try { localStorage.setItem("k", s); return true } catch { return false } }
const most = (make) => { let a = 0, b = 12e6; while (b - a > 20000) { const m = (a + b) >> 1; localStorage.removeItem("k"); if (fits(make(m))) a = m; else b = m } localStorage.removeItem("k"); return a }
const wide = (n) => "城" + "a".repeat(n)
;(async () => {
  const d = await db()
  const round = Number(sessionStorage.getItem("round") ?? 0)
  if (round === 0) {
    localStorage.clear()
    await say("agent", navigator.userAgent)
    await say("room", { ascii: most((n) => "a".repeat(n)), wide: most((n) => "城".repeat(n)), oneWide: most(wide) })
    const ms = {}
    for (const n of [1000, 4e6, 25e6]) { const s = wide(n), t = performance.now(); const tx = d.transaction("s", "readwrite"); tx.objectStore("s").put(s, "t"); await done(tx); ms[n] = Math.round(performance.now() - t) }
    await say("idb ms", ms)
  } else {
    await say("round " + round, { marks: localStorage.getItem("marks"), small: (await get(d, "small" + round)) !== undefined, big: (await get(d, "big" + round)) !== undefined })
  }
  if (round === 6) return void (await say("end", 0))
  localStorage.setItem("marks", "")
  const mark = (w) => localStorage.setItem("marks", localStorage.getItem("marks") + w + " ")
  const big = wide(4e6)
  const next = round + 1
  addEventListener("beforeunload", (e) => { mark("beforeunload"); e.preventDefault() })
  addEventListener("pagehide", () => {
    mark("pagehide")
    const put = (k, v) => { const tx = d.transaction("s", "readwrite", { durability: "relaxed" }); tx.objectStore("s").put(v, k + next); tx.commit?.() }
    put("small", "x"); put("big", big)
  })
  sessionStorage.setItem("round", next)
  setTimeout(() => location.reload(), 500)
})().catch((e) => say("error", String(e)))
</script>`
let end: () => void = () => {}
const ended = new Promise<void>((ok) => { end = ok })
Bun.serve({ port: 8099, async fetch(req) {
  if (req.method === "POST") { const s = await req.text(); console.log("SAFARI", process.argv[2], s); if (s.startsWith("end")) end(); return new Response("ok") }
  return new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } })
} })
const open = process.argv[2] === "iphone" ? ["xcrun", "simctl", "openurl", "booted", "http://localhost:8099/"] : ["open", "-a", "Safari", "http://localhost:8099/"]
for (let i = 0; i < 5; i++) { const r = Bun.spawnSync(open); if (r.exitCode === 0) break; console.log(r.stderr.toString()); await Bun.sleep(10_000) }
await Promise.race([ended, Bun.sleep(150_000)])
process.exit(0)

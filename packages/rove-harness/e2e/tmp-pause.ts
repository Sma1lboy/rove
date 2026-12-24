const page = `<!doctype html><meta charset=utf-8><p>x<script>
const say = (what, got) => fetch("/say", { method: "POST", body: what + " " + JSON.stringify(got) })
const db = () => new Promise((ok, no) => { const r = indexedDB.open("p", 1); r.onupgradeneeded = () => r.result.createObjectStore("s"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
const line = "第 000000 行 城市里的人们写了很多字，这一行也不短\\n"
const text = (chars) => { const s = line.repeat(Math.ceil(chars / line.length)).slice(0, chars); s.charCodeAt(5); return s }
const PART = 1 << 20
const put = (d, id, s, part, now) => new Promise((ok, no) => {
  const tx = d.transaction("s", "readwrite"); const st = tx.objectStore("s"); let sync = 0, at = 0, i = 0
  tx.oncomplete = () => ok(sync); tx.onabort = () => no(tx.error)
  const next = () => { do { const t = performance.now(); const r = st.put(part ? s.slice(at, at + part) : s, id + ":" + i++); at += part || s.length; if (at < s.length && !now) r.onsuccess = next; sync = Math.max(sync, performance.now() - t) } while (now && at < s.length); if (at >= s.length) tx.commit?.() }
  next()
})
const gaps = async (run) => {
  let most = 0, last = performance.now(), on = true
  const c = new MessageChannel(); c.port1.onmessage = () => { const n = performance.now(); most = Math.max(most, n - last); last = n; if (on) c.port2.postMessage(0) }; c.port2.postMessage(0)
  await new Promise((r) => setTimeout(r, 100)); most = 0
  const t = performance.now(); const sync = await run(); const all = performance.now() - t; await new Promise((r) => setTimeout(r, 50)); on = false
  return [Math.round(sync), Math.round(most), Math.round(all)]
}
;(async () => {
  const d = await db()
  const round = Number(sessionStorage.getItem("r") ?? 0)
  if (round === 0) {
    for (const [name, chars] of [["10MB", 3.4e6], ["4Mchars", 4e6], ["50MB", 17e6], ["25Mchars", 25e6]]) {
      const got = { idle: (await gaps(async () => { await new Promise((r) => setTimeout(r, 300)); return 0 }))[1], whole: [], parts: [] }
      for (let i = 0; i < 4; i++) { const s = text(chars + i); got.whole.push(await gaps(() => put(d, "w", s, 0))); got.parts.push(await gaps(() => put(d, "a", s, PART))) }
      await say("pause " + name + " [longest call, longest gap, total] ms", got)
    }
  } else {
    const has = await new Promise((ok) => { const r = d.transaction("s").objectStore("s").getKey("leave" + round + ":16"); r.onsuccess = () => ok(r.result !== undefined) })
    await say("leave " + round, { all17partsThere: has, tookMs: sessionStorage.getItem("ms") })
  }
  if (round === 6) return void (await say("end", 0))
  const next = round + 1, s = text(17e6)
  addEventListener("pagehide", () => { const t = performance.now(); put(d, "leave" + next, s, PART, true); sessionStorage.setItem("ms", Math.round(performance.now() - t)) })
  sessionStorage.setItem("r", next)
  setTimeout(() => location.reload(), 300)
})().catch((e) => say("error", String(e)))
</script>`
let end: () => void = () => {}
const ended = new Promise<void>((ok) => { end = ok })
Bun.serve({ port: 8098, async fetch(req) {
  if (req.method === "POST") { const s = await req.text(); console.log("PAUSE", process.argv[2], s); if (s.startsWith("end")) end(); return new Response("ok") }
  return new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } })
} })
if (process.argv[2] === "iphone") {
  for (let i = 0; i < 5; i++) { if (Bun.spawnSync(["xcrun", "simctl", "openurl", "booted", "http://localhost:8098/"]).exitCode === 0) break; await Bun.sleep(10_000) }
} else {
  const { chromium } = await import("@playwright/test")
  const context = await (await chromium.launch()).newContext()
  const tab = await context.newPage()
  await (await context.newCDPSession(tab)).send("Emulation.setCPUThrottlingRate", { rate: 4 })
  await tab.goto("http://localhost:8098/")
}
await Promise.race([ended, Bun.sleep(240_000)])
process.exit(0)

import { chromium, webkit } from "@playwright/test"
const kind = process.argv[2] === "webkit" ? webkit : chromium
const html = `<!doctype html><textarea></textarea><script>
const P = 1 << 20
let db, how, chars, text = "", inside = 0, busy = false
const ready = new Promise((ok) => { const r = indexedDB.open("d", 1); r.onupgradeneeded = () => r.result.createObjectStore("s"); r.onsuccess = () => { db = r.result; ok() } })
const puts = (st, tx, id) => { for (let at = 0; at < text.length; at += P) st.put(text.slice(at, at + P), id + ":" + at); st.put("whole", "done:" + id); tx.commit?.() }
const write = (id) => { const tx = db.transaction("s", "readwrite", { durability: "relaxed" }); puts(tx.objectStore("s"), tx, id) }
const local = () => { try { localStorage.setItem("t", JSON.stringify({ text })); localStorage.removeItem("t") } catch {} }
const early = () => { const tx = db.transaction("s", "readwrite", { durability: "relaxed" }); const st = tx.objectStore("s"); st.get("x").onsuccess = () => puts(st, tx, "early") }
window.arm = async (h, n) => { await ready; how = h; chars = n; text = ("第 000000 行 城市里的人们写了很多字\\n".repeat(Math.ceil(n / 24))).slice(0, n); text.charCodeAt(5)
  addEventListener("beforeunload", (e) => { const t = performance.now(); e.preventDefault()
    if (how === "before") write("before")
    if (how === "timer") setTimeout(() => write("timer"))
    if (how === "timer+local") setTimeout(() => { local(); write("timer") })
    if (how === "early") early()
    inside = performance.now() - t; sessionStorage.setItem("ms", inside.toFixed(1)) })
  addEventListener("pagehide", () => { if (how !== "nothing") { if (how === "timer+local" || how === "hide+local") local(); write("hide") } })
}
window.seen = async () => { await ready; return new Promise((ok) => { const r = db.transaction("s").objectStore("s").getAllKeys(); r.onsuccess = () => ok(r.result.filter((k) => k.startsWith("done:")).map((k) => k.slice(5))) }) }
</script>`
const server = Bun.serve({ port: 0, idleTimeout: 0, async fetch() { await Bun.sleep(8); return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }) } })
const url = `http://127.0.0.1:${server.port}/`
let browser = await kind.launch()
for (const leave of ["reload", "close"])
  for (const how of ["hide", "hide+local", "before", "timer", "timer+local", "early"])
    for (const chars of [1.2e6, 3.6e6, 9e6, 17e6]) {
      const got = { rounds: 0, kept: 0, asked: 0, ms: 0, by: {} as Record<string, number> }
      for (let i = 0; i < 5; i++) {
        try {
          const context = await browser.newContext()
          const page = await context.newPage()
          await page.goto(url)
          await page.locator("textarea").click()
          await page.keyboard.type("x")
          await page.evaluate(([h, n]) => (window as any).arm(h, n), [how, chars] as const)
          await Bun.sleep(100)
          let asked = 0
          page.on("dialog", (d) => { asked = 1; void d.accept().catch(() => {}) })
          let again = page
          if (leave === "reload") await page.reload()
          else { await page.close({ runBeforeUnload: true }); for (let t = 0; t < 100 && !page.isClosed(); t++) await Bun.sleep(50); again = await context.newPage(); await again.goto(url) }
          let seen: string[] = []
          for (let t = 0; t < 15 && !seen.length; t++) { await Bun.sleep(100); seen = await again.evaluate(() => (window as any).seen()) }
          got.rounds++; got.asked += asked; if (seen.length) got.kept++
          for (const s of seen) got.by[s] = (got.by[s] ?? 0) + 1
          got.ms = Math.max(got.ms, Number(await again.evaluate(() => sessionStorage.getItem("ms") ?? 0)))
          await context.close()
        } catch (err) { console.log("  lost a round:", String(err).split("\n")[0]); await browser.close().catch(() => {}); browser = await kind.launch() }
      }
      console.log("LEAVE", kind.name(), leave, how, `${chars / 1e6}M`, JSON.stringify(got))
    }
process.exit(0)

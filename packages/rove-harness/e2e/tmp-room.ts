import { chromium, webkit } from "@playwright/test"
const kind = process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium
const browser = await kind.launch()
const page = await (await browser.newContext()).newPage()
await page.route("**/*", (r) => r.fulfill({ contentType: "text/html", body: "<p>x" }))
await page.goto("http://room.test/")
const got = await page.evaluate(() => {
  const fits = (s: string) => { localStorage.clear(); try { localStorage.setItem("k", s); return localStorage.getItem("k") === s } catch { return false } }
  const most = (make: (n: number) => string) => { let a = 0, b = 12_000_000; while (b - a > 20_000) { const m = (a + b) >> 1; if (fits(make(m))) a = m; else b = m } return a }
  const esc = (s: string) => s.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)
  const narrow = (s: string) => new TextDecoder().decode(new TextEncoder().encode(s))
  const lines = (n: number, w: string) => { const l = `line 000000 ${w} and enough other words to fill it\n`; return l.repeat(Math.ceil(n / l.length)).slice(0, n) }
  const file = JSON.stringify({ text: lines(3_700_000, "城市") })
  const t0 = performance.now(); const e = esc(file); const t1 = performance.now(); const n = narrow(e); const t2 = performance.now()
  return {
    ascii: most((n) => "a".repeat(n)), latin1: most((n) => "é".repeat(n)), wide: most((n) => "城".repeat(n)),
    oneWide: most((n) => "城" + "a".repeat(n)), asciiLines: most((n) => lines(n, "plain")), wideLines: most((n) => lines(n, "城市")),
    file: { chars: file.length, plain: fits(file), escapedChars: e.length, escaped: fits(e), narrowed: fits(n), back: JSON.parse(n).text === JSON.parse(file).text, escMs: t1 - t0, narrowMs: t2 - t1 },
  }
})
console.log("ROOM", kind.name(), JSON.stringify(got))
await browser.close()

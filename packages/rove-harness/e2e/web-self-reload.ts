import { chromium, webkit } from "@playwright/test"
import { until } from "./files/edge-page.ts"

const ENGINE = process.env.ROVE_WALK_BROWSER === "webkit" ? "webkit" : "chromium"
const within = <T,>(work: Promise<T>, ms: number, otherwise: T): Promise<T> => Promise.race([work, Bun.sleep(ms).then(() => otherwise)])
type Way = "location.reload" | "location.replace" | "replace with ?n" | "browser reload"
const js = "text/javascript"

async function one(how: "404" | "drop", touch: "nobody" | "routed", preload: boolean, way: Way): Promise<string> {
  const hits: string[] = []
  let good = false
  const load = preload
    ? "const l=document.createElement('link');l.rel='modulepreload';l.href='/assets/m.js';document.head.append(l);l.onload=l.onerror=go"
    : "go()"
  const html = `<!doctype html><title>wait</title><script type=module>const go=()=>import('/assets/m.js').then((m)=>{document.title='ok'},(e)=>{document.title='failed'});${load}</script>`
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req) {
      const path = new URL(req.url).pathname
      if (path === "/") return new Response(html, { headers: { "Content-Type": "text/html", "Cache-Control": "no-cache" } })
      if (path !== "/assets/m.js") return new Response("", { status: 404 })
      hits.push(good || touch === "routed" ? "200" : how)
      if (good || touch === "routed") return new Response("export const x = 1", { headers: { "Content-Type": js, "Cache-Control": "public, max-age=31536000, immutable" } })
      if (how === "404") return new Response("gone", { status: 404, headers: { "Cache-Control": "no-store" } })
      return new Response("export const", { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } })
    },
  })
  const browser = await (ENGINE === "webkit" ? webkit : chromium).launch()
  try {
    const page = await (await browser.newContext()).newPage()
    if (touch === "routed") await page.route("**/assets/m.js", (r) => (good ? r.continue() : how === "404" ? r.fulfill({ status: 404, body: "" }) : r.abort()))
    const title = async () => {
      await until(async () => /ok|failed/.test(await page.title().catch(() => "")), 6000)
      return page.title()
    }
    await page.goto(`http://127.0.0.1:${server.port}/`)
    const seen = [await title()]
    good = true
    for (let i = 0; i < 3; i++) {
      if (way === "browser reload") await page.reload()
      else {
        const moved = page.waitForEvent("load", { timeout: 6000 }).catch(() => {})
        await page.evaluate((way) => {
          document.title = "leaving"
          setTimeout(() => {
            if (way === "location.reload") location.reload()
            else if (way === "location.replace") location.replace(location.href)
            else location.replace(`${location.pathname}?n=${Math.random()}`)
          }, 0)
        }, way)
        await moved
      }
      seen.push(await title())
    }
    return `${seen.join(" > ")} | server: ${hits.join(" ") || "never asked"}`
  } finally {
    await within(browser.close().catch(() => {}), 8000, undefined)
    server.stop(true)
  }
}

for (const touch of ["nobody", "routed"] as const)
  for (const how of ["404", "drop"] as const)
    for (const preload of [false, true])
      for (const way of ["location.reload", "location.replace", "replace with ?n", "browser reload"] as const)
        console.log(`PLAIN ${ENGINE} ${touch === "routed" ? "intercepted" : "real answer"} ${how}${preload ? " preload" : ""}, ${way}: ${await within(one(how, touch, preload, way).catch((err) => `broke: ${String(err).split("\n")[0]}`), 40_000, "no end in 40 s")}`)
process.exit(0)

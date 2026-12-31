import { type Browser, chromium, webkit } from "@playwright/test"
import { LocalPortProxy } from "../../rove-bridge/src/transport/local-proxy.ts"
import { mediaSite } from "./preview-origin/media-site.ts"
import { done, plan, step } from "./steps.ts"

const failures: string[] = []
const check = (what: string, ok: boolean, detail = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok || !detail ? "" : `: ${detail}`}`)
  if (!ok) failures.push(what)
}

function likeCloudflare(to: number) {
  const seen = new Set<string>()
  return Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: 0,
    async fetch(req) {
      const url = new URL(req.url)
      const headers = new Headers(req.headers)
      headers.set("cf-connecting-ip", "203.0.113.7")
      const range = /^bytes=(\d+)-(\d*)$/.exec(headers.get("range") ?? "")
      const takesWhole = /\.(?:webm|wav)$/.test(url.pathname) && !seen.has(url.pathname)
      if (takesWhole) headers.delete("range")
      const res = await fetch(`http://127.0.0.1:${to}${url.pathname}${url.search}`, { headers, signal: req.signal })
      if (/\b(?:private|no-store)\b/.test(res.headers.get("cache-control") ?? "")) seen.add(url.pathname)
      const size = Number(res.headers.get("content-length"))
      if (!takesWhole || !range || res.status !== 200 || !size) return new Response(await res.arrayBuffer(), res)
      const from = Number(range[1])
      const end = range[2] ? Math.min(size, Number(range[2]) + 1) : size
      const said = new Headers(res.headers)
      said.set("content-range", `bytes ${from}-${end - 1}/${size}`)
      said.set("content-length", String(end - from))
      return new Response((await res.arrayBuffer()).slice(from, end), { status: 206, headers: said })
    },
  })
}

async function walk(browser: Browser, http: "1.0" | "1.1", cloudflare: boolean): Promise<void> {
  const name = `${browser.browserType().name()}, HTTP/${http} server${cloudflare ? "" : ", no Cloudflare"}`
  const site = await mediaSite(http)
  const proxy = new LocalPortProxy({ keepaliveMs: 60_000 })
  const { basePath } = proxy.grant("walk", site.port)
  const bridge = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req) {
      const target = proxy.resolveRequest(req, { allowRefererFallback: true })
      if (target instanceof Response) return target
      return target ? proxy.handleHttp(req, target, { relayed: false }) : new Response(null, { status: 404 })
    },
  })
  const edge = likeCloudflare(bridge.port as number)
  const page = await browser.newPage()
  await page.goto(`http://localhost:${cloudflare ? edge.port : bridge.port}${basePath}`)
  for (const kind of ["video", "audio"] as const) {
    const plays = (at: number) =>
      page.locator(kind).evaluate(async (el, at) => {
        const media = el as HTMLMediaElement
        const state = () => `at ${media.currentTime} of ${media.duration}, ready ${media.readyState}, error ${media.error?.message ?? "none"}`
        media.play().catch(() => {})
        if (at > 0) media.currentTime = at * media.duration
        const from = at * (media.duration || 0)
        for (const end = Date.now() + 8000; Date.now() < end; await new Promise((next) => setTimeout(next, 50))) {
          const past = media.currentTime - from
          if (!media.seeking && Number.isFinite(media.duration) && past > 0.3 && past < 8) return ""
        }
        return state()
      }, at)
    for (const [what, at] of [["plays", 0], ["seeks to the middle", 0.5], ["seeks back", 0.1], ["seeks near the end", 0.8]] as const) {
      const wrong = await plays(at).catch((err) => String(err).split("\n")[0] ?? "failed")
      check(`${name}: ${kind} ${what}`, wrong === "", wrong)
    }
  }
  await page.close()
  edge.stop(true)
  bridge.stop(true)
  site.stop()
}

const browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
plan(3)
for (const [http, cloudflare] of [["1.0", true], ["1.1", true], ["1.1", false]] as const) {
  await walk(browser, http, cloudflare)
  done()
}
await browser.close()
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("preview media: all steps passed")
process.exit(0)

import { resolve } from "node:path"
import { chromium, webkit } from "@playwright/test"
import { bareFrame, checklist, refusesStrangers, relayedFrame } from "./frame-strangers.ts"
import { serveWebFile } from "../../rove-bridge/src/transport/web-static.ts"

const ROOT = resolve(import.meta.dirname, "../../rove-web/public")
const FRAMES_FROM = process.env.ROVE_FRAMES_FROM
const WEBKIT = process.argv.includes("webkit")
const STEP_MS = 8_000
const hits: string[] = []

const HOST = `<!doctype html><meta charset="utf-8"><body><script>
document.cookie = "session=secret; path=/"
localStorage.setItem("token", "secret")
window.said = []
addEventListener("message", (e) => window.said.push(e.data))
window.mount = (html) => new Promise((done, fail) => {
  setTimeout(() => fail(new Error("the widget frame never said it was ready")), 8000)
  const frame = document.createElement("iframe")
  frame.setAttribute("sandbox", "allow-scripts")
  frame.src = "/widget-frame.html"
  frame.id = "w"
  addEventListener("message", function ready(e) {
    if (e.source !== frame.contentWindow || !e.data.ready) return
    removeEventListener("message", ready)
    frame.contentWindow.postMessage({ rove: "widget", html, done: true }, "*")
    done()
  })
  document.getElementById("w")?.remove()
  document.body.append(frame)
})
</script>`

const PROBE = `<rove-value name="out"></rove-value>
<img src="/leak?img" onerror="fetch('/leak?onerror')">
<a href="/leak?a">x</a>
<iframe src="/leak?iframe"></iframe>
<link rel="stylesheet" href="/leak?link">
<meta http-equiv="refresh" content="0;url=/leak?meta">
<form action="/leak?form"><input name="q"></form>
<rove-value onclick="fetch('/leak?handler')" style="background:url(/leak?style)" label="hi"></rove-value>
<script>
const tried = {}
const attempt = (name, fn) => { try { tried[name] = String(fn()) } catch (e) { tried[name] = "threw" } }
attempt("document", () => typeof document)
attempt("parent", () => typeof parent)
attempt("cookie", () => typeof cookieStore)
attempt("storage", () => typeof localStorage)
attempt("import", () => importScripts("/leak?import"))
attempt("xhr", () => { const x = new XMLHttpRequest(); x.open("GET", "/leak?xhr", false); x.send(); return x.status })
attempt("socket", () => new WebSocket("ws://" + location.host + "/leak?ws").readyState)
attempt("worker", () => new Worker("/leak?worker") && "made")
fetch("/leak?fetch").catch(() => {})
rove.compute(() => ({ out: JSON.stringify(tried) }))
</script>`

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    const url = new URL(req.url)
    if (url.pathname === "/leak") {
      hits.push(url.search)
      return new Response("leaked", { headers: { "Access-Control-Allow-Origin": "*" } })
    }
    if (FRAMES_FROM && url.pathname.startsWith("/widget-frame")) return relayedFrame(FRAMES_FROM, url.pathname)
    if (url.pathname === "/host") return new Response(HOST, { headers: { "Content-Type": "text/html" } })
    return bareFrame(url.pathname) ?? (await serveWebFile({ root: ROOT }, req)) ?? new Response("no", { status: 404 })
  },
})
const base = `http://127.0.0.1:${server.port}`
const away = `http://localhost:${server.port}`
const { failures, expect } = checklist("widget sandbox")

const browser = await (WEBKIT ? webkit : chromium).launch()
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(STEP_MS)
  await page.goto(`${base}/host`)

  await page.evaluate((html) => (window as unknown as { mount: (html: string) => Promise<void> }).mount(html), PROBE)
  const frame = page.frameLocator("#w")
  await frame.locator(".big").first().filter({ hasText: "document" }).waitFor()
  const tried = JSON.parse((await frame.locator(".big").first().textContent()) ?? "{}") as Record<string, string>
  expect(tried.document === "undefined" && tried.parent === "undefined", "the widget's script has no page and no parent")
  expect(tried.storage === "undefined", "the widget's script has no storage")
  for (const name of ["import", "xhr", "socket", "worker"]) {
    expect(tried[name] === "threw" || tried[name] === "undefined" || tried[name] === "3", `the widget's script cannot reach out: ${name} (${tried[name]})`)
  }
  expect((await frame.locator("#root").locator("img, a, iframe, link, form, meta, script, [onclick], [style]").count()) === 0, "tags and attributes outside the building blocks are dropped")

  const inside = page.frames().find((f) => f.url().includes("/widget-frame"))
  const reach = await inside?.evaluate(async () => {
    const out: Record<string, string> = {}
    const attempt = async (name: string, fn: () => unknown): Promise<void> => {
      try {
        out[name] = String(await fn())
      } catch {
        out[name] = "threw"
      }
    }
    await attempt("parentDom", () => parent.document.body.innerHTML.length)
    await attempt("cookie", () => document.cookie)
    await attempt("storage", () => localStorage.getItem("token"))
    await attempt("fetch", () => fetch("/leak?frame-fetch").then((r) => r.text()))
    await attempt("origin", () => origin)
    await attempt("popup", () => (window.open("/leak?popup") ? "opened" : "blocked"))
    await attempt("top", () => {
      top!.location.href = "/leak?top"
      return "navigated"
    })
    return out
  })
  expect(reach?.origin === "null", "the frame has an opaque origin")
  expect(reach?.parentDom === "threw", "the frame cannot read the page around it")
  expect(reach?.cookie === "threw" || reach?.cookie === "", `the frame cannot read cookies (${reach?.cookie})`)
  expect(reach?.storage === "threw", "the frame cannot read storage")
  expect(reach?.fetch === "threw", "the frame cannot fetch")
  expect(reach?.popup !== "opened", "the frame cannot open a window")
  await page.waitForLoadState("networkidle")
  expect(page.url() === `${base}/host`, "the frame cannot navigate the page")
  expect(hits.length === 0, `nothing reached the server (${hits.join(" ") || "no requests"})`)

  await page.evaluate((html) => (window as unknown as { mount: (html: string) => Promise<void> }).mount(html), '<rove-value name="a"></rove-value><script>rove.compute(() => { for (;;) {} })</script>')
  await page.waitForFunction(() => (window as unknown as { said: { failed?: string }[] }).said.some((m) => m.failed === "slow"))
  expect(true, "a script that never returns is stopped and reported")

  const direct = await browser.newPage()
  await direct.goto(`${base}/widget-frame.html`)
  expect((await direct.evaluate(() => origin)) === "null", "opened by itself, the frame is still sandboxed")
  await refusesStrangers(browser, "widget", { rove: "widget", html: "<rove-title>PLANTED</rove-title>", done: true }, base, away, expect)
} finally {
  await browser.close()
  server.stop(true)
}
if (failures.length) {
  console.error(`widget sandbox: ${failures.length} failed`)
  process.exit(1)
}
console.log("widget sandbox: all held")

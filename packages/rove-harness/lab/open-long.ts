import { join } from "node:path"
import { chromium, webkit } from "@playwright/test"

const [dir = "/tmp/kw/site-base", kb = "500", slow = "4", profile = ""] = process.argv.slice(2)
const kind = process.env.KIND ?? "list"
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    const file = Bun.file(join(dir, new URL(req.url).pathname))
    if (!(await file.exists())) return new Response("", { status: 404 })
    if (!file.name?.endsWith(".js")) return new Response(file)
    const body = await file.text()
    const at = body.indexOf("Watch refunds for an hour.")
    if (at < 0) return new Response(file)
    const quote = body.slice(0, at).match(/[`"](?=[^`"]*$)/)?.[0]
    const put = quote === "`" ? "${globalThis.__big}" : '"+globalThis.__big+"'
    return new Response(body.replace("Watch refunds for an hour.", () => `x\n\n${""}`.replaceAll("\n", "\\n") + put), {
      headers: { "Content-Type": "text/javascript" },
    })
  },
})
const line =
  kind === "list"
    ? "- A task with **bold**, `code` and 一些中文 in one line.\n"
    : "## A part\n\nA paragraph with **bold**, `code` and 一些中文 in one line, and a [link](https://example.com).\n\n- one\n- two\n\n"
const big = line.repeat(Math.floor((Number(kb) * 1000) / Buffer.byteLength(line)))
const browser = await (process.env.BROWSER === "webkit" ? webkit : chromium).launch()
for (let round = 0; round < (profile ? 1 : 2); round++) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addInitScript((text) => {
    ;(globalThis as unknown as { __big: string }).__big = text
    const long: [number, number][] = []
    ;(globalThis as unknown as { __long: typeof long }).__long = long
    if (PerformanceObserver.supportedEntryTypes.includes("longtask")) new PerformanceObserver((list) => {
      for (const one of list.getEntries()) long.push([Math.round(one.startTime), Math.round(one.duration)])
    }).observe({ type: "longtask", buffered: true })
  }, big)
  const page = await context.newPage()
  page.on("pageerror", (err) => console.log(String(err)))
  await page.goto(`${server.url.origin}/demo.html?bots`)
  for (const name of ["Fix flaky refund webhook test", "Files"]) {
    await page.getByText(name, { exact: true }).or(page.getByRole("button", { name, exact: true })).filter({ visible: true }).first().click()
    await page.waitForTimeout(600)
  }
  const cdp = Number(slow) > 1 || profile ? await context.newCDPSession(page) : null
  await cdp?.send("Emulation.setCPUThrottlingRate", { rate: Number(slow) })
  const t0 = Date.now()
  await page.getByText("release-checklist", { exact: false }).filter({ visible: true }).first().click()
  await page.locator("[data-doc] [data-lines]").first().waitFor({ timeout: 60_000 })
  const shown = Date.now() - t0
  const settle = process.env.SETTLE
  if (settle) await page.waitForTimeout(Number(settle))
  if (profile && cdp) {
    await cdp.send("Profiler.enable")
    await cdp.send("Profiler.setSamplingInterval", { interval: 500 })
    await cdp.send("Profiler.start")
  }
  const since = await page.evaluate(() => performance.now())
  const t1 = Date.now()
  await page.locator("[data-doc]").getByRole("button", { name: "Edit", exact: true }).click()
  const clicked = Date.now() - t1
  await page.locator("[data-rich-editor] [contenteditable=true]").first().waitFor({ timeout: 60_000 })
  const field = Date.now() - t1
  await page.waitForFunction(() => document.querySelector("[data-rich-editor]") && [...document.querySelectorAll("[data-rich-editor] [contenteditable=true] li")].length > 100 || document.querySelectorAll("[data-rich-editor] h2").length > 100, null, { timeout: 60_000 }).catch(() => {})
  const whole = Date.now() - t1
  await page.waitForTimeout(1500)
  if (profile && cdp) {
    const { profile: got } = await cdp.send("Profiler.stop")
    await Bun.write(profile, JSON.stringify(got))
  }
  const long = await page.evaluate((from) => (globalThis as unknown as { __long: [number, number][] }).__long.map(([at, ms]) => [Math.round(at - from), ms]), since)
  console.log(`${kind} ${kb}KB x${slow}: shown ${shown}, Edit pressed ${clicked}, field ${field}, whole ${whole}; long tasks [after press, ms] ${JSON.stringify(long.filter(([at, ms]) => (at as number) + (ms as number) > -3000))}`)
  await context.close()
}
await browser.close()
server.stop(true)

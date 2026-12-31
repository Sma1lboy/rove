// bench2.ts <label>...: how many frames a second the app's page gives while the settings dialog opens and closes, by way of filming
import { chromium } from "@playwright/test"
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const browser = await chromium.connectOverCDP("http://127.0.0.1:9333")
const page = browser.contexts()[0]!.pages().find((one) => /127\.0\.0\.1|localhost/.test(one.url()))!
const cdp = await page.context().newCDPSession(page)
let frames: number[] = [], first: string | null = null
cdp.on("Page.screencastFrame", (e: { data: string; sessionId: number }) => { cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {}); frames.push(Date.now()); first ??= e.data })
const ways: Record<string, object | null> = {
  asis: null,
  lens3: { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false, viewport: { x: 0, y: 0, width: 1280, height: 720, scale: 3 } },
  lens15: { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false, viewport: { x: 0, y: 0, width: 1280, height: 720, scale: 1.5 } },
  real15: { width: 1280, height: 720, deviceScaleFactor: 0, mobile: false, viewport: { x: 0, y: 0, width: 1280, height: 720, scale: 1.5 } },
  real3: { width: 1280, height: 720, deviceScaleFactor: 0, mobile: false, viewport: { x: 0, y: 0, width: 1280, height: 720, scale: 3 } },
}
for (const label of process.argv.slice(2)) {
  const [way, format, quality] = label.split(":") as [string, string, string?]
  if (ways[way]) await cdp.send("Emulation.setDeviceMetricsOverride", ways[way] as never); else await cdp.send("Emulation.clearDeviceMetricsOverride")
  await sleep(500)
  await cdp.send("Page.startScreencast", { format: format as "png", ...(quality ? { quality: Number(quality) } : {}), everyNthFrame: 1, maxWidth: 8000, maxHeight: 8000 })
  await sleep(600); frames = []; first = null
  const t = Date.now()
  await page.getByRole("button", { name: /^设置/ }).last().click()
  await sleep(1300)
  const t2 = Date.now()
  await page.getByRole("button", { name: /^关闭/ }).first().click()
  await sleep(1300)
  await cdp.send("Page.stopScreencast")
  const file = `/tmp/b-${way}.${format === "png" ? "png" : "jpg"}`
  if (first) await Bun.write(file, Buffer.from(first, "base64"))
  const size = first ? Bun.spawnSync(["sips", "-g", "pixelWidth", "-g", "pixelHeight", file]).stdout.toString().match(/\d+$/gm)?.join("x") : "none"
  const n = (from: number) => frames.filter((f) => f >= from && f - from < 1000).length
  console.log(`${label.padEnd(18)} window ${JSON.stringify(await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]))} frame ${size}, ${Math.round((first?.length ?? 0) * 0.75 / 1024)} KB; opening ${n(t)}/s, closing ${n(t2)}/s`)
}
await cdp.send("Emulation.clearDeviceMetricsOverride")
process.exit(0)

import { mkdir, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { chromium } from "@playwright/test"
import setupVisualFixture, { ROVE_DIR, VISUAL_ENV, VISUAL_HOME } from "./visual-fixture.ts"

const REPO_ROOT = resolve(import.meta.dirname, "../../..")
const DIR = resolve(process.env.ROVE_GPU_FLICKER_DIR ?? join(REPO_ROOT, ".scratch", "gpu-flicker"))
const PORT = process.env.ROVE_GPU_FLICKER_PORT ?? "7985"
const CRASHES = Number.parseInt(process.env.ROVE_GPU_FLICKER_CRASHES ?? "1", 10)
const VIEWPORT = { width: 1200, height: 800 }
const TOLERANCE = 0.1

await mkdir(DIR, { recursive: true })
await setupVisualFixture()
const server = Bun.spawn(["bun", "--conditions=browser", "src/cli/rove.ts", "--web", "--port", PORT, "--no-qr"], {
  cwd: ROVE_DIR,
  env: { ...VISUAL_ENV, ROVE_HOME_DIR: VISUAL_HOME },
  stdout: "pipe",
  stderr: "inherit",
})

async function openLink(): Promise<string> {
  let seen = ""
  const decoder = new TextDecoder()
  for await (const chunk of server.stdout) {
    seen += decoder.decode(chunk)
    const link = /^open: (\S+)/m.exec(seen)?.[1]
    if (link) return link
  }
  throw new Error(`rove --web exited before printing its link:\n${seen}`)
}

let failed = true
try {
  const link = await openLink()
  const browser = await chromium.launch({
    channel: "chromium",
    args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
  })
  const context = await browser.newContext({ viewport: VIEWPORT })
  const page = await context.newPage()
  await page.goto(link)
  await page.getByText("Visual Fixture").first().click()
  await page.locator(".xterm").first().waitFor()
  await page.waitForTimeout(2500)
  await page.locator(".xterm").first().click()
  await page.keyboard.type('for i in $(seq 1 60); do echo "row $i the quick brown fox jumps over the lazy dog"; done\n')
  await page.waitForTimeout(1500)
  const gpu = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2")
    const info = gl?.getExtension("WEBGL_debug_renderer_info")
    return info ? String(gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "none"
  })
  const box = await page.locator(".xterm-screen").first().boundingBox()
  if (!box) throw new Error("no terminal on the page")

  const cdp = await context.newCDPSession(page)
  const frames: { at: number; png: string }[] = []
  const started = Date.now()
  cdp.on("Page.screencastFrame", (frame) => {
    frames.push({ at: Math.round((frame.metadata.timestamp ?? Date.now() / 1000) * 1000) - started, png: frame.data })
    void cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {})
  })
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1 })
  await page.waitForTimeout(800)
  const leftAt = Date.now() - started
  await page.locator("button.rail-nav-row").filter({ hasText: "Routines" }).first().click()
  await page.waitForTimeout(1000)
  const shownAt = page.evaluate(
    () =>
      new Promise<number>((done) => {
        const seen = () =>
          document.querySelector(".xterm-screen")?.checkVisibility() ? done(Date.now()) : requestAnimationFrame(seen)
        requestAnimationFrame(seen)
      }),
  )
  await page.getByText("Visual Fixture").first().click()
  const backAt = (await shownAt) - started
  await page.waitForTimeout(1500)
  const root = await browser.newBrowserCDPSession()
  const crashedAt: number[] = []
  for (const _ of Array.from({ length: CRASHES })) {
    crashedAt.push(Date.now() - started)
    await root.send("Browser.crashGpuProcess")
    await page.waitForTimeout(5000)
  }
  await cdp.send("Page.stopScreencast")
  const log: string[] = await page.evaluate(() => JSON.parse(localStorage.getItem("rove.crashLog") ?? "[]"))

  const bench = await context.newPage()
  const ink: { at: number; ink: number }[] = []
  for (const [index, frame] of frames.entries()) {
    const count = await bench.evaluate(
      async ([png, x, y, w, h, width]) => {
        const image = new Image()
        image.src = `data:image/png;base64,${png}`
        await image.decode()
        const scale = image.width / width
        const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d")!
        ctx.drawImage(image, 0, 0)
        const data = ctx.getImageData(x * scale, y * scale, w * scale, h * scale).data
        let lit = 0
        for (let i = 0; i < data.length; i += 4) if (data[i]! + data[i + 1]! + data[i + 2]! > 240) lit++
        return lit
      },
      [frame.png, box.x, box.y, box.width, box.height, VIEWPORT.width] as const,
    )
    ink.push({ at: frame.at, ink: count })
    await writeFile(join(DIR, `${String(index).padStart(3, "0")}-${frame.at}ms.png`), Buffer.from(frame.png, "base64"))
  }
  await browser.close()

  const steady = ink[0]?.ink ?? 0
  const away = (frame: { at: number }) => frame.at >= leftAt && frame.at < backAt
  const bad = ink.filter((frame) => !away(frame) && Math.abs(frame.ink - steady) > steady * TOLERANCE)
  const lost = log.filter((line) => line.includes("[webgl] context lost")).length
  failed = bad.length > 0 || lost < CRASHES || !/Metal|Direct3D|Vulkan|OpenGL/.test(gpu)
  console.log(JSON.stringify({ dir: DIR, gpu, frames: ink.length, steady, away: [leftAt, backAt], crashedAt, bad, log }, null, 2))
} finally {
  server.kill()
}
process.exit(failed ? 1 : 0)

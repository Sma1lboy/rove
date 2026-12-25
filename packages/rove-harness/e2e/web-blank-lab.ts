import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type BrowserContextOptions, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release } from "./away/cleanup.ts"
import { lanAddress } from "./preview-origin/sites.ts"
import { step } from "./steps.ts"
import { api, seedHome, stopHome } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_DOCS_SHOTS ?? "/tmp/blank"
const root = await mkdtemp(join(tmpdir(), PREFIX))
claim(root)
await mkdir(SHOTS, { recursive: true })
const script = join(root, "lines")
await writeFile(script, `clear\n${Array.from({ length: 12 }, (_, i) => `echo 'line ${i} of the terminal'`).join("\n")}\n`)
await chmod(script, 0o755)
const phone = { width: 390, height: 844 }
const wide = { width: 1440, height: 900 }
const LOOKS: readonly [string, BrowserContextOptions][] = [
  ["wide-1x", { viewport: wide }],
  ["wide-2x", { viewport: wide, deviceScaleFactor: 2 }],
  ["phone-1x", { viewport: phone }],
  ["phone-2x", { viewport: phone, deviceScaleFactor: 2 }],
  ["phone-1x-touch", { viewport: phone, hasTouch: true, isMobile: true }],
  ["phone-2x-touch", { viewport: phone, deviceScaleFactor: 2, hasTouch: true, isMobile: true }],
]

async function ink(page: Page): Promise<unknown> {
  const term = page.locator("[data-stream]").filter({ visible: true }).first()
  const box = await term.boundingBox()
  if (!box) return "no terminal"
  const png = (await page.screenshot({ clip: { ...box, height: Math.min(box.height, 400) } })).toString("base64")
  return page.evaluate(async (png) => {
    const count = (ctx: OffscreenCanvasRenderingContext2D, w: number, h: number) => {
      const { data } = ctx.getImageData(0, 0, w, h)
      let n = 0
      for (let i = 0; i < data.length; i += 4) if ((data[i] as number) + (data[i + 1] as number) + (data[i + 2] as number) > 300 && (data[i + 3] as number) > 100) n++
      return n
    }
    const image = new Image()
    image.src = `data:image/png;base64,${png}`
    await image.decode()
    const shot = new OffscreenCanvas(image.width, image.height).getContext("2d") as OffscreenCanvasRenderingContext2D
    shot.drawImage(image, 0, 0)
    const el = [...document.querySelectorAll<HTMLElement>("[data-stream]")].find((one) => one.getClientRects().length)
    const canvases = [...(el?.querySelectorAll("canvas") ?? [])].map((c) => {
      const copy = new OffscreenCanvas(Math.max(1, c.width), Math.max(1, c.height)).getContext("2d") as OffscreenCanvasRenderingContext2D
      try {
        copy.drawImage(c, 0, 0)
        return `${c.className.split("__").at(-1)} ${c.width}x${c.height} ink ${count(copy, c.width || 1, c.height || 1)}`
      } catch (err) {
        return `${c.className} ${(err as Error).name}`
      }
    })
    return { shot: count(shot, image.width, image.height), canvases, ready: el?.querySelector<HTMLElement>("[data-term-ready]")?.dataset.termReady, engine: el?.querySelector<HTMLElement>("[data-term-engine]")?.dataset.termEngine }
  }, png)
}

const roveDir = join(REPO, "packages/rove")
const { version } = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8"))
const home = await seedHome("full", root, roveDir, version)
const task = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks.find((t) => t.title === "Fix login redirect loop")?.id as string
const bridge = await startBridge(home, undefined, undefined, "0.0.0.0")
const url = bridge.url.replace(new URL(bridge.url).hostname, lanAddress() as string)
for (const [name, look] of LOOKS) {
  for (const engine of ["ghostty", "xterm"]) {
    const browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
    step()
    const say = (what: string, value: unknown) => console.log(`LAB ${name} ${engine} ${what}: ${JSON.stringify(value)}`)
    try {
      const context = await browser.newContext(look)
      const page = await context.newPage()
      page.setDefaultTimeout(20_000)
      page.on("console", (m) => void (["error", "warning"].includes(m.type()) && say("console", m.text().slice(0, 300))))
      page.on("pageerror", (err) => say("page error", err.message.slice(0, 300)))
      page.on("crash", () => say("crash", true))
      await page.goto(url.replace("/#", `/?term=${engine}#`).replace(/\/\?token/, `/?term=${engine}&token`))
      await page.locator(`[data-row='${task}']`).filter({ visible: true }).first().click()
      const term = page.locator("[data-stream]").filter({ visible: true }).first()
      await term.locator("canvas, .xterm-screen").first().waitFor({ state: "attached" })
      await page.waitForTimeout(2000)
      say("opened", await ink(page))
      await term.click()
      await page.keyboard.type(script)
      await page.keyboard.press("Enter")
      await page.waitForTimeout(2000)
      say("printed", await ink(page))
      await page.screenshot({ path: join(SHOTS, `${name}-${engine}.png`) })
      await page.waitForTimeout(4000)
      say("later", await ink(page))
      const { width, height } = look.viewport as { width: number; height: number }
      await page.setViewportSize({ width: width - 20, height })
      await page.waitForTimeout(2000)
      say("resized", await ink(page))
    } catch (err) {
      say("stopped", (err as Error).message.split("\n").slice(0, 2))
    }
    await browser.close()
  }
}
await stopBridge(bridge)
stopHome(home)
await release(root, false)
process.exit(0)

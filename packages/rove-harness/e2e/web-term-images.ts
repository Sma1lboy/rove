import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Page, chromium } from "@playwright/test"
import setupVisualFixture, { ROVE_DIR, VISUAL_ENV, VISUAL_HOME } from "./visual-fixture.ts"

const REPO_ROOT = resolve(import.meta.dirname, "../../..")
const OUT = resolve(process.env.ROVE_TERM_IMAGES_DIR ?? join(REPO_ROOT, ".scratch", "web-term-images"))
const PORT = process.env.ROVE_TERM_IMAGES_PORT ?? "7981"
const PRINTER = join(import.meta.dirname, "fixtures", "term-images.py")

type Box = { x: number; y: number; w: number; h: number }
type Boxes = Record<"red" | "green" | "blue", Box | null>

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

async function poll<T>(read: () => Promise<T>, ok: (value: T) => boolean, what: string, ms = 15_000): Promise<T> {
  const until = Date.now() + ms
  let last = await read()
  while (!ok(last)) {
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}; last: ${JSON.stringify(last)}`)
    await new Promise((r) => setTimeout(r, 150))
    last = await read()
  }
  return last
}

const boxes = (page: Page): Promise<Boxes> =>
  page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>("canvas[data-term-images]")
    const none = { red: null, green: null, blue: null }
    if (!canvas || canvas.width === 0 || canvas.width !== Math.round(canvas.clientWidth * devicePixelRatio)) return none
    const ctx = canvas.getContext("2d")
    if (!ctx) return none
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const scale = canvas.width / canvas.clientWidth
    const found: Record<string, [number, number, number, number]> = {}
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4
        const [r, g, b] = [data[o] ?? 0, data[o + 1] ?? 0, data[o + 2] ?? 0]
        const name = r > 230 && g < 30 && b < 30 ? "red" : g > 230 && r < 30 && b < 30 ? "green" : b > 230 && r < 30 && g < 30 ? "blue" : null
        if (!name) continue
        const f = found[name]
        if (!f) found[name] = [x, y, x, y]
        else {
          f[0] = Math.min(f[0], x)
          f[1] = Math.min(f[1], y)
          f[2] = Math.max(f[2], x)
          f[3] = Math.max(f[3], y)
        }
      }
    }
    const box = (f?: [number, number, number, number]) =>
      f ? { x: f[0] / scale, y: f[1] / scale, w: (f[2] - f[0] + 1) / scale, h: (f[3] - f[1] + 1) / scale } : null
    return { red: box(found.red), green: box(found.green), blue: box(found.blue) }
  })

const all = (b: Boxes) => !!(b.red && b.green && b.blue)

async function openTerminal(page: Page): Promise<void> {
  await page.getByText("Visual Fixture").first().click()
  await page.locator('[data-term-engine="ghostty"][data-term-ready="1"]').first().waitFor({ timeout: 30_000 })
}

await setupVisualFixture()
await mkdir(OUT, { recursive: true })
const scratch = await mkdtemp(join(tmpdir(), "rove-term-images-"))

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

const report: Record<string, unknown> = {}
try {
  const url = new URL(await openLink())
  url.searchParams.set("term", "ghostty")
  const browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  try {
    await page.goto(url.href)
    await openTerminal(page)
    const term = page.locator('[data-term-engine="ghostty"]').first()
    await term.click()
    await page.keyboard.type(`clear; python3 ${PRINTER} ${scratch}\n`)

    const reply = await poll(
      () => readFile(join(scratch, "kitty-reply.txt"), "latin1").catch(() => ""),
      (r) => r.length > 0,
      "the Kitty query reply",
    )
    report.kittyReply = JSON.stringify(reply)
    check(reply === "\x1b_Gi=31;OK\x1b\\", `Kitty query answered ${JSON.stringify(reply)}`)

    const first = await poll(() => boxes(page), all, "all three images on the image canvas")
    report.first = first
    await page.screenshot({ path: join(OUT, "desktop.png") })
    const { red, green, blue } = first as { [K in keyof Boxes]: Box }
    check(Math.abs(red.w - blue.w) < 1 && Math.abs(red.h - blue.h) < 1, "Kitty and iTerm boxes differ in size")
    const cellH = red.h / 2
    check(Math.abs(green.w - 20) < 1 && Math.abs(green.h - 12) < 1, `sixel drew at ${green.w}×${green.h}`)
    check(red.y < green.y && green.y < blue.y, "images are not in print order")

    await page.reload()
    await openTerminal(page)
    const replayed = await poll(
      () => boxes(page),
      (b) => all(b) && Math.abs((b.red as Box).y - red.y) < 1 && Math.abs((b.blue as Box).y - blue.y) < 1,
      "the images to come back where they were after a reload",
    )
    report.replayed = replayed
    await page.screenshot({ path: join(OUT, "replayed.png") })

    await page.locator('[data-term-engine="ghostty"]').first().click()
    await page.keyboard.type("seq 60\n")
    await poll(() => boxes(page), (b) => !b.red && !b.green && !b.blue, "the images to scroll off the top")
    const box = await term.boundingBox()
    check(box, "terminal has no box")
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    const back = await poll(
      async () => {
        await page.mouse.wheel(0, -200)
        return boxes(page)
      },
      all,
      "the images to come back when scrolling up",
    )
    report.scrolledBack = back
    await page.screenshot({ path: join(OUT, "scrollback.png") })
    for (const name of ["green", "blue"] as const) {
      const was = first[name]!.y - red.y
      const now = back[name]!.y - back.red!.y
      check(Math.abs(was - now) < 1, `${name} moved against the Kitty image in scrollback (${was} → ${now})`)
    }
    const rows = (back.red!.y - red.y) / cellH
    check(Math.abs(rows - Math.round(rows)) < 0.05, `scrolled ${rows} rows, not a whole number`)
    await page.keyboard.type("clear; python3 " + PRINTER + " " + scratch + "\n")
    await poll(() => boxes(page), all, "the images printed again")

    await page.setViewportSize({ width: 390, height: 844 })
    const narrow = await poll(
      () =>
        Promise.all([
          boxes(page),
          page.locator('[data-term-engine="ghostty"]').first().evaluate((el) => el.clientWidth),
        ]),
      ([b]) => all(b),
      "the images at phone width",
    )
    report.phone = narrow
    await page.waitForTimeout(1000)
    for (const box of Object.values(narrow[0])) check(box && box.x + box.w <= narrow[1] + 1, "an image overflows the phone-width terminal")
    await page.screenshot({ path: join(OUT, "phone.png") })
  } catch (err) {
    await page.screenshot({ path: join(OUT, "failed.png") }).catch(() => {})
    throw err
  } finally {
    await browser.close()
  }
} finally {
  server.kill()
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`)
}
console.log(JSON.stringify({ ok: true, dir: OUT, ...report }, null, 2))
process.exit(0)

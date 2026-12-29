import { type ChildProcess, spawn } from "node:child_process"
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Page, chromium } from "@playwright/test"
import { PREFIX, claim, release, sweepStale, within } from "./away/cleanup.ts"
import { browserColumn } from "./browser-place/site.ts"
import { lesson, lessonAt } from "./markup/lesson.ts"
import { marksIn, seamOf } from "./markup/picture.ts"
import { button, openShadows, tools } from "./markup/tools.ts"
import { expect } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, freePort, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_MARKUP_SHOTS
const desktop = join(REPO, "packages/rove-desktop")
const electron = createRequire(join(desktop, "package.json"))("electron") as unknown as string
const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
let host: ChildProcess | null = null
let failed: unknown = null
const late = setTimeout(() => {
  console.error("desktop markup took over three minutes")
  host?.kill()
  void browser?.close()
}, 180_000)

async function found<T>(what: string, look: () => Promise<T | null | undefined> | T | null | undefined): Promise<T> {
  for (const end = Date.now() + 20_000; Date.now() < end; await Bun.sleep(100)) {
    const got = await Promise.resolve(look()).catch(() => null)
    if (got) return got
  }
  throw new Error(`never: ${what}`)
}

try {
  for (const [entry, name] of [[join(import.meta.dirname, "markup/desktop-host.ts"), "host.cjs"], [join(desktop, "src/preload.ts"), "preload.cjs"]] as const) {
    const built = await Bun.build({ entrypoints: [entry], outdir: root, naming: name, target: "node", format: "cjs", external: ["electron"] })
    if (!built.success) throw new AggregateError(built.logs, `${name} did not build`)
  }
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version, undefined, `node ${join(import.meta.dirname, "away/claude.mjs")}`)
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const task = tasks.find((t) => t.title === "Fix login redirect loop")?.id as string
  bridge = await startBridge(home)
  const port = await freePort()
  const data = join(root, "electron")
  await mkdir(data)
  const scale = process.env.ROVE_MARKUP_SCALE ? [`--force-device-scale-factor=${process.env.ROVE_MARKUP_SCALE}`] : []
  const flags = [...(process.platform === "linux" ? ["--no-sandbox"] : []), ...scale]
  const child = spawn(electron, [...flags, `--remote-debugging-port=${port}`, join(root, "host.cjs")], {
    env: { ...process.env, MARKUP_URL: bridge.url, MARKUP_DATA: data, MARKUP_PRELOAD: join(root, "preload.cjs") },
    stdio: ["pipe", "pipe", "inherit"],
  })
  host = child
  const up = new Promise<void>((ready, fail) => {
    child.stdout?.on("data", (chunk) => String(chunk).includes("host ready") && ready())
    child.once("exit", (code) => fail(new Error(`the host exited with ${code}`)))
  })
  await within(up, 30_000, "Electron to start")
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  const pages = () => (browser as Browser).contexts().flatMap((context) => context.pages())
  const rove = await found("Rove's window", () => pages().find((page) => page.url() === "about:blank"))
  rove.setDefaultTimeout(15_000)
  await rove.addInitScript(
    ([id, column]) => {
      if (localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns: [column], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
    },
    [task, browserColumn(lessonAt("/"))] as const,
  )
  await rove.goto(bridge.url)
  await rove.locator(`[data-row='${task}']`).filter({ visible: true }).first().click()
  const page: Page = await found("the page's own view", () => pages().find((one) => one.url() === lessonAt("/")))
  await page.evaluate(openShadows)
  const size = () => page.evaluate(() => ({ x: 0, y: 0, width: innerWidth, height: innerHeight }))
  const m = tools({ page, bar: rove, frame: async () => page.mainFrame(), box: size })
  await found("the page on screen", async () => (await size()).width > 200 && (await size()).width < 1200)
  const { width } = await size()
  expect(await m.begin(), "the live page takes marks").toBe(true)
  await page.waitForTimeout(300)
  expect((await size()).width, "the page keeps its width").toBe(width)
  const all = await m.box()
  await page.mouse.move(all.width / 2, all.height / 2)
  await page.mouse.wheel(0, 500)
  await m.until("the page at 500", async () => (await m.top()) === 500)
  expect(await m.rest(), "the wheel scrolls the page while marking").toBe(500)
  await page.evaluate(() => document.querySelector("#h2")!.scrollIntoView({ block: "center", behavior: "instant" }))
  await m.circle("#h2", [Math.min(150, all.width / 3), 24])
  expect((await m.spots()).length).toBe(1)
  const mark = await m.off(0, "#h2")
  const before = await m.top()
  await page.keyboard.press("PageDown")
  await m.until("Page Down", async () => (await m.top()) > before + 300)
  expect(await m.rest(), "Page Down scrolls it").toBeGreaterThan(before + 300)
  expect(m.near(mark, await m.off(0, "#h2")), "the mark stays on its heading").toBe(true)
  await page.evaluate(() => document.querySelector("#h9")!.scrollIntoView({ block: "center", behavior: "instant" }))
  await m.use("Box")
  const [x, y] = await m.middle("#h9")
  await m.drag([[x - 60, y - 16], [x + 60, y + 16]])
  expect((await m.spots()).length).toBe(2)
  await Promise.all([page.waitForEvent("load"), page.evaluate(() => location.reload())])
  await page.evaluate(openShadows).catch(() => {})
  await found("the marks after a reload", async () => (await page.evaluate(() => document.querySelectorAll("[data-rove-marks]").length)) === 2)
  const held = await m.rest()
  await page.mouse.wheel(0, -100)
  await m.until("the wheel after a reload", async () => (await m.top()) < held)
  await m.rest()
  await page.evaluate(() => document.querySelector("#h9")!.scrollIntoView({ block: "center", behavior: "instant" }))
  await page.waitForTimeout(300)
  if (SHOTS) {
    await mkdir(SHOTS, { recursive: true })
    await rove.screenshot({ path: join(SHOTS, "desktop-bar.png") })
  }
  const place = await m.top()
  const color = await rove.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"))
    probe.className = "text-primary"
    const { color } = getComputedStyle(probe)
    probe.remove()
    return color
  })
  const dir = join(home.home, ".rove", "attachments")
  const kept = new Set<string>()
  let sent: Buffer[] = []
  const send = async (label: string) => {
    await button(rove, "Add to chat").click()
    await rove.locator('button[aria-label="Mark up this page"][aria-pressed="false"]').first().waitFor({ state: "attached", timeout: 30_000 })
    const nth = (name: string) => Number(/-(\d{1,2})\.png$/.exec(name)?.[1] ?? 1)
    const names = (await readdir(dir)).filter((name) => name.endsWith(".png") && !kept.has(name)).sort((a, b) => nth(a) - nth(b))
    for (const name of names) kept.add(name)
    const pictures = await Promise.all(names.map((name) => readFile(join(dir, name))))
    sent = pictures
    if (SHOTS) for (const [i, png] of pictures.entries()) await writeFile(join(SHOTS, `desktop-${label}-${i + 1}.png`), png)
    const seen = await Promise.all(pictures.map((png) => marksIn(rove, png, color)))
    console.log(JSON.stringify(seen))
    return seen
  }
  const seen = await send("sent")
  const dense = (seen[0]?.width ?? 0) / (await page.evaluate(() => document.documentElement.clientWidth))
  expect(seen.length, "one picture for each place with marks").toBe(2)
  expect(seen.every((one) => one.marked > 80), "each has its mark").toBe(true)
  expect(seen.every((one) => one.height < (all.height * dense) / 2), "and only the rows around it").toBe(true)
  expect(await m.top(), "the page is back where it was").toBe(place)
  expect(await page.evaluate(() => document.querySelectorAll("[data-rove-marks]").length + document.adoptedStyleSheets.length)).toBe(0)

  expect(await m.begin(), "the page takes marks again").toBe(true)
  await page.evaluate(() => document.querySelector("#h3")!.scrollIntoView({ block: "center", behavior: "instant" }))
  await m.rest()
  for (let i = 0; i < 4; i++) {
    await m.drag(Array.from({ length: 9 }, (_, n) => [16 + (n % 2) * 3, 250 + n * 45] as const))
    if (i === 3) break
    await page.mouse.move(all.width / 2, all.height / 2)
    const from = await m.top()
    await page.mouse.wheel(0, 300)
    await m.until("the wheel between strokes", async () => (await m.top()) === from + 300)
    await m.rest()
  }
  const marks = await m.spots()
  const tall = Math.max(...marks.map((one) => one.bottom)) - Math.min(...marks.map((one) => one.top)) + 192
  const here = await m.top()
  const [long, ...more] = await send("long")
  if (sent[0] && sent[1]) console.log(`where two pictures that should be one differ: ${JSON.stringify(await seamOf(rove, sent[0], sent[1]))}`)
  expect(more.length, "marks longer than the page are one picture").toBe(0)
  const short = tall * dense - (long?.height ?? 0)
  expect(short >= -3 * dense && short <= 67 * dense, "as long as the marks and a little around them").toBe(true)
  expect(await m.top(), "and the page is back where it was").toBe(here)
  console.log("desktop markup: all steps passed")
} catch (err) {
  failed = err
  console.error(err)
} finally {
  clearTimeout(late)
  await within(browser?.close() ?? Promise.resolve(), 5000, "the browser to close").catch(() => {})
  host?.removeAllListeners("exit")
  host?.kill()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  lesson.stop(true)
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
process.exit(failed ? 1 : 0)

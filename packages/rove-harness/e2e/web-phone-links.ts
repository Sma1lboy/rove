import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type BrowserContextOptions, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { localRelay, localWorker } from "./away/relay.ts"
import { httpsFront } from "./preview-origin/https-front.ts"
import { lanAddress } from "./preview-origin/sites.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, freePort, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_DOCS_SHOTS
const ENGINE = process.env.ROVE_WALK_BROWSER === "webkit" ? "webkit" : "chromium"
const PATTERN = "*.previews.example.net"
const OTHER = "https://other.example.org/"
const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 } }
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${ENGINE}: ${what}${detail === "" ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}
const until = async (ask: () => Promise<boolean>, ms = 20_000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await ask().catch(() => false)) return true
  return false
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
const site = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (req) => new Response(`<!doctype html><meta charset="utf-8"><title>dev</title><h1 id="here">the dev server ${new URL(req.url).pathname}</h1>`, { headers: { "Content-Type": "text/html" } }),
})
const gone = await freePort()
const APP = `http://localhost:${site.port}/app`
const EVERY = `http://0.0.0.0:${site.port}/every`
const GONE = `http://localhost:${gone}/`
const SAFE = `https://localhost:${site.port}/safe`
const LINKS = [APP, EVERY, GONE, SAFE, OTHER]
const script = join(root, "links")
const size = join(root, "size")
await writeFile(script, `clear\n${LINKS.map((url) => `echo '${url}'; echo`).join("\n")}\nstty size > '${size}'\n`)
await chmod(script, 0o755)

let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
let front: Awaited<ReturnType<typeof httpsFront>> | null = null

const terminal = (page: Page) => page.locator("[data-stream]").filter({ visible: true }).first()
const screen = (page: Page) => terminal(page).locator(".xterm-screen, .gespenst canvas").first()
const inRove = (page: Page) => page.locator("[data-kind='browser']").filter({ visible: true }).first()

async function enter(look: BrowserContextOptions, url: string, task: string) {
  const context = await (browser as Browser).newContext({ ...look, ignoreHTTPSErrors: true })
  await context.route(`${OTHER}**`, (route) => route.fulfill({ contentType: "text/html", body: "<h1>another site</h1>" }))
  const left: string[] = []
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  context.on("page", (opened) => {
    const note = () => void (opened.url() !== "about:blank" && left.push(opened.url()))
    note()
    opened.on("framenavigated", note)
    opened.on("request", (request) => void left.push(request.url()))
  })
  await page.goto(url)
  await page.locator(`[data-row='${task}']`).filter({ visible: true }).first().click()
  await screen(page).waitFor()
  await page.waitForTimeout(1500)
  return { context, page, left }
}

async function print(page: Page): Promise<void> {
  await writeFile(size, "")
  await terminal(page).click()
  await page.keyboard.type(script)
  await page.keyboard.press("Enter")
  if (!(await until(async () => (await readFile(size, "utf8")).trim() !== ""))) throw new Error("the terminal printed nothing")
  await page.waitForTimeout(1000)
}

async function press(page: Page, link: string, phone: boolean): Promise<void> {
  const rows = Number((await readFile(size, "utf8")).split(" ")[0])
  const box = await screen(page).boundingBox()
  if (!box || !rows) throw new Error("the terminal is not on screen")
  const [x, y] = [box.x + 60, box.y + ((LINKS.indexOf(link) * 2 + 0.5) * box.height) / rows]
  if (phone) return page.touchscreen.tap(x, y)
  await page.mouse.move(x, y)
  await page.waitForTimeout(400)
  await page.mouse.click(x, y)
}

const anywhere = async (page: Page, words: RegExp) => {
  if (await inRove(page).getByText(words).filter({ visible: true }).first().isVisible().catch(() => false)) return true
  for (const frame of page.frames().slice(1)) if (await frame.getByText(words).first().isVisible().catch(() => false)) return true
  return false
}
const shoot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await mkdir(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${ENGINE}-${name}.png`) })
}

async function phone(where: string, url: string, task: string, opens: boolean): Promise<void> {
  const { context, page, left } = await enter(PHONE, url, task)
  await print(page)
  await shoot(page, `${where}-390-terminal`)
  await page.evaluate(() => {
    const heard: string[] = []
    Reflect.set(window, "heard", heard)
    for (const type of ["touchstart", "touchend", "pointerdown", "pointerup", "pointercancel", "mousemove", "mousedown", "mouseup", "click"])
      document.addEventListener(type, (e) => { const m = e as PointerEvent; heard.push(`${type} ${m.pointerType ?? ""} ${m.button} ${Math.round(m.clientX)},${Math.round(m.clientY)} ${(e.target as Element).className}`); setTimeout(() => heard.push(`  ${type} prevented ${e.defaultPrevented}`)) }, true)
  })
  console.log("LAB size", await readFile(size, "utf8"), JSON.stringify(await terminal(page).evaluate((el) => [...el.querySelectorAll("canvas,[data-term-ready]")].map((c) => ({ c: c.className, ready: (c as HTMLElement).dataset.termReady, w: (c as HTMLCanvasElement).width, show: getComputedStyle(c).display, box: c.getBoundingClientRect() })))))
  await press(page, APP, true)
  await page.waitForTimeout(3000)
  console.log("LAB heard", JSON.stringify(await page.evaluate(() => Reflect.get(window, "heard")), null, 1), "browser", await inRove(page).isVisible(), "selection", await page.evaluate(() => String(getSelection())))
  if (await inRove(page).isVisible()) { await page.evaluate(() => history.back()); await page.waitForTimeout(1000) }
  const comesBack = async (after: string) => {
    await page.evaluate(() => history.back())
    check(`${where}: Back from ${after} is the terminal again`, await until(async () => (await terminal(page).isVisible()) && !(await inRove(page).isVisible())))
    await page.waitForTimeout(600)
  }
  const says = async (what: string, link: string, words: RegExp, shot: string) => {
    left.length = 0
    await press(page, link, true)
    const told = await until(() => anywhere(page, words), 30_000)
    check(`${where}: ${what}`, told && left.length === 0, { left, shown: (await inRove(page).innerText().catch(() => "nothing")).slice(0, 200) })
    await shoot(page, `${where}-390-${shot}`)
    await comesBack(what)
  }
  if (opens) {
    for (const [link, path] of [[APP, "/app"], [EVERY, "/every"]] as const) {
      left.length = 0
      await press(page, link, true)
      const shown = await until(() => anywhere(page, new RegExp(`the dev server ${path}`)))
      check(`${where}: ${new URL(link).hostname} opens the computer's page in Rove's Browser`, shown && left.length === 0, { left, shown: (await inRove(page).innerText().catch(() => "nothing")).slice(0, 200) })
      await shoot(page, `${where}-390-${path.slice(1)}`)
      await comesBack(`the page from ${new URL(link).hostname}`)
    }
    await says("a server that is not running is named", GONE, /Could not reach localhost:\d+/, "gone")
    await says("an https address says why it does not open", SAFE, /runs on the Rove machine/, "https")
  } else await says("without a preview address the panel says where to open the page", APP, /does not open over the relay for now/, "off")
  left.length = 0
  await press(page, OTHER, true)
  check(`${where}: another site still opens in the phone's browser`, (await until(async () => left.includes(OTHER))) && !(await inRove(page).isVisible()), left)
  await context.close()
}

async function wide(where: string, url: string, task: string): Promise<void> {
  const { context, page, left } = await enter(WIDE, url, task)
  await print(page)
  for (const link of [APP, OTHER]) {
    left.length = 0
    await press(page, link, false)
    check(`${where}, desktop: ${new URL(link).hostname} opens in a new tab as before`, (await until(async () => left.includes(link))) && !page.frames().some((frame) => frame.url().includes("__port")), left)
  }
  await shoot(page, `${where}-1440`)
  await context.close()
}

async function attempt(what: string, run: () => Promise<void>): Promise<void> {
  try {
    await run()
  } catch (err) {
    check(`${what}: finished`, false, (err as Error).message.split("\n").slice(0, 3))
    for (const page of browser?.contexts().flatMap((context) => context.pages()) ?? []) await shoot(page, `failed-${what.replace(/\W+/g, "-")}`).catch(() => {})
  }
  for (const context of browser?.contexts() ?? []) await context.close()
}

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const task = tasks.find((t) => t.title === "Fix login redirect loop")?.id as string
  const [relayPort, previewPort] = await Promise.all([localRelay(root), localWorker("rove-preview", "rove-preview/public", root)])
  front = await httpsFront(root, previewPort)
  const host = lanAddress()
  if (!host) throw new Error("this machine has no address of its own")
  browser = await (ENGINE === "webkit" ? webkit : chromium).launch({
    proxy: { server: front.proxy, bypass: `127.0.0.1,localhost,${host},other.example.org` },
    args: ENGINE === "chromium" ? ["--ignore-certificate-errors"] : [],
  })
  const relay = `http://127.0.0.1:${relayPort}`
  const ways = [
    ["direct", undefined, "0.0.0.0", [], true],
    ["relay", relay, undefined, ["--relay-preview-host", PATTERN], true],
    ["relay-off", relay, undefined, [], false],
  ] as const
  for (const [where, server, listen, flags, opens] of ways) {
    bridge = await startBridge(home, undefined, server, listen, flags)
    const url = server ? bridge.url : bridge.url.replace(new URL(bridge.url).hostname, host)
    await attempt(`${where}, phone`, () => phone(where, url, task, opens))
    if (opens) await attempt(`${where}, desktop`, () => wide(where, url, task))
    await stopBridge(bridge)
    bridge = null
  }
} catch (err) {
  check("finished", false, err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  front?.stop()
  site.stop(true)
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
console.log(failures.length ? `${failures.length} failed:\n${failures.join("\n")}` : "phone links: all steps passed")
process.exit(failures.length ? 1 : 0)

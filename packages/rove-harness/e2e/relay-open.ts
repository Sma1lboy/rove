import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type BrowserContext, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { until } from "./away/harness.ts"
import { localRelay } from "./away/relay.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const CLIENT = join(REPO, "packages/rove-web/dist/relay-client/assets")
const SHOTS = process.env.ROVE_RELAY_SHOTS
const FIRST_OPEN_BYTES = 3_600_000
const AGAIN_BYTES = 200_000
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true }
const WIDE = { viewport: { width: 1440, height: 900 } }
const TASK = "Fix login redirect loop"

const root = await mkdtemp(join(tmpdir(), PREFIX))
let home: Home | null = null
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  console.log(`${ok ? "✓" : "✗"} ${what}${ok || detail === "" ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}

const wrap = () => {
  const asked: string[] = []
  const held = new Set<string>()
  const waiting: { path: string; go: () => void }[] = []
  Object.assign(window, {
    asked,
    hold: (part: string) => held.add(part),
    free: (part: string) => {
      held.delete(part)
      for (const w of waiting.splice(0)) {
        if (w.path.includes(part)) w.go()
        else waiting.push(w)
      }
    },
  })
  for (const part of JSON.parse(sessionStorage.getItem("hold") ?? "[]")) held.add(part)
  let relay: { fetch: (path: string, init?: RequestInit) => Promise<Response> } | undefined
  Object.defineProperty(window, "__roveRelay", {
    configurable: true,
    get: () => relay,
    set: (given: typeof relay) => {
      if (!given) return
      const { fetch } = given
      given.fetch = async (path, init) => {
        asked.push(path)
        if ([...held].some((part) => path.includes(part))) await new Promise<void>((go) => waiting.push({ path, go }))
        return fetch(path, init)
      }
      relay = given
    },
  })
}

type Seen = { asked: string[]; hold(part: string): void; free(part: string): void }
const asked = (page: Page) => page.evaluate(() => [...(window as unknown as Seen).asked])
const free = (page: Page, part: string) => page.evaluate((p) => (window as unknown as Seen).free(p), part)
const row = (page: Page) => page.locator("[data-row]").filter({ hasText: TASK, visible: true }).first()

async function open(context: BrowserContext, url: string, before?: (page: Page) => Promise<void>) {
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  let bytes = 0
  let loads = 0
  page.on("websocket", (ws) => ws.on("framereceived", ({ payload }) => void (bytes += payload.length)))
  page.on("load", () => loads++)
  await page.addInitScript(wrap)
  await before?.(page)
  await page.goto(url)
  return { page, bytes: () => bytes, loads: () => loads }
}

async function cell(page: Page, task: string) {
  const look = join(root, "look")
  await writeFile(look, "clear; printf '\\ue0b0 \\uf09b \\uf07b abcdefghij|\\n'; echo wide-$(tput cols)-\n", { mode: 0o755 })
  await page.locator(".xterm-helper-textarea").first().focus()
  await page.keyboard.type(look)
  await page.keyboard.press("Enter")
  await page.waitForTimeout(800)
  const said = JSON.stringify(api(home as Home, ["read-output", "--task-id", task, "--source", "terminal"]))
  const cols = [...said.matchAll(/wide-(\d+)-/g)].at(-1)?.[1]
  const width = await page.locator(".xterm-screen").first().evaluate((el) => el.getBoundingClientRect().width)
  return { cols: Number(cols), cell: width / Number(cols) }
}
const fontHere = (page: Page, family: string) =>
  page.evaluate(
    (name) =>
      [...document.styleSheets].some((sheet) =>
        [...sheet.cssRules].some(
          (rule) =>
            rule instanceof CSSFontFaceRule &&
            rule.style.getPropertyValue("font-family").includes(name) &&
            rule.style.getPropertyValue("src").includes("blob:"),
        ),
      ),
    family,
  )

async function firstAndAgain(browser: Browser, url: string): Promise<void> {
  const context = await browser.newContext(PHONE)
  const first = await open(context, url)
  await row(first.page).waitFor()
  check(`the first open shows the list within ${FIRST_OPEN_BYTES} bytes`, first.bytes() < FIRST_OPEN_BYTES, first.bytes())
  check("the page's own font follows", await until(() => fontHere(first.page, "JetBrains Mono")))
  check("the large fonts stay on the computer until used", !(await asked(first.page)).some((p) => /maple-mono-cn|symbols-nerd/.test(p)))
  await first.page.waitForTimeout(3_000)
  check("the page is opened once, not reloaded", first.loads() === 1, first.loads())
  const picture = `/assets/${(await readdir(join(CLIENT, "../../assets"))).find((f) => /^base-under-.*\.webp$/.test(f))}`
  const pictures = await first.page.evaluate(async (path) => {
    const file = Reflect.get(window, "__roveFile") as (path: string) => string
    const img = new Image()
    img.src = file(path)
    const mask = document.createElement("i")
    mask.style.maskImage = `url("${file(path)}")`
    const picture = document.createElement("picture")
    const source = document.createElement("source")
    source.srcset = file(path)
    picture.append(source, new Image())
    document.body.append(img, mask, picture)
    for (let i = 0; i < 100 && !(img.src.startsWith("blob:") && mask.style.cssText.includes("blob:") && source.srcset.startsWith("blob:")); i++)
      await new Promise((next) => setTimeout(next, 100))
    return [img.src.slice(0, 5), mask.style.cssText.includes("blob:"), source.srcset.startsWith("blob:")]
  }, picture).catch((err) => String(err))
  check("a picture arrives when something draws it, also as a mask or a picture source", JSON.stringify(pictures) === '["blob:",true,true]', pictures)
  
  const again = await open(context, url)
  await row(again.page).waitFor()
  check(`opened again, it takes under ${AGAIN_BYTES} bytes`, again.bytes() < AGAIN_BYTES, again.bytes())
  await again.page.evaluate(async () => {
    for (const name of await caches.keys()) {
      if (!name.startsWith("rove.relay-files.")) continue
      const cache = await caches.open(name)
      for (const key of await cache.keys()) if (key.url.endsWith(".js.gz")) await cache.put(key, new Response("changed"))
    }
  })
    const changed = await open(context, url)
  await row(changed.page).waitFor()
  check("a kept file that was changed is fetched again", (await asked(changed.page)).some((p) => p.endsWith(".js.gz")))
  await context.close()
}

async function withoutUnpacking(browser: Browser, url: string): Promise<void> {
  const context = await browser.newContext(PHONE)
  const plain = await open(context, url, (page) => page.addInitScript(() => Reflect.deleteProperty(window, "DecompressionStream")))
  await row(plain.page).waitFor()
  const paths = await asked(plain.page)
  check("a browser that cannot unpack opens with the plain files", !paths.some((p) => p.endsWith(".gz")) && paths.some((p) => /^\/packed.*\.js$/.test(p)), paths)
  await context.close()
}

async function damaged(browser: Browser, url: string): Promise<void> {
  const name = (await readdir(CLIENT)).find((f) => /^index-.*\.js$/.test(f)) as string
  const path = join(CLIENT, name)
  const was = await readFile(path, "utf8")
  await writeFile(path, `${was} `)
  const context = await browser.newContext(PHONE)
  const { page } = await open(context, url)
  const retry = page.locator("#relay-retry")
  await until(() => retry.isVisible())
  await page.waitForTimeout(400)
  const covered = await page.evaluate(() => [...document.body.children].some((el) => getComputedStyle(el).zIndex === "2147483647"))
  const said = (await page.locator("#relay-status").textContent()) ?? ""
  check("a file that is not the right one is refused with a message and Retry", !covered && (await retry.isVisible()) && /not arrive whole/.test(said), { said, covered })
  check("after being fetched twice", (await asked(page)).filter((p) => p.endsWith(`${name}.gz`)).length === 2, await asked(page))
  check("and nothing of it ran", (await page.locator("[data-row]").count()) === 0)
  if (SHOTS) await page.screenshot({ path: join(SHOTS, "refused-phone.png") })
  await writeFile(path, was)
  await retry.click()
  await row(page).waitFor()
  check("Retry opens it once the file is right", true)
  await context.close()
}

async function terminal(browser: Browser, url: string): Promise<void> {
  for (const [where, look] of [["desktop", WIDE], ["phone", PHONE]] as const) {
    const context = await browser.newContext(look)
    await context.addInitScript(() => {
      if (!localStorage.getItem("fonts here")) sessionStorage.setItem("hold", JSON.stringify(["jetbrains-mono", "symbols-nerd"]))
      addEventListener("DOMContentLoaded", () => {
        const wide = document.createElement("style")
        wide.textContent = '@font-face{font-family:"SF Mono";src:local("DejaVu Sans Mono"),local("Liberation Mono");size-adjust:118%}'
        document.head.append(wide)
      })
    })
    const { page } = await open(context, url)
    const task = (await row(page).getAttribute("data-row")) as string
    await row(page).click()
    await page.locator(".xterm-screen canvas").first().waitFor()
    await page.waitForTimeout(500)
    const before = await cell(page, task)
    check(`${where}: and its fonts are asked for`, await until(async () => /jetbrains-mono/.test(String(await asked(page)))))
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `before-${where}.png`) })
    await free(page, "jetbrains-mono")
    check(`${where}: the terminal's font arrives`, await until(() => fontHere(page, "JetBrains Mono")))
    await page.waitForTimeout(1_000)
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `between-${where}.png`) })
    const after = await cell(page, task)
    check(`${where}: its cells are measured again, and the shell is told`, after.cols > before.cols, { before, after })
    await free(page, "symbols-nerd")
    check(`${where}: the icon font arrives`, await until(() => fontHere(page, "Rove Nerd Symbols"), 20_000))
    await page.waitForTimeout(800)
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `after-${where}.png`) })
    await page.evaluate(() => localStorage.setItem("fonts here", "1"))
    const fresh = await open(context, url)
    await row(fresh.page).click()
    await fresh.page.locator(".xterm-screen canvas").first().waitFor()
    await fresh.page.waitForTimeout(500)
    const usual = await cell(fresh.page, task)
    check(`${where}: to what they are when the font was there first`, usual.cols === after.cols && usual.cell === after.cell, { after, usual })
    await context.close()
  }
}

await sweepStale(tmpdir(), console.log)
claim(root)
let bridge: Bridge | null = null
let browser: Browser | null = null
try {
  const roveDir = join(REPO, "packages/rove")
  home = await seedHome("full", root, roveDir, JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version)
  browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
  bridge = await startBridge(home, undefined, `http://127.0.0.1:${await localRelay(root)}`)
  const { url } = bridge
  await firstAndAgain(browser, url)
  await withoutUnpacking(browser, url)
  await terminal(browser, url)
  await damaged(browser, url)
} catch (err) {
  check("the walk ran to its end", false, err instanceof Error ? err.message : String(err))
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  await release(root, false)
}
console.log(failures.length === 0 ? "relay-open: ok" : `relay-open: ${failures.length} failed`)
process.exit(failures.length === 0 ? 0 : 1)

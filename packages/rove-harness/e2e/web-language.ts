import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type BrowserContextOptions, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { type World, bridgeCall, until } from "./away/harness.ts"
import { localRelay } from "./away/relay.ts"
import { step } from "./steps.ts"
import { type Home, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 } }
const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, hasTouch: true }
const SHOTS = process.env.ROVE_LANGUAGE_SHOTS
const FILE = /\/assets\/(zh|en)-[\w-]+\.js/
type Lang = "zh" | "en"
type Seen = Lang | "key"

const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok || detail === "" ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null

const watch = () => {
  const seen: string[] = []
  Reflect.set(window, "langSeen", seen)
  const look = () => {
    const text = document.body?.innerText ?? ""
    const now = [
      /新建会话|会话\n|登录|打开 Rove 打印的链接/.test(text) && "zh",
      /New session|Sessions|Sign in|Open the link Rove printed/.test(text) && "en",
      /\b(menu|rail|nav|login|connect|settings|status|layout|connection)\.[a-z][A-Za-z]+/.test(text) && "key",
    ].filter(Boolean) as string[]
    for (const one of now) {
      if (seen.at(-1) === one) continue
      seen.push(one)
      sessionStorage.setItem("langEver", `${sessionStorage.getItem("langEver") ?? ""} ${one}`)
    }
  }
  setInterval(look, 30)
}

async function visit(lang: "zh-CN" | "en-US", look: BrowserContextOptions, url: string, before?: (page: Page) => Promise<void>) {
  const context = await (browser as Browser).newContext({ ...look, locale: lang })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const files: string[] = []
  page.on("request", (req) => {
    const file = FILE.exec(req.url())?.[1]
    if (file) files.push(file)
  })
  await page.addInitScript(watch)
  await before?.(page)
  await page.goto(url)
  const seen = () => page.evaluate(() => Reflect.get(window, "langSeen") as Seen[])
  const ends = async (want: Lang) => {
    await until(async () => (await seen()).at(-1) === want)
    await page.waitForTimeout(2_000)
    return (await seen()).at(-1) === want
  }
  return { context, page, files, seen, ends }
}

const statePath = (at: Home) => join(at.home, ".config", "rove", "state.json")
async function chosen(at: Home, lang: Lang | null): Promise<void> {
  const { locale: _, ...state } = JSON.parse(await readFile(statePath(at), "utf8"))
  await writeFile(statePath(at), JSON.stringify(lang ? { ...state, locale: lang } : state, null, 2))
}

async function first(at: Home, url: string): Promise<void> {
  for (const [where, look] of [["desktop", WIDE], ["phone", PHONE]] as const) {
    await chosen(at, "zh")
    const zh = await visit("zh-CN", look, url)
    check(`${where}: a Chinese browser with Chinese chosen ends in Chinese`, await zh.ends("zh"), await zh.seen())
    check(`${where}: and never shows English or a key`, (await zh.seen()).join() === "zh", await zh.seen())
    check(`${where}: and loads one language`, zh.files.join() === "zh", zh.files)
    await zh.context.close()

    await chosen(at, "en")
    const en = await visit("zh-CN", look, url)
    check(`${where}: a Chinese browser with English chosen ends in English`, await en.ends("en"), await en.seen())
    check(`${where}: without showing a key`, !(await en.seen()).includes("key"), await en.seen())
    await en.context.close()
  }
  await chosen(at, null)
  const none = await visit("zh-CN", WIDE, url)
  check("a Chinese browser where nobody chose a language stays in Chinese", await none.ends("zh"), await none.seen())
  check("and never shows English or a key on the way", (await none.seen()).join() === "zh", await none.seen())
  await none.context.close()

  await chosen(at, "zh")
  const back = await visit("en-US", WIDE, url)
  check("an English browser with Chinese chosen ends in Chinese", await back.ends("zh"), await back.seen())
  back.files.length = 0
  await back.page.reload()
  check("opened again, it stays Chinese", await back.ends("zh"), await back.seen())
  check("and never shows English on the way", (await back.seen()).join() === "zh", await back.seen())
  check("and loads one language", back.files.join() === "zh", back.files)
  await back.context.close()
}

async function change(at: Home, on: Bridge): Promise<void> {
  const world = { a: { home: at }, bridge: on } as World
  await chosen(at, "zh")
  let free = () => {}
  const held = new Promise<void>((done) => {
    free = done
  })
  const slow = await visit("zh-CN", WIDE, on.url, (page) =>
    page.route(/\/assets\/en-[\w-]+\.js/, async (route) => {
      await held
      await route.continue().catch(() => {})
    }),
  )
  await slow.ends("zh")
  await bridgeCall(world, "prefs.set", { key: "locale", value: "en" })
  check("changing the language asks for its file", await until(async () => slow.files.includes("en")), slow.files)
  await slow.page.waitForTimeout(2_000)
  check("until the file is in, everything stays in the old language", (await slow.seen()).join() === "zh", await slow.seen())
  free()
  check("then it changes once", (await slow.ends("en")) && (await slow.seen()).join() === "zh,en", await slow.seen())
  await slow.context.close()

  await chosen(at, "zh")
  const gone = await visit("zh-CN", WIDE, on.url, (page) => page.route(/\/assets\/en-[\w-]+\.js|build\.json/, (route) => route.abort()))
  await gone.ends("zh")
  await bridgeCall(world, "prefs.set", { key: "locale", value: "en" })
  check("changing to a language whose file never comes asks for it", await until(async () => gone.files.includes("en")), gone.files)
  await gone.page.waitForTimeout(8_000)
  check("the page is still in the old language", await gone.ends("zh"), await gone.seen())
  const ever = await gone.page.evaluate(() => sessionStorage.getItem("langEver") ?? "")
  check("and showed no other language and no key on the way", /^( zh)+$/.test(ever), ever)
  await gone.context.close()
}

async function signIn(on: Bridge): Promise<void> {
  const { origin } = new URL(on.url)
  for (const [password, words] of [[true, "password"], [false, "link"]] as const)
    for (const [lang, want] of [["zh-CN", "zh"], ["en-US", "en"]] as const) {
      const page = await visit(lang, PHONE, origin, async (page) => {
        await page.route(/\/auth$/, (route) => route.fulfill({ status: 401, body: "" }))
        await page.route(/\/login$/, (route) => route.fulfill({ json: { password } }))
      })
      check(`the ${words} page is in the browser's language (${lang})`, (await page.ends(want)) && (await page.seen()).join() === want, await page.seen())
      check(`and loads one language (${lang})`, page.files.join() === want, page.files)
      if (SHOTS && password && want === "zh")
        for (const [name, look] of [["phone", PHONE], ["desktop", WIDE]] as const) {
          await page.page.setViewportSize(look.viewport as { width: number; height: number })
          await page.page.screenshot({ path: join(SHOTS, `${name}.png`) })
        }
      await page.context.close()
    }
}

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
  bridge = await startBridge(home)
  await first(home, bridge.url)
  await change(home, bridge)
  await signIn(bridge)
  await stopBridge(bridge)
  await chosen(home, "zh")
  bridge = await startBridge(home, undefined, `http://127.0.0.1:${await localRelay(root)}`)
  const far = await visit("zh-CN", PHONE, bridge.url)
  check("over the relay, a first open ends in Chinese", await far.ends("zh"), await far.seen())
  check("and never shows English or a key", (await far.seen()).join() === "zh", await far.seen())
  await far.context.close()
} catch (err) {
  check("the walk ran to its end", false, err instanceof Error ? err.message : String(err))
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  await release(root, false)
}
console.log(failures.length === 0 ? "language: ok" : `language: ${failures.length} failed`)
process.exit(failures.length === 0 ? 0 : 1)

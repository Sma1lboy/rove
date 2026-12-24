import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type BrowserContextOptions, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { expect } from "./steps.ts"
import { type Home, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_UPDATE_SHOTS
const LOOKS: Record<string, BrowserContextOptions> = {
  desktop: { viewport: { width: 1440, height: 900 } },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true },
}
const WORDS = {
  en: { update: "Update", later: "Not now", done: "Continue", first: "First change in this version", line: "A change people will notice, told in one sentence", gone: "Could not load the release notes" },
  zh: { update: "更新", later: "暂不", done: "继续", first: "这个版本的第一条改动", line: "一条大家会注意到的改动，用一句话说清楚", gone: "无法加载发布说明" },
} as const
type Lang = keyof typeof WORDS

const long = (lang: Lang) => [`- ${WORDS[lang].first}`, ...Array.from({ length: 40 }, (_, i) => `- ${WORDS[lang].line} (${i + 2})`)].join("\n")

async function open(look: string, lang: Lang, at: string, runs: string, latest: string | null): Promise<Page> {
  const context = await browser.newContext({ ...LOOKS[look], locale: lang === "zh" ? "zh-CN" : "en-US" })
  await context.addInitScript((seen) => {
    if (window === window.top) localStorage.setItem("rove.whatsNewSeenVersion", seen)
  }, latest ? runs : "0.9.1")
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  await page.routeWebSocket(/\/ws(\?|$)/, (ws) => {
    const server = ws.connectToServer()
    const notesOf = (version: string) => ({ version, url: `https://github.com/example/demo/releases/tag/v${version}`, body: long(lang) })
    ws.onMessage((message) => {
      if (!/"op":"(update\.check|release\.notes)"/.test(String(message).slice(0, 200))) return server.send(message)
      const { id, op, args } = JSON.parse(String(message)) as { id: number; op: string; args?: { version?: string } }
      const info = { current: runs, latest: latest ?? runs, hasUpdate: latest !== null, channel: "latest" }
      const result =
        op === "release.notes"
          ? { notes: args?.version === runs ? notesOf(runs) : null }
          : { current: runs, info, notes: latest ? [notesOf(latest)] : [] }
      ws.send(JSON.stringify({ id, ok: true, result }))
    })
    server.onMessage((message) => ws.send(typeof message === "string" ? message.replaceAll("walk-machine", "Demo Mac").replace(/"roveVersion":"[^"]*"/, `"roveVersion":"${runs}"`) : message))
  })
  await page.goto(at)
  return page
}

const scroller = (page: Page) =>
  page.locator("dialog[open], [role=dialog]").last().evaluate((dialog) => {
    const box = [...dialog.querySelectorAll<HTMLElement>("*")].find((el) => el.scrollHeight > el.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(el).overflowY))
    return box ? { top: Math.round(box.scrollTop), more: box.scrollHeight - box.clientHeight } : null
  })

async function atTheTop(page: Page, lang: Lang, name: string, act: string): Promise<void> {
  const dialog = page.locator("dialog[open], [role=dialog]").last()
  await expect(dialog.getByText(WORDS[lang].first)).toBeVisible()
  await page.waitForTimeout(700)
  if (SHOTS) {
    await mkdir(SHOTS, { recursive: true })
    await page.screenshot({ path: join(SHOTS, `${name}.png`) })
  }
  const at = await scroller(page)
  expect(at?.more, `${name}: the notes are longer than the dialog`).toBeGreaterThan(200)
  expect(at?.top, `${name}: it opens at the first line`).toBe(0)
  await expect(dialog.getByText(WORDS[lang].first)).toBeInViewport({ ratio: 1 })
  await expect(dialog.getByRole("button", { name: act, exact: true })).toBeInViewport({ ratio: 1 })
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
const browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
let home: Home | null = null
let bridge: Bridge | null = null
try {
  const roveDir = join(REPO, "packages/rove")
  home = await seedHome("full", root, roveDir, JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version)
  bridge = await startBridge(home)
  const state = join(home.home, ".config", "rove", "state.json")
  for (const lang of ["en", "zh"] as const) {
    await writeFile(state, JSON.stringify({ ...JSON.parse(await readFile(state, "utf8")), locale: lang }, null, 2))
    const words = WORDS[lang]
    for (const look of Object.keys(LOOKS)) {
      const offer = await open(look, lang, bridge.url, "0.9.400", "0.9.401")
      await atTheTop(offer, lang, `offer-${look}-${lang}`, words.update)
      await expect(offer.getByRole("button", { name: words.update, exact: true })).toBeFocused()
      await offer.keyboard.press("Shift+Tab")
      await expect(offer.getByRole("button", { name: words.later, exact: true })).toBeFocused()
      expect((await scroller(offer))?.top, "moving between the buttons leaves the notes where they are").toBe(0)
      await offer.context().close()

      for (const [what, runs] of [["stable", "0.9.400"], ["next", "0.9.400-next.7"]] as const) {
        const news = await open(look, lang, bridge.url, runs, null)
        await atTheTop(news, lang, `news-${what}-${look}-${lang}`, words.done)
        await expect(news.getByText(words.gone)).toHaveCount(0)
        await news.context().close()
      }
    }
  }
  console.log("update notes: ok")
} finally {
  await browser.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  await release(root, false)
}

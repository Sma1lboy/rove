import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import type { Page } from "@playwright/test"
import { engine, whereStopped } from "./browser.ts"
import { step } from "./steps.ts"
import { api, seedHome, stopHome } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const failures: string[] = []
const check = (what: string, ok: boolean, saw: unknown = ""): void => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${engine.name()}: ${what}${ok ? "" : `: ${JSON.stringify(saw)}`}`)
  if (!ok) failures.push(what)
}

const CARD = '[data-tp-part="live-menu"], [data-tp-part="gate-ask"]'

function watchCards(selector: string): void {
  const seen: { at: number; cards: number }[] = []
  Reflect.set(window, "__cards", seen)
  const look = () => {
    const cards = [...document.querySelectorAll(selector)].filter((el) => el.getClientRects().length > 0 && !el.closest("[aria-hidden=true]")).length
    if (seen.at(-1)?.cards !== cards) seen.push({ at: Math.round(performance.now()), cards })
    requestAnimationFrame(look)
  }
  look()
}

const lookOf = (page: Page) =>
  page.locator(CARD).filter({ visible: true }).first().evaluate((card) => {
    const of = (el: Element | null | undefined) => {
      if (!el) return null
      const { backgroundColor, borderRadius, color, fontSize, fontWeight, paddingLeft } = getComputedStyle(el)
      const { width, height } = el.getBoundingClientRect()
      return { backgroundColor, borderRadius, color, fontSize, fontWeight, paddingLeft, width: Math.round(width), height: Math.round(height) }
    }
    const rows = [...card.querySelectorAll("button[aria-label]")].filter((el) => el.querySelector("span"))
    return {
      tabs: [...card.querySelectorAll("[role=tab]")].map((tab) => tab.textContent),
      on: card.querySelector("[aria-selected=true]")?.textContent,
      rows: rows.map((row) => (row as HTMLElement).innerText.replace(/\s+/g, " ").trim()),
      card: of(card),
      option: of(rows[0]),
      tab: of(card.querySelector("[aria-selected=true]")),
    }
  })

const roveDir = resolve(import.meta.dirname, "../../rove")
const version = JSON.parse(readFileSync(join(roveDir, "package.json"), "utf8")).version
const root = realpathSync(mkdtempSync(join(tmpdir(), "ask-kept-")))
const home = await seedHome("empty", root, roveDir, version)
writeFileSync(join(home.home, ".config/rove/state.json"), JSON.stringify({ "app.lastRunVersion": version, welcomed: true, skillHintSeen: "1" }))
writeFileSync(join(home.home, ".stand-ins/claude"), `#!/bin/bash\nexec node "${join(import.meta.dirname, "away/asks.mjs")}" "$@"\n`, { mode: 0o755 })
const heard = () => (existsSync(join(home.home, "heard.txt")) ? readFileSync(join(home.home, "heard.txt"), "utf8") : "")
const bridge = await startBridge(home)
const browser = await engine.launch()
const shot = async (page: Page, name: string) => {
  if (process.env.ROVE_SHOTS) await page.screenshot({ path: join(process.env.ROVE_SHOTS, `${engine.name()}-${name}.png`) })
}
try {
  for (const width of [1440, 390]) {
    const name = width === 390 ? "阿手" : "阿福"
    const { taskId } = api(home, ["bot-create", "--name", name, "--hello", "你好"]) as { taskId: string }
    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: "dark", locale: "zh-CN", hasTouch: width === 390 })
    await context.addInitScript(() => localStorage.setItem("rove.web.locale", "zh"))
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    try {
      await page.goto(`${bridge.url}`)
      await page.getByRole("button", { name }).filter({ visible: true }).first().click()
      await page.locator("textarea").filter({ visible: true }).first().waitFor()
      api(home, ["send", "--task-id", taskId, "--prompt", "问我两个问题"])
      await page.locator('[data-tp-part="live-menu"]').filter({ visible: true }).waitFor()
      await page.waitForTimeout(600)
      await shot(page, `${width}-asked`)
      const asked = await lookOf(page)
      check(`${width}: asked, the card has its named tabs`, asked.tabs.join() === "年付价格,账单导入", asked.tabs)
      await page.evaluate(watchCards, CARD)
      api(home, ["send", "--task-id", taskId, "--prompt", "登录：已提交"])
      await page.locator('[data-tp-part="gate-ask"]').filter({ visible: true }).waitFor()
      await page.waitForTimeout(400)
      const kept = await lookOf(page)
      await shot(page, `${width}-kept`)
      check(`${width}: a message from a session leaves the card as it was`, JSON.stringify(kept) === JSON.stringify(asked), { asked, kept })
      const seen = await page.evaluate(() => Reflect.get(window, "__cards") as { at: number; cards: number }[])
      check(`${width}: there is one card the whole time`, seen.every(({ cards }) => cards === 1), seen)
      await page.getByText("登录那边提交好了").filter({ visible: true }).first().waitFor()
      await page.waitForTimeout(1200)
      await shot(page, `${width}-said`)
      const words = await page.locator("body").innerText()
      check(`${width}: no step says the question was put off`, !/先留着|之后再答|当时没有回答/.test(words), words.slice(-600))
      const card = page.locator('[data-tp-part="gate-ask"]').filter({ visible: true })
      await card.getByRole("button", { name: "99 元" }).click()
      await card.getByText("支付宝导出的账单要顺手支持吗？").waitFor()
      const second = await lookOf(page)
      check(`${width}: answered, its tab says so and the next one is up`, second.tabs.join() === "✓ 年付价格,账单导入" && second.on === "账单导入", second)
      await card.getByRole("button", { name: "先不用" }).click()
      await card.waitFor({ state: "hidden" })
      for (let i = 0; i < 50 && !/g-\d+ answered[^\n]*先不用/.test(heard()); i++) await page.waitForTimeout(200)
      check(`${width}: both answers reached the bot`, /answered[^\n]*99 元/.test(heard()) && /answered[^\n]*先不用/.test(heard()), heard())
      await page.waitForTimeout(800)
      await shot(page, `${width}-answered`)
    } catch (err) {
      await shot(page, `${width}-stopped`)
      check(`${width}: the walk finished`, false, whereStopped(err))
    }
    await context.close()
    writeFileSync(join(home.home, "heard.txt"), "")
  }
} finally {
  await browser.close()
  await stopBridge(bridge)
  stopHome(home)
  rmSync(root, { recursive: true, force: true })
}
if (failures.length) console.error(`\n${failures.length} failed:\n${failures.join("\n")}`)
process.exit(failures.length ? 1 : 0)

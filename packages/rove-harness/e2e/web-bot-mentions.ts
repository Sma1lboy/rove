import type { Browser, Page } from "@playwright/test"
import { engine, whereStopped } from "./browser.ts"
import { expect } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const HARD = "Fix [checkout] `total` rounding when a coupon and a gift card are used together"
const HARD_LINK = "[Fix \\[checkout\\] \\`total\\` rounding when a coupon and a gift card are used together](rove://session/S-HARD)"
const LOOKS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
} as const
type Look = keyof typeof LOOKS

interface Row {
  id: string
  label: string
  [field: string]: unknown
}

const box = (page: Page) => page.locator('[data-tp-part="transcript"] textarea').filter({ visible: true }).first()
const menu = (page: Page) => page.locator('[data-tp-part="composer-picker"]')
const option = (page: Page, text: string) => menu(page).locator("button").filter({ hasText: text })
const glued = (text: string) =>
  new RegExp(Array.from(text, (char) => char.replace(/[[\]\\.*+?^$(){}|]/, "\\$&")).join("\u2060?"))
const badge = (page: Page, text: string) =>
  page.locator('[data-tp-part="composer-field"] [aria-hidden] > span').filter({ hasText: glued(text) })
const queued = (page: Page) => page.locator('[data-tp-part="composer-queue"]').filter({ visible: true }).locator("li")
const raw = (page: Page) => page.getByText("rove://").filter({ visible: true })

async function open(browser: Browser, origin: string, look: Look, lang: string) {
  const context = await browser.newContext({ ...LOOKS[look], locale: lang === "zh" ? "zh-CN" : "en-US" })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.goto(`${origin}/demo.html?bots`)
  await page.addStyleTag({ content: "[data-demo-load]{display:none!important}" })
  await page.waitForFunction(() => Reflect.get(globalThis, "__roveDemo"))
  await page.evaluate((lang) => {
    const demo = Reflect.get(globalThis, "__roveDemo")
    demo.answer("prefs.set", { key: "locale", value: lang })
    demo.push("prefs", {})
  }, lang)
  await setRows(page, HARD)
  await page.evaluate(() => {
    const socket = Reflect.get(globalThis, "__roveRelay").WebSocket.prototype
    const sent: string[] = []
    Reflect.set(globalThis, "__sent", sent)
    const send = socket.send
    socket.send = function (data: string) {
      const { op, args } = JSON.parse(data)
      if (op === "tab.send") sent.push(args.prompt)
      return send.call(this, data)
    }
  })
  return { page, close: () => context.close() }
}

const setRows = (page: Page, hard: string | null) =>
  page.evaluate((hard) => {
    const demo = Reflect.get(globalThis, "__roveDemo")
    const now = structuredClone(demo.answer("tasks.subscribe"))
    const like = (id: string) => now.tasks.find((row: Row) => row.id === id)
    const kept = now.tasks.filter((row: Row) => !["S-HARD", "C-TWIN", "S-FAR", "S-SOUL"].includes(row.id))
    const twin = { ...like("C-STRIPE"), id: "C-TWIN", parentTaskId: "B-MOMO", repo: like("B-MOMO").repo }
    const base = { ...like("B-W2"), parentTaskId: undefined, dispatcherTaskId: undefined, pr: null }
    const far = { ...base, id: "S-FAR", label: "Offline laptop", machine: { id: "m", label: "laptop", stale: true } }
    const soul = { ...base, id: "S-SOUL", label: "SOUL.md", title: "SOUL.md" }
    const added = hard ? [{ ...base, id: "S-HARD", label: hard, title: hard }] : []
    const next = { ...now, tasks: [...kept, twin, far, soul, ...added] }
    demo.put("tasks.subscribe", next)
    demo.put("files.list", { files: ["SOUL.md", "MEMORY.md", "memory/stripe.md", "memory/open.md"] })
    demo.push("tasks", next)
  }, hard)

async function chat(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name }).filter({ visible: true }).first().click()
  await box(page).waitFor()
}

const lastSent = (page: Page): Promise<string> =>
  page.evaluate(() => (Reflect.get(globalThis, "__sent") as string[]).at(-1) ?? "")

export async function botMentions(browser: Browser, origin: string, look: Look, lang: string, shots?: string): Promise<void> {
  const { page, close } = await open(browser, origin, look, lang)
  const press = (text: string) => (look === "phone" ? option(page, text).first().tap() : option(page, text).first().click())
  const shot = async (name: string) => {
    if (shots) await page.waitForTimeout(400).then(() => page.screenshot({ path: `${shots}/${look}-${name}.png` }))
  }
  try {
    await chat(page, "Alfred")
    await box(page).click()
    await page.keyboard.type("看看@")
    await expect(menu(page)).toBeVisible()
    await shot("menu")
    const names = await menu(page).locator("button").allInnerTexts()
    expect(names.length).toBeLessThanOrEqual(16)
    expect(names.some((name) => name.includes("Alfred"))).toBe(false)
    expect(names.some((name) => name.includes("Offline laptop"))).toBe(false)
    await expect(option(page, "Yuzu").first()).toBeVisible()
    const spot = await menu(page).boundingBox()
    const width = LOOKS[look].viewport.width
    expect(spot && spot.x >= 0 && spot.y >= 0 && spot.x + spot.width <= width).toBe(true)

    if (look === "phone") {
      await page.setViewportSize({ width: 390, height: 460 })
      await expect.poll(async () => (await menu(page).boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(80)
      const [list, field] = [await menu(page).boundingBox(), await box(page).boundingBox()]
      expect(list && field && list.y + list.height <= field.y + 12 && field.y + field.height <= 460).toBe(true)
      await shot("keyboard")
      await page.setViewportSize(LOOKS.phone.viewport)
    }
    await page.keyboard.type("soul")
    await expect(option(page, "SOUL.md")).toHaveCount(2)
    await shot("same-name")
    for (let i = 0; i < "soul".length; i++) await page.keyboard.press("Backspace")
    await page.keyboard.type("stripe")
    await expect(option(page, "Stripe or Adyen fees")).toHaveCount(2)
    await expect(option(page, "Stripe or Adyen fees").filter({ hasText: "Yuzu" })).toHaveCount(1)
    await shot("filter")
    await page.keyboard.press("Escape")
    await expect(menu(page)).toHaveCount(0)
    for (let i = 0; i < "@stripe".length; i++) await page.keyboard.press("Backspace")

    await page.keyboard.type("@stripe")
    await expect(menu(page)).toBeVisible()
    await box(page).evaluate((el) =>
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true })),
    )
    await expect(menu(page)).toBeVisible()
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("ArrowUp")
    await page.keyboard.press("Enter")
    await expect(badge(page, "Stripe or Adyen fees")).toHaveCount(1)
    await page.keyboard.press("Backspace")
    await expect(badge(page, "Stripe or Adyen fees")).toHaveCount(0)
    expect(await box(page).inputValue()).toBe("看看")

    await page.keyboard.type("@coupon")
    await press("Fix [checkout]")
    await expect(badge(page, "Fix [checkout]")).toHaveCount(1)
    await page.keyboard.type("和 @yuz")
    await expect(option(page, "Yuzu").first()).toBeVisible()
    await press("Yuzu")
    await expect(badge(page, "Yuzu")).toHaveCount(1)
    await shot("badges")
    await page.keyboard.press("Enter")
    const wanted = `看看${HARD_LINK} 和 [Yuzu](rove://bot/yuzu)`
    await expect.poll(() => lastSent(page)).toBe(wanted)

    await page.waitForFunction(() => Reflect.get(globalThis, "__roveDemo").liveOf("B-ALFRED", "tab-1")?.followUpsWaiting?.length)
    await page.evaluate(() => {
      const demo = Reflect.get(globalThis, "__roveDemo")
      demo.push("live.update", { taskId: "B-ALFRED", tabId: "tab-1", live: demo.liveOf("B-ALFRED", "tab-1"), at: Date.now() })
    })
    await expect(queued(page).locator('[data-session="S-HARD"]')).toBeVisible()
    await expect(raw(page)).toHaveCount(0)
    await shot("queued")
    await queued(page).getByRole("button", { name: lang === "zh" ? "编辑" : "Edit" }).click()
    await expect(badge(page, "Fix [checkout]")).toHaveCount(1)
    await expect(badge(page, "Yuzu")).toHaveCount(1)
    expect(await box(page).inputValue()).not.toContain("rove://")
  } finally {
    await close()
  }

  const idle = await open(browser, origin, look, lang)
  try {
    const { page } = idle
    await chat(page, "Yuzu")
    await box(page).click()
    await page.keyboard.type("@coupon")
    await expect(option(page, "Fix [checkout]").first()).toBeVisible()
    await page.keyboard.press("Enter")
    await page.keyboard.type("卡在哪了？")
    await page.keyboard.press("Enter")
    await expect.poll(() => lastSent(page)).toBe(`${HARD_LINK} 卡在哪了？`)
    const bubble = page.locator('[data-tp-part="unsent"]').filter({ hasText: "卡在哪了" })
    await expect(bubble.locator('[data-session="S-HARD"]')).toBeVisible()
    await expect(raw(page)).toHaveCount(0)
    if (shots) await page.waitForTimeout(600).then(() => page.screenshot({ path: `${shots}/${look}-bubble.png` }))
    await setRows(page, null)
    await expect(bubble.locator("[data-session]")).toHaveCount(0)
    await expect(bubble).toContainText(HARD)
    await expect(raw(page)).toHaveCount(0)
  } finally {
    await idle.close()
  }
}

if (import.meta.main) {
  const site = await openWebSite(process.env.ROVE_BOT_MENTIONS_URL)
  const browser = await engine.launch()
  const failures: string[] = []
  for (const look of ["desktop", "phone"] as const)
    await botMentions(browser, site.origin, look, process.env.ROVE_WALK_LANG ?? "en", process.env.ROVE_BOT_MENTIONS_SHOTS).catch(
      (err) => failures.push(`bot mentions, ${look}: ${whereStopped(err)}\n${(err as Error).stack ?? ""}`),
    )
  await browser.close()
  site.close()
  console.log(failures.length ? failures.join("\n") : "bot mentions: a picked session reaches the bot by id and shows as a badge")
  process.exit(failures.length ? 1 : 0)
}

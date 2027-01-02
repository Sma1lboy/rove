import type { Browser, Page } from "@playwright/test"
import { engine, whereStopped } from "./browser.ts"
import { expect, step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const LOOKS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
} as const
type Look = keyof typeof LOOKS

interface Row {
  id: string
  [field: string]: unknown
}

const WORDS = {
  en: { view: "Group and sort", entry: "Bots on other computers" },
  zh: { view: "分组和排序", entry: "其他电脑上的 Bot" },
}

const pair = (page: Page) =>
  page.evaluate(() => {
    const demo = Reflect.get(globalThis, "__roveDemo")
    const now = structuredClone(demo.answer("tasks.subscribe"))
    const like = (id: string) => now.tasks.find((row: Row) => row.id === id)
    const on = (id: string) => ({ id, label: id })
    const bot = (id: string, name: string, machine: string) => ({
      ...like("B-MOMO"),
      id,
      label: name,
      title: name,
      repo: `/Users/demo/.rove/bots/${name.toLowerCase()}`,
      machine: on(machine),
    })
    const work = {
      ...like("B-W2"),
      id: "S-FAR",
      label: "Tune the import job",
      title: "Tune the import job",
      parentTaskId: "B-FAR-1",
      dispatcherTaskId: undefined,
      pr: null,
      machine: on("studio-mac"),
    }
    const next = {
      ...now,
      tasks: [...now.tasks, bot("B-FAR-1", "Studio helper", "studio-mac"), bot("B-FAR-2", "Laptop helper", "old-laptop"), work],
    }
    demo.put("machines.list", {
      machines: ["studio-mac", "old-laptop"].map((alias) => ({ alias, hostLabel: alias, state: "online" })),
    })
    demo.put("tasks.subscribe", next)
    demo.push("machines", {})
    demo.push("tasks", next)
  })

async function farBots(browser: Browser, origin: string, look: Look, lang: "en" | "zh", shots?: string): Promise<void> {
  const context = await browser.newContext({ ...LOOKS[look], locale: lang === "zh" ? "zh-CN" : "en-US" })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const words = WORDS[lang]
  const rail = page.locator("[data-rail-body]")
  const shot = async (name: string) => {
    if (shots) await page.waitForTimeout(500).then(() => page.screenshot({ path: `${shots}/${look}-${name}.png` }))
  }
  const press = (target: ReturnType<Page["locator"]>) => (look === "phone" ? target.tap() : target.click())
  const toggle = async () => {
    const view = rail.getByRole("button", { name: words.view }).first()
    if (look === "desktop") await rail.locator("h2").first().hover()
    await press(view)
    await shot("menu")
    await press(page.getByText(words.entry, { exact: true }).filter({ visible: true }).first())
  }
  try {
    await page.goto(`${origin}/demo.html?bots`)
    await page.addStyleTag({ content: "[data-demo-load]{display:none!important}" })
    await page.waitForFunction(() => Reflect.get(globalThis, "__roveDemo"))
    await page.evaluate((lang) => {
      const demo = Reflect.get(globalThis, "__roveDemo")
      demo.answer("prefs.set", { key: "locale", value: lang })
      demo.push("prefs", {})
    }, lang)
    await rail.getByText("Alfred", { exact: true }).first().waitFor()
    await pair(page)
    await rail.getByText("Tune the import job").first().waitFor()
    await shot("sidebar")
    step()
    await expect(rail.getByText(/Studio helper|Laptop helper/)).toHaveCount(0)
    step()
    await toggle()
    await expect(rail.getByText("Studio helper", { exact: true }).first()).toBeVisible()
    await expect(rail.getByText("Laptop helper", { exact: true }).first()).toBeVisible()
    await page.keyboard.press("Escape")
    await shot("listed")
    step()
    await press(rail.getByText("Studio helper", { exact: true }).first())
    const box = page.locator('[data-tp-part="transcript"] textarea').filter({ visible: true }).first()
    await box.waitFor()
    await page.evaluate(() => {
      const demo = Reflect.get(globalThis, "__roveDemo")
      demo.answer("prefs.set", { key: "railFarBots", value: false })
      demo.push("prefs", {})
    })
    await expect(rail.getByText(/Studio helper|Laptop helper/)).toHaveCount(0)
    await expect(box).toBeVisible()
    step()
    await box.click()
    await page.keyboard.type("@helper")
    await page.waitForTimeout(300)
    await expect(page.locator('[data-tp-part="composer-picker"]').getByText("Laptop helper")).toHaveCount(0)
  } finally {
    await context.close()
  }
}

if (import.meta.main) {
  const site = await openWebSite(process.env.ROVE_FAR_BOTS_URL)
  const browser = await engine.launch()
  const failures: string[] = []
  const lang = process.env.ROVE_WALK_LANG === "zh" ? "zh" : "en"
  for (const look of ["desktop", "phone"] as const)
    await farBots(browser, site.origin, look, lang, process.env.ROVE_FAR_BOTS_SHOTS).catch((err) =>
      failures.push(`far bots, ${look}: ${whereStopped(err)}\n${(err as Error).stack ?? ""}`),
    )
  await browser.close()
  site.close()
  console.log(failures.length ? failures.join("\n") : "far bots: bots of other computers are listed only when asked for")
  process.exit(failures.length ? 1 : 0)
}

import { mkdirSync } from "node:fs"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { engine } from "./browser.ts"
import { expect } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const out = process.env.WALK_OUT ? join(process.env.WALK_OUT, `engine-before-${engine.name()}`) : process.env.ROVE_ENGINE_PICK_SHOTS
if (out) mkdirSync(out, { recursive: true })
const site = await openWebSite(process.env.ROVE_ENGINE_PICK_URL)
const browser = await engine.launch()

interface Sent {
  readonly op: string
  readonly args: Record<string, unknown>
}

async function open(name: "desktop" | "phone", dark = false) {
  const phone = name === "phone"
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    hasTouch: phone,
    colorScheme: dark ? "dark" : "light",
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.addInitScript(() => {
    const sent: unknown[] = []
    Reflect.set(window, "__sent", sent)
    const { parse } = JSON
    JSON.parse = function (text: string, reviver?: (k: string, v: unknown) => unknown) {
      const v = parse.call(this, text, reviver)
      if (v && typeof v.op === "string" && typeof v.id === "number") sent.push({ op: v.op, args: v.args })
      return v
    }
  })
  await page.goto(`${site.origin}/demo.html?bots`)
  await page.addStyleTag({ content: "[data-demo-load]{display:none!important}" })
  await page.waitForFunction(() => Reflect.get(globalThis, "__roveDemo"))
  await page.getByText("Retry failed charges", { exact: true }).filter({ visible: true }).first().waitFor()
  const settled = () =>
    page.waitForFunction(() =>
      document
        .getAnimations()
        .every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY),
    )
  return {
    page,
    phone,
    settled,
    async whole() {
      await settled()
      const box = await panel(page).boundingBox()
      const view = page.viewportSize()
      if (!box || !view) throw new Error("no engine panel")
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(view.width)
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.y + box.height).toBeLessThanOrEqual(view.height)
      if (phone) return
      const hidden = await panel(page)
        .locator("> div")
        .first()
        .evaluate((el) => el.scrollHeight - el.clientHeight)
      expect(hidden).toBeLessThanOrEqual(1)
    },
    close: () => context.close(),
    async shoot(what: string) {
      await settled()
      if (out) await page.screenshot({ path: join(out, `${what}-${name}${dark ? "-dark" : ""}.png`) })
    },
    last: (op: string) =>
      page.evaluate(
        (op) => (Reflect.get(window, "__sent") as Sent[]).filter((one) => one.op === op).at(-1)?.args ?? null,
        op,
      ),
  }
}

type View = Awaited<ReturnType<typeof open>>

const chip = (page: Page, field: string) => page.locator(`[data-field="${field}"]`).filter({ visible: true }).first()
const panel = (page: Page) => page.locator("[data-engine-panel]").filter({ visible: true })
const pick = (page: Page, group: string, name: string) =>
  panel(page).locator(`[data-field="${group}"]`).getByRole("radio", { name, exact: true }).click()
const session = async (page: Page, name: string) => {
  await page.getByText(name, { exact: true }).filter({ visible: true }).first().click()
  const engines = chip(page, "chat-engine")
  if (await engines.waitFor({ timeout: 2_000 }).then(() => true, () => false)) return
  const views = page.getByRole("button", { name: /^Views/ }).filter({ visible: true })
  if (await views.count()) await views.first().click()
  const named = { name: "Chat", exact: true } as const
  await page
    .getByRole("button", named)
    .or(page.getByRole("menuitemradio", named))
    .or(page.getByRole("menuitem", named))
    .filter({ visible: true })
    .first()
    .click()
  await engines.waitFor()
}

async function newSession({ page, phone, shoot }: View): Promise<void> {
  if (phone) await page.locator("[data-tab=new]").click()
  await page.locator("form textarea").filter({ visible: true }).fill("Add a health endpoint")
  await chip(page, "repo").click()
  await page.getByRole("option", { name: "payments-api" }).click()
  await chip(page, "engine").click()
  await shoot("new-session")
}

async function running({ page, phone, shoot }: View): Promise<void> {
  if (phone) await page.locator("[data-tab=sessions]").click()
  await session(page, "Add pagination to invoices")
  await chip(page, "chat-engine").click()
  await shoot("running")
}

async function bot({ page, phone, shoot, settled }: View): Promise<void> {
  if (phone) {
    await page.locator("[data-tab=bots]").click()
    await page.getByText("New bot", { exact: true }).filter({ visible: true }).first().waitFor()
    await settled()
  }
  await session(page, "Alfred")
  await chip(page, "chat-engine").click()
  await shoot("bot")
}

async function openPage({ page, phone, settled }: View, name: string, add: string): Promise<void> {
  if (phone) {
    await page.locator("[data-tab=more]").click()
    await settled()
  }
  await page.getByText(name, { exact: true }).filter({ visible: true }).first().click()
  await settled()
  await page.getByRole("button", { name: add }).filter({ visible: true }).first().click()
}

async function kanban(view: View): Promise<void> {
  await openPage(view, "Kanban", "New issue")
  const engines = view.page.getByRole("dialog").getByText("Engine", { exact: true }).first()
  if (view.phone) await engines.scrollIntoViewIfNeeded()
  await view.shoot("kanban")
}

async function routine(view: View): Promise<void> {
  await openPage(view, "Routines", "New routine")
  const engines = view.page.getByRole("dialog").getByText("Engine", { exact: true }).first()
  await engines.scrollIntoViewIfNeeded()
  await view.shoot("routine")
}

const failed: string[] = []
for (const name of ["desktop", "phone"] as const) {
  for (const walk of [newSession, running, bot, kanban, routine]) {
    const view = await open(name)
    try {
      await walk(view)
    } catch (err) {
      await view.shoot(`failed-${walk.name}`).catch(() => {})
      failed.push(`${name} ${walk.name}: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      await view.close()
    }
  }
}
await browser.close()
site.close()
if (failed.length > 0) throw new Error(failed.join("\n\n"))

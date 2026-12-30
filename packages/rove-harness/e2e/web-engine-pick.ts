import { mkdirSync } from "node:fs"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { engine } from "./browser.ts"
import { expect } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const out = process.env.WALK_OUT ? join(process.env.WALK_OUT, `engine-pick-${engine.name()}`) : process.env.ROVE_ENGINE_PICK_SHOTS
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
    async whole(roomy = true) {
      await settled()
      const box = await panel(page).boundingBox()
      const view = page.viewportSize()
      if (!box || !view) throw new Error("no engine panel")
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(view.width)
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.y + box.height).toBeLessThanOrEqual(view.height)
      if (phone) return
      if (!roomy) return expect(row(page, "effort")).toBeInViewport({ ratio: 1 })
      const hidden = await panel(page).evaluate((el) =>
        Math.max(...[...el.querySelectorAll("div")].map((part) => part.scrollHeight - part.clientHeight)),
      )
      expect(hidden).toBeLessThanOrEqual(1)
    },
    close: () => context.close(),
    async shoot(what: string) {
      if (phone) await page.mouse.move(0, 0)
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
const option = (page: Page, name: string) => panel(page).getByRole("option", { name, exact: true })
const row = (page: Page, field: "model" | "effort") => panel(page).locator(`button[data-field="${field}"]`)
const set = async (page: Page, field: "model" | "effort", name: string) => {
  await row(page, field).click()
  await option(page, name).click()
  await expect(row(page, field)).toContainText(name)
}
const session = async (page: Page, name: string) => {
  await page.getByText(name, { exact: true }).filter({ visible: true }).first().click()
  const engines = chip(page, "chat-engine")
  if (await engines.waitFor({ timeout: 2_000 }).then(() => true, () => false)) return
  const views = page.getByRole("button", { name: /^Views/ }).filter({ visible: true })
  if (await views.count()) await views.first().click()
  const named = { name: "Chat", exact: true } as const
  await page
    .getByRole("button", named)
    .or(page.getByRole("tab", named))
    .or(page.getByRole("menuitemradio", named))
    .or(page.getByRole("menuitem", named))
    .filter({ visible: true })
    .first()
    .click()
  await engines.waitFor()
}

async function newSession({ page, phone, shoot, last, whole }: View): Promise<void> {
  if (phone) await page.locator("[data-tab=new]").click()
  await page.locator("form textarea").filter({ visible: true }).fill("Add a health endpoint")
  await chip(page, "repo").click()
  await page.getByRole("option", { name: "payments-api" }).click()
  await chip(page, "engine").click()
  await whole()
  await shoot("new-session")
  await option(page, "Codex").click()
  await row(page, "model").click()
  await expect(option(page, "gpt-6-astra")).toBeVisible()
  await shoot("new-session-model")
  await option(page, "gpt-6-astra").click()
  await row(page, "effort").click()
  await expect(option(page, "high")).toBeVisible()
  await shoot("new-session-effort")
  await page.keyboard.press("Escape")
  await set(page, "effort", "high")
  await whole()
  await shoot("new-session-picked")
  await page.keyboard.press("Escape")
  await expect(panel(page)).toHaveCount(0)
  await expect(chip(page, "engine")).toHaveAccessibleName("Codex · gpt-6-astra · high")
  const cut = await chip(page, "engine")
    .locator("[data-engine-name]")
    .evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(cut).toBeLessThanOrEqual(1)
  await shoot("new-session-chip")
  await chip(page, "engine").click()
  await option(page, "Kimi").click()
  await expect(row(page, "model")).toBeVisible()
  await expect(row(page, "effort")).toHaveCount(0)
  await row(page, "model").click()
  await panel(page).getByRole("combobox").fill("kimi-next")
  await panel(page).getByRole("option", { name: "Use “kimi-next”" }).click()
  await expect(row(page, "model")).toContainText("kimi-next")
  await row(page, "model").click()
  await option(page, "default").click()
  await panel(page).getByRole("button", { name: "Compare engines" }).click()
  await option(page, "Codex").click()
  await option(page, "Claude").click()
  await expect(panel(page).locator('[data-field="compare-codex"]')).toContainText("gpt-6-astra · high")
  await shoot("new-session-compare")
  await panel(page).locator('[data-field="compare-codex"]').click()
  await expect(row(page, "effort")).toContainText("high")
  await shoot("new-session-compare-one")
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  if (!phone) {
    await page.locator("form textarea").filter({ visible: true }).press("Enter")
    await expect.poll(() => last("task.spawn")).toMatchObject({
      agentModels: { codex: "gpt-6-astra" },
      agentEfforts: { codex: "high" },
    })
  }
}

const nothingSaid = async (page: Page) => {
  await expect(page.locator("[data-pill-toast]")).toHaveCount(0)
  await expect(panel(page).getByRole("button", { name: /restart|switch|apply/i })).toHaveCount(0)
}

async function running({ page, phone, shoot, last, whole }: View): Promise<void> {
  if (phone) await page.locator("[data-tab=sessions]").click()
  await session(page, "Add pagination to invoices")
  await chip(page, "chat-engine").click()
  await whole()
  await shoot("running-menu")
  await set(page, "effort", "high")
  await expect.poll(() => last("tab.setEngine")).toEqual({ taskId: "T-WORK", tabId: "tab-1", effort: "high" })
  await nothingSaid(page)
  await whole()
  await shoot("running")
  await row(page, "model").click()
  await option(page, "gpt-6-astra").click()
  await expect(panel(page)).toHaveCount(0)
  await expect.poll(() => last("tab.setEngine")).toEqual({ taskId: "T-WORK", tabId: "tab-1", model: "gpt-6-astra" })
  await expect(chip(page, "chat-engine")).toHaveAccessibleName("Codex · gpt-6-astra · high")
  await nothingSaid(page)
  await shoot("running-picked")
  await page.reload()
  await page.waitForFunction(() => Reflect.get(globalThis, "__roveDemo"))
  const queued = async (waits: string) => {
    await page.evaluate(
      (waits) =>
        Reflect.get(globalThis, "__roveDemo").put("queue.list", {
          items: [
            { id: "q-1", taskId: "T-WORK", tabId: "tab-1", text: "", at: 0, waits, restart: { effort: "high" } },
            { id: "q-2", taskId: "T-WORK", tabId: "tab-1", text: "Then update the client docs", at: 0, waits: "line" },
          ],
        }),
      waits,
    )
  }
  await queued("turn")
  if (phone) await chip(page, "chat-engine").waitFor()
  else await session(page, "Add pagination to invoices")
  const rows = page.locator('[data-tp-part="composer-queue"]').filter({ visible: true }).locator("li")
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText("Then update the client docs")
  await shoot("queued-turn")
  await queued("commands")
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText("Waits for running commands")
  await expect(rows.first()).toContainText("Switch to high effort")
  await expect(rows.first().getByRole("button")).toHaveCount(1)
  await expect(rows.nth(1).getByRole("button")).toHaveCount(2)
  await shoot("queued-held-up")
}

async function idle({ page, phone, shoot, last }: View): Promise<void> {
  await session(page, "Retry failed charges")
  await chip(page, "chat-engine").click()
  await expect(row(page, "model")).toContainText("gpt-6-astra")
  await expect(row(page, "effort")).toContainText("high")
  await option(page, "Claude").click()
  await set(page, "model", "Opus")
  await expect(panel(page).getByRole("button", { name: "Continue in Claude" })).toBeEnabled()
  await shoot("idle-other-engine")
  await option(page, "Codex").click()
  await expect(panel(page).getByRole("button", { name: "Continue in Claude" })).toHaveCount(0)
  await row(page, "model").click()
  await shoot("idle-models")
  await option(page, "default").click()
  await expect.poll(() => last("tab.setEngine")).toEqual({ taskId: "T-LAND", tabId: "tab-1", model: "" })
  await expect(panel(page)).toHaveCount(0)
  await nothingSaid(page)
  await shoot("idle-picked")
  if (phone) return
  await chip(page, "chat-engine").click()
  await row(page, "effort").click()
  await expect(option(page, "high")).toBeVisible()
  for (const key of ["ArrowUp", "ArrowUp"]) await page.keyboard.press(key)
  expect(await last("tab.setEngine")).toEqual({ taskId: "T-LAND", tabId: "tab-1", model: "" })
  await page.keyboard.press("Enter")
  await expect.poll(() => last("tab.setEngine")).toMatchObject({ effort: "low" })
  await expect(row(page, "effort")).toContainText("low")
  await row(page, "effort").click()
  await expect(option(page, "low")).toBeVisible()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Space")
  await expect.poll(() => last("tab.setEngine")).toMatchObject({ effort: "medium" })
  await page.keyboard.press("Escape")
  await chip(page, "chat-engine").click()
  await page.keyboard.press("Tab")
  await expect(panel(page).locator(":focus")).toHaveCount(1)
}

async function bot({ page, phone, shoot, last, whole, settled }: View): Promise<void> {
  await page.evaluate(() =>
    Reflect.get(globalThis, "__roveDemo").put("bots.sessions", {
      sessions: [
        { sessionId: "s-3", engine: "claude", at: Date.now() - 3_600_000, said: "Watch the refund queue", current: true },
        { sessionId: "s-2", engine: "codex", at: Date.now() - 90_000_000, said: "Tidy the release notes", current: false },
      ],
    }),
  )
  if (phone) {
    await page.locator("[data-tab=bots]").click()
    await page.getByText("New bot", { exact: true }).filter({ visible: true }).first().waitFor()
    await settled()
  }
  await session(page, "Alfred")
  await chip(page, "chat-engine").click()
  await whole()
  await shoot("bot")
  await set(page, "effort", "high")
  await nothingSaid(page)
  await expect.poll(() => last("bots.setEffort")).toMatchObject({ taskId: "B-ALFRED", effort: "high" })
  await option(page, "Codex").click()
  await set(page, "model", "gpt-6-astra")
  await shoot("bot-other-engine")
  await panel(page).getByRole("button", { name: "Switch to Codex" }).click()
  await expect.poll(() => last("bots.setEngine")).toMatchObject({ engine: "codex", model: "gpt-6-astra" })
  await expect(panel(page)).toHaveCount(0)
  await chip(page, "chat-engine").click()
  await panel(page).getByRole("option", { name: /^Magpie/ }).click()
  await expect(panel(page).getByRole("button", { name: "Switch to Magpie" })).toBeDisabled()
  await panel(page).getByRole("button", { name: "Earlier conversations" }).click()
  await page.getByText("Tidy the release notes").waitFor()
  await shoot("bot-sessions")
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
  const { page, shoot, whole } = view
  await chip(page, "engine").scrollIntoViewIfNeeded()
  await shoot("kanban")
  await chip(page, "engine").click()
  await option(page, "Codex").click()
  await set(page, "effort", "high")
  await whole(false)
  await shoot("kanban-menu")
}

async function routine(view: View): Promise<void> {
  const { page, shoot, whole } = view
  await openPage(view, "Routines", "New routine")
  await chip(page, "engine").click()
  await option(page, "Claude").click()
  await whole(false)
  await shoot("routine")
}

async function routineEngine({ page, phone, settled, shoot }: View): Promise<void> {
  if (phone) {
    await page.locator("[data-tab=more]").click()
    await settled()
  }
  await page.getByText("Routines", { exact: true }).filter({ visible: true }).first().click()
  await settled()
  await page.getByText("docs link check", { exact: true }).filter({ visible: true }).first().click()
  await settled()
  await page.getByRole("button", { name: "Change", exact: true }).filter({ visible: true }).first().click()
  await option(page, "Codex").click()
  await set(page, "effort", "high")
  await expect(row(page, "effort")).toContainText("high")
  await shoot("routine-engine")
}

const failed: string[] = []
for (const name of ["desktop", "phone"] as const) {
  for (const walk of [newSession, running, idle, bot, kanban, routine, routineEngine]) {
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
const dark = await open("desktop", true)
await running(dark).catch((err) => failed.push(`dark running: ${err instanceof Error ? err.message : String(err)}`))
await dark.close()
await browser.close()
site.close()
if (failed.length > 0) throw new Error(failed.join("\n\n"))
console.log("engine picker: one list for engine, model and effort")

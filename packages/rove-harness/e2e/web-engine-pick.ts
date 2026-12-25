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
    async whole() {
      await settled()
      const box = await panel(page).boundingBox()
      const view = page.viewportSize()
      if (!box || !view) throw new Error("no engine panel")
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(view.width)
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.y + box.height).toBeLessThanOrEqual(view.height)
      const hidden = await panel(page)
        .locator("> div")
        .first()
        .evaluate((el) => el.scrollHeight - el.clientHeight)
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

async function newSession({ page, phone, shoot, last, whole }: View): Promise<void> {
  if (phone) await page.locator("[data-tab=new]").click()
  await page.locator("form textarea").filter({ visible: true }).fill("Add a health endpoint")
  await chip(page, "repo").click()
  await page.getByRole("option", { name: "payments-api" }).click()
  await chip(page, "engine").click()
  await whole()
  await shoot("new-session")
  await pick(page, "engines", "Codex")
  await pick(page, "models", "gpt-6-astra")
  await pick(page, "effort", "high")
  await shoot("new-session-picked")
  await panel(page).getByRole("textbox").fill("5.6")
  await shoot("new-session-search")
  await page.keyboard.press("Escape")
  await expect(panel(page).getByRole("textbox")).toHaveValue("")
  await page.keyboard.press("Escape")
  await expect(panel(page)).toHaveCount(0)
  await expect(chip(page, "engine")).toHaveAccessibleName("Codex · gpt-6-astra · high")
  const cut = await chip(page, "engine")
    .locator("[data-engine-name]")
    .evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(cut).toBeLessThanOrEqual(1)
  await shoot("new-session-chip")
  await chip(page, "engine").click()
  await pick(page, "engines", "Kimi")
  await expect(panel(page)).toContainText("This engine has no effort setting.")
  await shoot("new-session-no-effort")
  await panel(page).getByRole("button", { name: "Compare engines" }).click()
  await panel(page).getByRole("checkbox", { name: "Codex", exact: true }).click()
  await panel(page).getByRole("checkbox", { name: "Claude", exact: true }).click()
  await shoot("new-session-compare")
  await expect(panel(page).locator('[data-engine="codex"] [data-field="effort"] [aria-checked="true"]')).toHaveText("high")
  await page.keyboard.press("Escape")
  if (!phone) {
    await page.locator("form textarea").filter({ visible: true }).press("Enter")
    await expect.poll(() => last("task.spawn")).toMatchObject({
      agentModels: { codex: "gpt-6-astra" },
      agentEfforts: { codex: "high" },
    })
  }
}

async function running({ page, phone, shoot, last, whole }: View): Promise<void> {
  if (phone) await page.locator("[data-tab=sessions]").click()
  await session(page, "Add pagination to invoices")
  await chip(page, "chat-engine").click()
  await whole()
  const after = panel(page).getByRole("button", { name: "Restart after this answer" })
  await expect(after).toBeDisabled()
  await pick(page, "effort", "high")
  await shoot("running")
  await panel(page).getByRole("button", { name: "Restart now" }).click()
  await expect(panel(page).getByRole("button", { name: "Stop and restart" })).toBeEnabled()
  await shoot("running-now")
  await panel(page).getByRole("button", { name: "Cancel" }).click()
  await after.click()
  await expect(panel(page)).toHaveCount(0)
  await expect.poll(() => last("tab.setEngine")).toEqual({
    taskId: "T-WORK",
    tabId: "tab-1",
    effort: "high",
    when: "after-turn",
  })
  await page.reload()
  await page.waitForFunction(() => Reflect.get(globalThis, "__roveDemo"))
  await page.evaluate(() =>
    Reflect.get(globalThis, "__roveDemo").put("queue.list", {
      items: [
        { id: "q-1", taskId: "T-WORK", tabId: "tab-1", text: "", at: 0, waits: "turn", restart: { effort: "high" } },
        { id: "q-2", taskId: "T-WORK", tabId: "tab-1", text: "Then update the client docs", at: 0, waits: "line" },
      ],
    }),
  )
  if (phone) await chip(page, "chat-engine").waitFor()
  else await session(page, "Add pagination to invoices")
  const rows = page.locator('[data-tp-part="composer-queue"]').filter({ visible: true }).locator("li")
  await expect(rows.first()).toContainText("Restart on high effort")
  await expect(rows.first().getByRole("button")).toHaveCount(1)
  await expect(rows.nth(1).getByRole("button")).toHaveCount(2)
  await shoot("queued-restart")
}

async function idle({ page, phone, shoot, last }: View): Promise<void> {
  await session(page, "Retry failed charges")
  await chip(page, "chat-engine").click()
  await expect(panel(page).locator('[data-field="models"] [aria-checked="true"]')).toHaveText("gpt-6-astra")
  await expect(panel(page).locator('[data-field="effort"] [aria-checked="true"]')).toHaveText("high")
  await shoot("idle")
  await pick(page, "engines", "Claude")
  await pick(page, "models", "Opus")
  await expect(panel(page).getByRole("button", { name: "Continue in Claude" })).toBeEnabled()
  await shoot("idle-other-engine")
  await pick(page, "engines", "Codex")
  await pick(page, "models", "Default")
  await panel(page).getByRole("button", { name: "Apply and restart" }).click()
  await expect.poll(() => last("tab.setEngine")).toMatchObject({ taskId: "T-LAND", model: "" })
  await expect(panel(page)).toHaveCount(0)
  if (phone) return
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
  await pick(page, "effort", "high")
  await panel(page).getByRole("button", { name: "Apply", exact: true }).click()
  await expect.poll(() => last("bots.setEffort")).toMatchObject({ taskId: "B-ALFRED", effort: "high" })
  await expect(panel(page)).toHaveCount(0)
  await chip(page, "chat-engine").click()
  await pick(page, "engines", "Codex")
  await pick(page, "models", "gpt-6-astra")
  await shoot("bot-other-engine")
  await panel(page).getByRole("button", { name: "Switch to Codex" }).click()
  await expect.poll(() => last("bots.setEngine")).toMatchObject({ engine: "codex", model: "gpt-6-astra" })
  await expect(panel(page)).toHaveCount(0)
  await chip(page, "chat-engine").click()
  await pick(page, "engines", "Magpie")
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
  const effort = view.page.getByRole("dialog").locator('[data-field="effort"]')
  await expect(effort).toBeVisible()
  if (view.phone) await effort.scrollIntoViewIfNeeded()
  await view.shoot("kanban")
}

async function routine(view: View): Promise<void> {
  const { page, shoot, whole } = view
  await openPage(view, "Routines", "New routine")
  await chip(page, "engine").click()
  await pick(page, "engines", "Claude")
  await whole()
  await shoot("routine")
}

const failed: string[] = []
for (const name of ["desktop", "phone"] as const) {
  for (const walk of [newSession, running, idle, bot, kanban, routine]) {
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
console.log("engine picker: engine, model and effort on one panel in every place that starts or changes a session")

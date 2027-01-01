import type { Page } from "@playwright/test"
import { engine, whereStopped } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const failures: string[] = []
const check = (ok: boolean, what: string) => {
  step()
  if (!ok) failures.push(what)
}

const site = await openWebSite(process.env.ROVE_RAIL_KEYS_URL)
const browser = await engine.launch()

const inbox = (page: Page) => page.locator(".inbox-chip").filter({ visible: true }).first()
const dialog = (page: Page) => page.getByRole("dialog", { name: "Inbox" })
const ringed = (page: Page) =>
  page.evaluate(() => ({
    rows: [...document.querySelectorAll<HTMLElement>("[data-rail-body] *")]
      .filter((el) => getComputedStyle(el).boxShadow.includes("inset"))
      .map((el) => el.textContent?.trim() ?? ""),
    buttons: [...document.querySelectorAll("button:focus-visible")].map((el) => el.textContent?.trim() ?? ""),
  }))
const opened = (page: Page, title: string) =>
  page
    .locator("[data-rail-body] .bg-selected", { hasText: title })
    .first()
    .waitFor({ timeout: 4000 })
    .then(() => true, () => false)
const row = (page: Page, title: string) => page.locator("[data-rail-body] button", { hasText: title }).first()

async function visit(run: (page: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  try {
    await page.goto(`${site.origin}/demo.html?bots`)
    await page.getByText("payments-api").first().waitFor()
    await page.addStyleTag({ content: "[data-demo-load] { display: none }" })
    await page.waitForFunction(() => document.activeElement?.tagName === "TEXTAREA")
    await run(page)
  } catch (err) {
    failures.push(whereStopped(err))
  } finally {
    await context.close()
  }
}

await visit(async (page) => {
  await inbox(page).focus()
  await page.keyboard.press("Enter")
  const shown = await dialog(page)
    .waitFor({ timeout: 4000 })
    .then(() => true, () => false)
  check(shown, "Enter on the Inbox button did not open the Inbox")
  if (!shown) return
  await page.keyboard.press("Escape")
  await dialog(page).waitFor({ state: "detached" })
  await page.waitForFunction(() => document.activeElement?.matches(".inbox-chip"))
  await page.waitForTimeout(100)
  const after = await ringed(page)
  check(after.buttons.length === 1 && after.rows.length === 0, `after Escape two places look focused: ${JSON.stringify(after)}`)
  await page.keyboard.press("ArrowDown")
  const moved = await ringed(page)
  check(moved.rows.length === 1 && moved.buttons.length === 0, `an arrow key did not take the focus to the list: ${JSON.stringify(moved)}`)
})

await visit(async (page) => {
  await row(page, "Shared workspaces").focus()
  await page.keyboard.press("Enter")
  check(await opened(page, "Shared workspaces"), "Enter on a focused row opened another row")
})

await visit(async (page) => {
  await row(page, "Shared workspaces").focus()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  check(await opened(page, "Stripe or Adyen fees"), "an arrow key from a focused row, then Enter, did not open the next row")
})

await visit(async (page) => {
  await inbox(page).click()
  await dialog(page).waitFor()
  const last = dialog(page).locator("li").last()
  await last.hover()
  await last.getByRole("button", { name: "Handled" }).hover()
  await page.locator('#rove-tip[data-open="true"]').waitFor()
  await page.waitForFunction(() => document.querySelector("#rove-tip")?.getAnimations().length === 0)
  const tip = await page.locator("#rove-tip").boundingBox()
  const box = await dialog(page).boundingBox()
  const inside = !!tip && !!box && tip.x >= box.x && tip.y >= box.y && tip.x + tip.width <= box.x + box.width && tip.y + tip.height <= box.y + box.height
  check(inside, `the tip of the last row leaves the Inbox: ${JSON.stringify({ tip, box })}`)
  await dialog(page).getByRole("button", { name: "Close" }).click()
  await dialog(page).waitFor({ state: "detached" })
  const after = await ringed(page)
  check(after.buttons.length + after.rows.length === 0, `closing the Inbox with the pointer left a ring: ${JSON.stringify(after)}`)
})

await visit(async (page) => {
  await inbox(page).focus()
  await page.keyboard.press("Enter")
  await dialog(page).waitFor()
  await page.mouse.move(2, 2)
  const last = dialog(page).locator("li").last()
  const handled = last.getByRole("button", { name: "Handled" })
  check(!(await handled.isVisible()), "a row's buttons show before the row has the pointer or the focus")
  await last.locator("[data-inbox-main]").focus()
  const shown = await handled.waitFor({ timeout: 2000 }).then(() => true, () => false)
  check(shown, "a row with the focus does not show its buttons")
  const held = () => last.evaluate((el) => el.contains(document.activeElement) && !document.activeElement?.matches("[data-inbox-main]"))
  await page.keyboard.press("Tab")
  if (!(await held())) {
    await last.locator("[data-inbox-main]").focus()
    await page.keyboard.press("Alt+Tab")
  }
  check((await held()) && (await handled.isVisible()), "Tab from a row does not reach its buttons, or hides them")
})

await browser.close()
site.close()
if (failures.length) {
  console.error(failures.join("\n"))
  process.exit(1)
}
console.log("sidebar keys: Enter presses the focused button, one place looks focused, Tab reaches a row's hidden buttons, and tips stay inside their dialog")

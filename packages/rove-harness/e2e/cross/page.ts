import type { Page } from "@playwright/test"
import { editor, until } from "../docs/stand.ts"

export async function leaveBox(page: Page): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.waitForTimeout(250)
    if (await page.evaluate(() => document.activeElement === document.body)) return
  }
}

export const ENGINE = process.env.ROVE_WALK_BROWSER ?? "chromium"
export const long = (word: string) => Array.from({ length: 400 }, (_, i) => (i === 199 ? `export const ${word} = 200` : `export const v${i + 1} = ${i + 1}`)).join("\n")
export const conflict = (page: Page) => page.locator("[data-text-conflict]").filter({ visible: true })
export const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter({ visible: true }).first()
export const panel = (page: Page) => page.locator("section[data-kind='browser']").filter({ visible: true })
export const field = (page: Page) => page.locator('input[aria-label="Search text in files"]').filter({ visible: true })
export const shown = async (page: Page) => ((await panel(page).first().innerText().catch(() => "")) || "").replace(/\s+/g, " ").slice(0, 240)
export const words = async (page: Page) =>
  (await editor(page).count()) === 0
    ? ""
    : editor(page).first().evaluate((el) => (el as unknown as { cmTile: { root: { view: { state: { doc: { toString(): string } } } } } }).cmTile.root.view.state.doc.toString()).catch(() => "")
export const end = async (page: Page) => {
  await editor(page).click({ position: { x: 60, y: 12 } })
  await page.keyboard.press("ControlOrMeta+End")
}
export const has = (page: Page, text: string, ms?: number) => until(async () => (await words(page)).includes(text), ms)

export async function toCode(page: Page): Promise<void> {
  const code = editor(page).first()
  const source = panel(page).getByRole("button", { name: "Source", exact: true }).filter({ visible: true }).first()
  await code.or(source).first().waitFor()
  if (await source.isVisible()) await source.click()
  await code.waitFor()
}
export async function inFileMenu(page: Page, name: string): Promise<void> {
  await panel(page).locator("[data-doc-top] button[aria-haspopup='menu']").filter({ visible: true }).first().click()
  await page.getByRole("menuitem", { name, exact: true }).filter({ visible: true }).first().click()
}

export const hand = (phone: boolean) => {
  const files = async (page: Page) => {
    if (await field(page).count()) return
    if (!phone) return
    const view = page.locator("[data-nav='view']").filter({ visible: true })
    if (await view.count()) {
      await view.first().click()
      await page.locator("dialog[open]").getByText("Files", { exact: true }).filter({ visible: true }).click()
    } else await menu(page, "Files")
    await field(page).waitFor()
  }
  const menu = async (page: Page, name: string) => {
    await button(page, "More").click()
    const at = page.getByRole("menuitemradio", { name, exact: true }).or(page.getByRole("menuitem", { name, exact: true })).filter({ visible: true }).first()
    if (!(await until(() => at.isVisible(), 1500))) await page.getByText("Views", { exact: true }).filter({ visible: true }).last().click()
    await at.click()
  }
  const mode = async (page: Page, name: string) => {
    if (phone) return menu(page, name)
    if (name === "Edit") return toCode(page)
    await panel(page).getByRole("button", { name, exact: true }).filter({ visible: true }).first().click()
  }
  const typeEnd = async (page: Page, text: string) => {
    await editor(page).click({ position: { x: 60, y: 12 } })
    await page.keyboard.press("ControlOrMeta+End")
    await page.keyboard.type(text)
  }
  const quick = async (page: Page, typed: string) => {
    if (phone) {
      await files(page)
      await button(page, "Open a file").click()
    } else {
      await leaveBox(page)
      await page.keyboard.press("Control+a")
      await page.keyboard.press("g")
    }
    const input = page.locator('input[aria-label="Open a file"]')
    await input.fill(typed)
    await input.press("Enter")
    await input.waitFor({ state: "detached" })
  }
  return { files, menu, mode, quick, typeEnd }
}

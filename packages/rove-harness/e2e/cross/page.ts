import type { Page } from "@playwright/test"
import { editor, until } from "../docs/stand.ts"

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

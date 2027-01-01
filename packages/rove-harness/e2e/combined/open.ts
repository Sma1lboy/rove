import type { BrowserContext, Page } from "@playwright/test"
import { check, shoot, visit } from "../docs/stand.ts"
import { phoneBack } from "../phone-back.ts"
import { WORD } from "./samples.ts"
import { leaveBox } from "../cross/page.ts"

export const panel = (page: Page) => page.locator("section[data-kind='browser']").filter({ visible: true })
const field = (page: Page) => page.locator('input[aria-label="Search text in files"]').filter({ visible: true })
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first()
export const ready = (page: Page, selector: string) => panel(page).locator(selector).filter({ visible: true }).first().waitFor()

export async function files(page: Page, phone: boolean): Promise<void> {
  if (!phone || (await field(page).count())) return
  await phoneBack(page)
  await field(page).waitFor()
}

export const hit = (page: Page, path: string) => page.locator(`[data-hit][title^="${path}:"], [data-hit][data-tip^="${path}:"]`)
export const search = async (page: Page) => {
  await field(page).fill(WORD)
  await hit(page, "mix/notes.md").first().waitFor()
}

export async function quick(page: Page, phone: boolean, typed: string): Promise<void> {
  await leaveBox(page)
  if (phone) {
    await files(page, phone)
    await button(page, "Open a file").click()
  } else {
    await page.keyboard.press("Control+a")
    await page.keyboard.press("g")
  }
  const input = page.locator('input[aria-label="Open a file"]')
  await input.fill(typed)
  await input.press("Enter")
  await page.getByRole("dialog", { name: "Open a file" }).waitFor({ state: "detached" })
}

export async function look(page: Page, phone: boolean, name: "Preview" | "Source"): Promise<void> {
  if (!phone) return button(page, name).click()
  await button(page, "More").click()
  await page.getByText(name, { exact: true }).filter({ visible: true }).last().click()
}

export const inText = (page: Page) => panel(page).locator("[data-diff-scroll], .cm-content").filter({ visible: true }).count()
export async function toDrawn(page: Page, phone: boolean, ready: string): Promise<void> {
  const drawn = panel(page).locator(ready).filter({ visible: true }).first()
  const text = panel(page).locator("[data-diff-scroll], .cm-content").filter({ visible: true }).first()
  await drawn.or(text).first().waitFor()
  if (await text.isVisible()) await look(page, phone, "Preview")
}

export const said = async (page: Page) => (await panel(page).first().innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 300)

export async function attempt(page: Page, what: string, body: () => Promise<void>): Promise<void> {
  try {
    await body()
  } catch (err) {
    check(what, false, `${String(err).split("\n").slice(0, 3).join(" ")} | ${await said(page)}`)
    await shoot(page, `stuck-${what.replace(/\W+/g, "-")}`)
    await page.keyboard.press("Escape")
  }
}

export async function besideDiff(context: BrowserContext, A: string) {
  await context.addInitScript(
    ([id]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      const columns = [{ kind: "files" }, { kind: "diff", path: "mix/rows.csv", scope: "working" }]
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns, weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
    },
    [A],
  )
  const page = await visit(context, A)
  const diff = page.locator("section[data-kind='diff']").filter({ visible: true })
  const inDiff = async (n: number) => (await diff.first().innerText()).includes(`Edition ${n}`)
  return { page, inDiff }
}

import type { Page } from "@playwright/test"
import { DEMO_REPLIES, PAIRED_COMPUTERS } from "./web-align-scenes.ts"

export const STEP_MS = 5_000

export const SIZES = {
  1440: { width: 1440, height: 900 },
  1280: { width: 1280, height: 800 },
  760: { width: 760, height: 900 },
  390: { width: 390, height: 844 },
  320: { width: 320, height: 640 },
} as const
export type Size = keyof typeof SIZES

export async function click(page: Page, label: string): Promise<void> {
  if (label.startsWith("menu:")) {
    await page.getByText(label.slice(5), {exact:true}).first().click({button:"right",timeout: STEP_MS})
    return
  }
  if (label.startsWith("note:")) {
    await page.getByText(label.slice(5)).filter({ visible: true }).first().evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      getSelection()?.removeAllRanges()
      getSelection()?.addRange(range)
    })
    await page.locator("[data-note-selection]").click({ timeout: STEP_MS })
    const form = page.locator("[data-doc-note-form]").filter({ visible: true })
    await form.locator("textarea").fill("Say who gets the page after the third failure.")
    await form.getByRole("button", { name: "Add note" }).click({ timeout: STEP_MS })
    return
  }
  if (label.startsWith("doc:")) {
    await page.locator("[data-doc]").getByRole("button", { name: label.slice(4), exact: true }).filter({ visible: true }).click({ timeout: STEP_MS })
    await page.waitForTimeout(350)
    return
  }
  if (label.startsWith("pick:")) {
    const id = label.slice(5)
    await page.locator(`[data-pick="${id}"]`).click({ timeout: STEP_MS })
    await page.locator(`[data-pick="${id}"][aria-pressed="true"]`).waitFor({ timeout: STEP_MS })
    const panel = page.locator(`[data-connector="${id}"], [data-role-card="${id}"]`)
    await panel.filter({ hasNot: page.locator('[aria-busy="true"]') }).waitFor({ timeout: STEP_MS })
    return
  }
  if (label.startsWith("type:")) {
    const [, field = "", text = ""] = label.split(":")
    await page.locator(`input[aria-label="${field}"]`).filter({ visible: true }).fill(text, { timeout: STEP_MS })
    await page.waitForTimeout(600)
    return
  }
  if (label.startsWith("open:")) {
    const selection = JSON.stringify({ taskId: label.slice(5), tabId: "tab-1" })
    await page.evaluate((to) => sessionStorage.setItem("rove.web.selection", to), selection)
    await page.reload()
    const recent = page.getByRole("button", { name: /^Recent/ })
    if ((page.viewportSize()?.width ?? 0) < 560) await recent.first().click({ timeout: STEP_MS })
    await page.locator("[data-engine-failure]").filter({ visible: true }).first().waitFor({ timeout: STEP_MS })
    return
  }
  if (label === "paired:") {
    await page.evaluate((list) => localStorage.setItem("rove.relay.computers", JSON.stringify(list)), PAIRED_COMPUTERS)
    return
  }
  if (label.startsWith("demo:")) {
    const op = label.slice(5)
    await page.evaluate(([name, reply]) => Reflect.get(window, "__roveDemo").put(name, reply), [op, DEMO_REPLIES[op]] as const)
    return
  }
  if (label.startsWith("run:")) {
    const tabId = label.slice(4)
    await page.locator("[data-run-link]").filter({ hasText: tabId }).click({ timeout: STEP_MS })
    await page.waitForFunction((tab) => {
      const selected = JSON.parse(localStorage.getItem("rove.web.selection") ?? "{}")
      return selected.taskId === "B-ALFRED" && selected.tabId === tab
    }, tabId, { timeout: STEP_MS })
    return
  }
  const exact = { name: label, exact: true }
  const tries = [
    page.getByRole("menuitem", exact),
    page.getByRole("menuitemradio", exact),
    page.getByRole("radio", exact),
    page.getByRole("button", exact),
    page.getByRole("tab", exact),
    page.getByRole("button", { name: new RegExp(`(?<!\\w)${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w)`, "i") }),
    page.getByText(label, { exact: true }),
  ]
  const any = tries.reduce((all, one) => all.or(one))
  await any.filter({ visible: true }).first().waitFor()
  for (const target of tries) {
    const hit = target.filter({ visible: true }).first()
    if (!(await hit.count())) continue
    await hit.click({ timeout: STEP_MS })
    await page.waitForTimeout(350)
    return
  }
  throw new Error(`nothing to press named ${label}`)
}

export async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready)
  await page.addStyleTag({
    content: "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}",
  })
  await page.waitForTimeout(250)
}

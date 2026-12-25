import { type Page } from "@playwright/test"
import { expect } from "./steps.ts"

export async function hostedSession(page: Page, origin: string) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().waitFor()
  await page.keyboard.press("ControlOrMeta+k")
  await page.locator(".palette input").fill("Add or manage machines")
  await page.getByRole("button", { name: /Add or manage machines/ }).click()
  const dialog = page.getByRole("dialog", { name: "Machines", exact: true })
  await dialog.getByRole("button", { name: /Sessions on this machine/ }).click()
  await dialog.getByRole("button", { name: /Document idempotency keys/ }).click()
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => localStorage.getItem("rove.web.selection"))).toContain("T-REV")
  return "Machines: the host can open an existing session without registering another machine"
}

export async function sessionTitle(page: Page, origin: string) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().tap()
  const items = page.locator("[role=menuitem]")
  await page.getByRole("button", { name: "Retry failed charges", exact: true }).tap()
  await expect(items).toHaveText(["Pin", "Archive", "More"])
  await page.getByRole("button", { name: "Cancel" }).tap()
  await expect(items).toHaveCount(0)
  await page.locator("[data-nav=view]").tap()
  await page.getByRole("button", { name: "Chat", exact: true }).tap()
  await page.getByRole("button", { name: "Retry failed charges", exact: true }).tap()
  await expect(items).toHaveText(["Pin", "Archive", "More"])
  return "phone: a session's title opens its menu, Archive included, over the terminal and over Chat"
}

export async function kanbanCard(page: Page, origin: string) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().waitFor()
  await page.evaluate(() => {
    const created = new Date().toISOString()
    const issues = ["First card", "Second card"].map((title, i) => ({
      id: i + 1,
      title,
      body: "",
      status: "open",
      created,
    }))
    Reflect.get(window, "__roveDemo").put("issue.list", { repoRoot: "/demo", nextId: 3, issues })
  })
  await page.getByRole("button", { name: /^More/ }).tap()
  await page.getByRole("button", { name: "Kanban", exact: true }).tap()
  await page.locator("[data-issue]").filter({ hasText: "Second card" }).first().tap()
  await expect(page.getByRole("dialog", { name: "#2", exact: true }).getByRole("textbox").first()).toBeInViewport()
  return "phone: one tap opens a Kanban card, at its title"
}

export async function archivedPick(page: Page, origin: string) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().waitFor()
  await page.keyboard.press("ControlOrMeta+k")
  await page.getByRole("dialog").locator("input").fill("Spike a ledger")
  await page.getByRole("dialog").getByRole("button", { name: /Spike a ledger rewrite/ }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Unarchive", exact: true })).toBeVisible()
  return "palette: picking an archived session opens it still archived, with Unarchive on it"
}

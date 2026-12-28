import { type Page } from "@playwright/test"
import { expect } from "./steps.ts"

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

export async function formsNameTheGap(page: Page, origin: string) {
  const phone = (page.viewportSize()?.width ?? 0) < 560
  const hit = (name: string | RegExp) => {
    const button = page.getByRole("button", { name, exact: true }).last()
    return phone ? button.tap() : button.click()
  }
  const told = async (text: string) => {
    const note = page.getByRole("dialog").getByRole("alert").filter({ hasText: text })
    await expect(note).toBeInViewport({ ratio: 1 })
    const [box, buttons] = await Promise.all([note.boundingBox(), page.locator("dialog[open] .actions").boundingBox()])
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(buttons?.y ?? 0)
  }
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().waitFor()
  for (const [where, open, send, text] of [
    ["Routines", "New routine", "Create", "Give it a name."],
    ["Kanban", "New issue", "Save", "Give it a title."],
  ] as const) {
    if (phone) await hit(/^More/)
    await hit(new RegExp(`^${where}`))
    await hit(open)
    await hit(send)
    await told(text)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)
  }
  return `${phone ? "phone" : "desktop"}: New routine and New issue say which field is empty, in view above their buttons`
}

export async function kanbanCardClick(page: Page, origin: string) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().waitFor()
  await page.getByRole("button", { name: "Kanban", exact: true }).click()
  const card = page.locator("[data-issue]").first()
  const id = await card.getAttribute("data-issue")
  await card.click()
  await expect(page.getByRole("dialog", { name: `#${id}`, exact: true })).toBeVisible()
  return "desktop: one click opens a Kanban card"
}

export async function routineResultBlocks(page: Page, origin: string) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Retry failed charges").first().waitFor()
  await page.evaluate(() => {
    const demo = Reflect.get(window, "__roveDemo")
    const runs = demo.answer("routine.runs", { id: "r-ok" }).runs
    runs[0].response.text = "## Audit\n\n41 packages checked.\n\nNothing is urgent.\n\n- express 4 to 5,\n  a major bump\n- zod 3.23 to 3.25"
    demo.put("routine.runs", { runs })
  })
  await page.getByRole("button", { name: /^Routines/ }).click()
  await page.getByText("nightly dependency audit").first().click()
  const box = async (text: string) => {
    const at = await page.getByText(text).last().boundingBox()
    if (!at) throw new Error(`${text} is not drawn`)
    return at
  }
  const first = await box("41 packages checked.")
  const second = await box("Nothing is urgent.")
  expect(second.y - (first.y + first.height)).toBeGreaterThanOrEqual(6)
  const wrapped = await box("express 4 to 5, a major bump")
  const short = await box("zod 3.23 to 3.25")
  expect(wrapped.height).toBe(short.height)
  return "desktop: a routine's reported result keeps the gap between its paragraphs, and a list item typed on two lines reads as one"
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

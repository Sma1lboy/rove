import { type Page, webkit } from "@playwright/test"

export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
export const seedPanels = (page: Page, task: string, view: string) =>
  page.addInitScript(([id, view]) => {
    if (window !== window.top) return
    localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [{ kind: "files" }], weights: {} } }))
    localStorage.setItem("rove.web.panelOpen", "1")
    localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: view }))
  }, [task, view] as [string, string])

if (import.meta.main) {
  const [, url, task, data, shot] = process.argv.slice(2) as [string, string, string, string, string]
  const { hand, has, words } = await import("./cross/page.ts")
  const { mode, quick } = hand(true)
  let got: { text?: string; error?: string }
  try {
    const context = await webkit.launchPersistentContext(data, PHONE)
    const page = context.pages()[0] ?? (await context.newPage())
    page.setDefaultTimeout(15_000)
    await seedPanels(page, task, "files")
    await page.goto(url)
    await page.locator(`[data-row='${task}']`).filter({ visible: true }).first().click()
    await page.getByLabel("Search text in files").filter({ visible: true }).first().waitFor()
    await quick(page, "edit1.ts")
    await mode(page, "Edit")
    if (!(await has(page, "v1 = 1"))) throw new Error("the editor did not open")
    await has(page, "MINE", 5000)
    got = { text: await words(page) }
    await page.screenshot({ path: shot })
  } catch (e) {
    got = { error: String(e).split("\n").slice(0, 2).join(" ") }
  }
  console.log(`GOT ${JSON.stringify(got)}`)
  process.exit(0)
}

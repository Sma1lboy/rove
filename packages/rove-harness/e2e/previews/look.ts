import type { Browser, Page } from "@playwright/test"

export interface Look {
  readonly browser: Browser
  readonly name: string
  readonly phone: boolean
  readonly url: string
  readonly task: string
  readonly dir: string
  readonly long: string
}

export const crashed: string[] = []

export async function visit(look: Look, kind: "chat" | "files") {
  const context = await look.browser.newContext(
    look.phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }
      : { viewport: { width: 1440, height: 900 } },
  )
  await context.addInitScript(
    ([id, kind]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns: [{ kind }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.panelWidth", "760")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: kind }))
    },
    [look.task, kind] as const,
  )
  if (look.phone)
    await context.addInitScript(() => {
      const real = window.matchMedia.bind(window)
      window.matchMedia = (query) => real(query.includes("pointer: coarse") ? "all" : query)
    })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const asked: string[] = []
  const errors: string[] = []
  page.on("request", (req) => Object.keys(req.headers()).length && asked.push(req.url()))
  page.on("pageerror", (err) => errors.push(err.message))
  page.on("crash", () => crashed.push(look.name))
  await page.goto(look.url)
  return { page, asked, errors }
}

export const panel = (page: Page) => page.locator("section[data-kind='browser']").filter({ visible: true }).first()
export const pick = async (look: Look, page: Page, id: string) => {
  await page.locator(look.phone ? `[data-row="${id}"]` : `[data-rail-body] [data-row="${id}"]`).filter({ visible: true }).first().click()
}
export const seen = (run: () => Promise<unknown>) => run().then(() => true, () => false)

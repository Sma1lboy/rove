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

export async function showsChat(page: Page): Promise<void> {
  const chat = page.locator('[data-tp-part="transcript"]').filter({ visible: true }).first()
  if (!(await seen(() => chat.waitFor()))) await page.locator("button:has(svg.tabler-icon-message-circle), [data-block-tab^='chat:']:has(svg.tabler-icon-message-circle)").filter({ visible: true }).first().click()
}

export async function stuck(page: Page | undefined, path: string): Promise<string> {
  const answers = page?.evaluate(() => `${document.visibilityState}, ${document.body.innerText.length} letters`).catch(String)
  const said = await Promise.race([answers, Bun.sleep(5000).then(() => "the page does not answer")])
  await page?.screenshot({ path, timeout: 10_000 }).catch(() => {})
  return ` [${said}]`
}

import type { Browser, Page, Request } from "@playwright/test"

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
  const numbers = new Map<Request, number>()
  const note = (req: Request, what: string) => {
    if (!req.url().includes("/media/")) return
    if (!numbers.has(req)) numbers.set(req, numbers.size + 1)
    const { pathname } = new URL(req.url())
    console.log(`[net] ${new Date().toISOString().slice(11, 23)} ${look.name} #${numbers.get(req)} ${pathname.replace(/\/media\/([^/]{6})[^/]*/, "/media/$1")} ${what}`)
  }
  page.on("request", async (req) => {
    if (!req.url().includes("/media/")) return
    note(req, "asked")
    const all = await req.allHeaders().catch(() => req.headers())
    note(req, `range=${all.range ?? "none"} if-range=${all["if-range"] ?? "none"}`)
  })
  page.on("response", async (res) => {
    if (!res.url().includes("/media/")) return
    const all = await res.allHeaders().catch(() => res.headers())
    note(res.request(), `answered ${res.status()} length=${all["content-length"]} content-range=${all["content-range"] ?? "none"} type=${all["content-type"]}`)
  })
  page.on("requestfinished", async (req) => {
    if (!req.url().includes("/media/")) return
    const got = await req.sizes().then((all) => String(all.responseBodySize), String)
    note(req, `finished, body bytes received=${got}`)
  })
  page.on("requestfailed", (req) => note(req, `failed: ${req.failure()?.errorText}`))
  await page.goto(look.url)
  return { page, asked, errors }
}

export const panel = (page: Page) => page.locator("section[data-kind='browser']").filter({ visible: true }).first()
export const pick = async (look: Look, page: Page, id: string) => {
  await page.locator(look.phone ? `[data-row="${id}"]` : `[data-rail-body] [data-row="${id}"]`).filter({ visible: true }).first().click()
}
export const seen = (run: () => Promise<unknown>) => run().then(() => true, () => false)

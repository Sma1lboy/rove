import type { Page } from "@playwright/test"
import { PHONE, openSession, until } from "./edge-page.ts"
import type { Scene } from "./edges.ts"
import { onPhone } from "./late-code.ts"

const PANELS = /\/assets\/lazy-panels-[\w-]+\.js/
const more = (page: Page) => page.locator("[data-nav='browser-menu']").filter({ visible: true }).first()
const item = (page: Page) => page.getByRole("menuitem", { name: /^Close/ }).first()

type Way = (page: Page, note: (s: string) => void) => Promise<() => Promise<void>>
const fulfil = (headers: Record<string, string>): Way => async (page, note) => {
  let n = 0
  await page.route(PANELS, (route) => {
    note(`route #${++n} ${route.request().resourceType()}`)
    return n === 1 ? route.fulfill({ status: 404, body: "", headers }) : route.continue()
  })
  return async () => {}
}
const abort: Way = async (page, note) => {
  let gone = true
  await page.route(PANELS, (route) => {
    note(`route gone=${gone} ${route.request().resourceType()}`)
    return gone ? route.abort() : route.continue()
  })
  return async () => { gone = false }
}
const real: Way = async (page, note) => {
  let n = 0
  await page.route(PANELS, async (route) => {
    note(`route #${++n} ${route.request().resourceType()}`)
    if (n > 1) return route.continue()
    const response = await route.fetch({ url: route.request().url().replace("lazy-panels-", "lazy-panels-of-an-older-build-") })
    note(`the real server says ${response.status()} ${response.headers()["cache-control"]}`)
    return route.fulfill({ response })
  })
  return async () => {}
}
const scene = (name: string, way: Way, backAfter: number): Scene => [`why: ${name}`, async ({ browser, at, check }, file) => {
  await file("why.txt", "one")
  const page = await (await browser.newContext(PHONE)).newPage()
  const t0 = performance.now()
  const note = (s: string) => console.log(`   ${String(Math.round(performance.now() - t0)).padStart(6)} ${s}`)
  console.log(`-- ${name}`)
  page.on("request", (r) => PANELS.test(r.url()) && note(`request ${r.resourceType()}`))
  page.on("response", (r) => PANELS.test(r.url()) && note(`response ${r.status()} ${r.headers()["cache-control"] ?? "-"}`))
  page.on("requestfailed", (r) => PANELS.test(r.url()) && note(`failed ${r.failure()?.errorText}`))
  page.on("framenavigated", (f) => f === page.mainFrame() && note("page loaded anew"))
  page.on("pageerror", (e) => note(`page error ${e.message.slice(0, 120)}`))
  const back = await way(page, note)
  let restored = false
  try {
    await onPhone(page, at, "why.txt").catch((e) => note(`open: ${String(e).split("\n")[0]}`))
    await Bun.sleep(backAfter)
    await back()
    restored = true
    const reload = page.getByRole("button", { name: "Reload", exact: true }).filter({ visible: true }).first()
    for (let i = 0; i < 3 && (await reload.isVisible()); i++) {
      note(`error page is up, press Reload ${i + 1}`)
      await reload.click()
      await Bun.sleep(4000)
    }
    const ok = await openSession(page, at.task, more(page)).then(() => more(page).click()).then(() => until(() => item(page).isVisible()), () => false)
    check(`why: ${name}: More works in the end`, ok)
  } finally {
    if (!restored) await back()
  }
}]
export const WHY: readonly Scene[] = [
  scene("404 once, no header", fulfil({}), 0),
  scene("404 once, no-store", fulfil({ "Cache-Control": "no-store" }), 0),
  scene("aborted until Reload", abort, 0),
  scene("the real server's 404 once", real, 0),
]

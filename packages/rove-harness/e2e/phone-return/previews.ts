import { readFile } from "node:fs/promises"
import type { AddressInfo } from "node:net"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { at, hopFrom, site } from "../browser-place/site.ts"
import { ENGINE } from "../cross/page.ts"
import { address, check, home, until } from "../docs/stand.ts"

const say = (what: string, ok: boolean, detail: unknown = "") => check(`${ENGINE}: ${what}`, ok, detail)
const FRAME = "section[data-kind='browser'] iframe"
const column = { kind: "browser", active: "t1", recent: ["t1"], next: 2, tabs: [{ id: "t1", urls: [at("/long")], at: 0 }] }

const row = (page: Page, id: string) => page.locator(`[data-row='${id}']`).filter({ visible: true }).first()
const back = (page: Page) => page.locator('[data-nav="back"]').filter({ visible: true }).last()

const inPreview = (page: Page, press = "") =>
  page.evaluate(
    ([css, press]) => {
      const frame = [...document.querySelectorAll<HTMLIFrameElement>(css as string)].find((el) => el.clientHeight > 0)
      try {
        const win = frame?.contentWindow
        if (!win?.document.querySelector("p")) return ""
        if (press) win.document.querySelector<HTMLElement>(press)?.click()
        return win.location.pathname.replace(/^\/__port\/[^/]+/, "")
      } catch {
        return ""
      }
    },
    [FRAME, press],
  )

const starts = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem("walk.starts") ?? "[]") as string[])

export async function previews(context: BrowserContext, A: string, B: string): Promise<void> {
  const hop = hopFrom(Number(new URL(address()).port))
  await new Promise<void>((done) => hop.listen(0, "127.0.0.1", done))
  const token = (await readFile(join(home.home, ".rove", "bridge", "token"), "utf8")).trim()
  await context.addInitScript(
    (seed) => {
      if (window !== window.top) return
      const before = JSON.parse(sessionStorage.getItem("walk.starts") ?? "[]") as string[]
      sessionStorage.setItem("walk.starts", JSON.stringify([...before, location.pathname]))
      if (localStorage.getItem("rove.web.panels")) return
      for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, value)
    },
    {
      "rove.web.panels": JSON.stringify({ [A]: { columns: [column], weights: {} }, [B]: { columns: [column], weights: {} } }),
      "rove.web.panelOpen": "1",
      "rove.web.phoneView": JSON.stringify({ [`${A}::tab-1`]: "browser", [`${B}::tab-1`]: "browser" }),
      "rove.proxyPorts.v1": JSON.stringify({ default: [site.port] }),
    },
  )
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const shows = async (path: string) => {
    if (!(await until(async () => (await inPreview(page).catch(() => "")) === path))) throw new Error(`the preview never showed ${path}`)
    await page.waitForTimeout(700)
  }
  const list = async (id: string) => {
    for (let i = 0; i < 20 && !(await row(page, id).isVisible()); i++) {
      await back(page).click({ timeout: 500 }).catch(() => {})
      await page.waitForTimeout(250)
    }
  }
  const open = async (id: string) => {
    await list(id)
    await row(page, id).click()
    const views = page.locator('[data-nav="view"]').filter({ visible: true }).first()
    const shown = page.locator("section[data-kind='browser']").filter({ visible: true }).first()
    await views.or(shown).first().waitFor()
    if (!(await shown.isVisible())) {
      await views.click()
      await page.locator("dialog[open]").getByText("Browser", { exact: true }).click()
    }
    await shown.waitFor()
    await page.waitForTimeout(1000)
  }
  const go = async (path: string) => {
    const bar = page.locator("input.browser-url").filter({ visible: true }).first()
    await bar.fill(at(path))
    await bar.press("Enter")
    await shows(path)
  }
  let wanted = 1
  const reload = async (what: string) => {
    wanted += 1
    await page.reload()
    await page.waitForTimeout(2500)
    const seen = await starts(page)
    say(`${what}: a reload loads Rove once`, seen.length === wanted && seen.every((path) => path === "/"), seen)
    wanted = seen.length
    if (await row(page, A).isVisible()) await open(A)
  }
  await page.goto(`http://localhost:${(hop.address() as AddressInfo).port}/#token=${token}`)
  await open(A)
  await open(B)
  await open(A)
  await reload("after switching sessions")
  await open(B)
  await open(A)
  await inPreview(page, "#next")
  await page.waitForTimeout(1500)
  await go("/next")
  await reload("after a link in a preview")
  await go("/long")
  await inPreview(page, "#anchor")
  await page.waitForTimeout(1500)
  await reload("after a link to a part of the page")
  await reload("and once more")
  await list(A)
  say("Back leads to the list", await row(page, A).isVisible())
  await reload("on the list")
  await list(A)
  await page.evaluate(() => history.back()).catch(() => {})
  await page.waitForTimeout(2000)
  console.log(`note: Back on the list leads to ${page.url()}, starts ${JSON.stringify(await starts(page).catch(() => null))}`)
  hop.close()
}

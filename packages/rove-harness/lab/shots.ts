import { mkdir } from "node:fs/promises"
import { type Page, chromium } from "@playwright/test"
import { openWebSite } from "../e2e/web-site.ts"

const out = process.argv[2] as string
await mkdir(out, { recursive: true })
const site = await openWebSite()
const browser = await chromium.launch()
type Act = (page: Page, phone: boolean) => Promise<unknown>
const seen = (page: Page, css: string) => page.locator(css).filter({ visible: true })
const press = async (page: Page, name: string | RegExp) => {
  const at = { name, exact: true }
  await page
    .getByRole("button", at)
    .or(page.getByRole("menuitem", at))
    .or(page.getByRole("menuitemradio", at))
    .or(page.getByRole("tab", at))
    .or(page.getByText(name, { exact: true }))
    .filter({ visible: true })
    .first()
    .click({ timeout: 5000 })
  await page.waitForTimeout(500)
}
const search = (words: string): Act => async (page) => {
  await page.getByPlaceholder("Search text in files").filter({ visible: true }).fill(words)
  await page.waitForTimeout(900)
}
const quick = (words: string): Act => async (page) => {
  await press(page, "Open a file")
  await page.locator('input[aria-label="Open a file"]').fill(words)
  await page.waitForTimeout(700)
}
const edit = (page: Page) => seen(page, "[data-doc]").getByRole("button", { name: "Edit", exact: true }).first().click()
const doc = (more: Act = async () => {}): Act => async (page, phone) => {
  await press(page, "payment-retries.md")
  await more(page, phone)
}
const FLOWS: Record<string, Act> = {
  "01-files": async () => {},
  "02-search": search("charge"),
  "03-search-none": search("zzqq"),
  "04-search-options": async (page) => {
    await search("charge")(page, false)
    for (const label of await seen(page, 'input[placeholder="Search text in files"] ~ button, [data-search-filter]').all()) await label.click().catch(() => {})
  },
  "05-quick-empty": quick(""),
  "06-quick": quick("retr"),
  "07-quick-none": quick("zzqq"),
  "08-quick-place": quick("settings.json:3"),
  "10-file": (page) => press(page, "settings.json"),
  "11-file-edit": async (page) => {
    await press(page, "settings.json")
    await press(page, "Edit")
  },
  "13-tree-follows": async (page, phone) => {
    await quick("retry.ts")(page, phone)
    await page.keyboard.press("Enter")
    await page.waitForTimeout(900)
    if (phone) await page.getByRole("button", { name: "Back", exact: true }).filter({ visible: true }).first().click()
    await page.waitForTimeout(700)
  },
  "14-results-folded": async (page, phone) => {
    await search("charge")(page, phone)
    await seen(page, "[data-fold-results]").first().click({ timeout: 3000 })
    await page.waitForTimeout(400)
  },
  "15-result-menu": async (page, phone) => {
    await search("charge")(page, phone)
    await seen(page, "[data-hit]").first().click({ button: "right" })
    await page.waitForTimeout(400)
  },
  "16-import": async (page) => {
    await press(page, "Import a file")
    await page.waitForTimeout(600)
  },
  "16b-import-none": async (page) => {
    await press(page, "Import a file")
    await page.getByLabel("File", { exact: true }).fill("zzqq")
    await page.waitForTimeout(600)
  },
  "20-doc": doc(),
  "21-doc-edit": doc(async (page) => {
    await edit(page)
    await page.waitForTimeout(800)
  }),
  "22-doc-edit-select": doc(async (page) => {
    await edit(page)
    await seen(page, "[data-rich-editor] [contenteditable=true] p").first().dblclick()
    await page.waitForTimeout(600)
  }),
  "23-doc-slash": doc(async (page) => {
    await edit(page)
    await seen(page, "[data-rich-editor] [contenteditable=true] p").first().click()
    await page.keyboard.press("End")
    await page.keyboard.press("Enter")
    await page.keyboard.type("/")
    await page.waitForTimeout(600)
  }),
  "24-doc-find": doc(async (page) => {
    await edit(page)
    await seen(page, "[data-rich-editor] [contenteditable=true] p").first().click()
    await page.keyboard.press("ControlOrMeta+f")
    await page.waitForTimeout(300)
    await page.keyboard.type("retry")
    await page.waitForTimeout(600)
  }),
  "24b-doc-find-top": doc(async (page) => {
    await edit(page)
    await seen(page, "[data-rich-editor] [contenteditable=true] :is(h1,h2,h3)").first().click()
    await page.keyboard.press("ControlOrMeta+f")
    await page.waitForTimeout(600)
  }),
  "21b-doc-code": doc(async (page) => {
    await seen(page, "[data-doc-text] pre").first().evaluate((el) => el.scrollIntoView({ block: "center" }))
    await page.waitForTimeout(900)
  }),
  "21c-doc-edit-code": doc(async (page) => {
    await edit(page)
    await page.waitForTimeout(800)
    await seen(page, "[data-rich-editor] pre").first().evaluate((el) => el.scrollIntoView({ block: "center" }))
    await page.waitForTimeout(900)
  }),
  "21d-doc-tasks": doc(async (page) => {
    await seen(page, "[data-doc-text] li:has(svg)").first().evaluate((el) => el.scrollIntoView({ block: "center" }))
    await page.waitForTimeout(500)
  }),
  "21e-doc-edit-tasks": doc(async (page) => {
    await edit(page)
    await page.waitForTimeout(800)
    await seen(page, "[data-rich-editor] li[data-task]").first().evaluate((el) => el.scrollIntoView({ block: "center" }))
    await page.waitForTimeout(500)
  }),
  "25-doc-mode": doc(async (page) => {
    await seen(page, "[data-doc] button").first().click()
    await page.waitForTimeout(500)
  }),
  "26-doc-more": doc((page) => press(page, "More")),
  "27-doc-history": doc(async (page) => {
    await seen(page, "[data-doc] button").first().click()
    await page.waitForTimeout(400)
    await press(page, /history|versions/i)
  }),
  "28-doc-note": doc(async (page) => {
    await seen(page, "[data-doc-text] p").first().dblclick()
    await page.waitForTimeout(700)
  }),
  "29-doc-share": doc((page) => press(page, /^share/i)),
  "30-new-doc": (page) => press(page, "New document"),
  "31-row-menu": async (page) => {
    await page.getByText("settings.json", { exact: true }).filter({ visible: true }).first().click({ button: "right" })
    await page.waitForTimeout(400)
  },
  "32-doc-menu": async (page) => {
    await page.getByText("payment-retries.md", { exact: true }).filter({ visible: true }).first().click({ button: "right" })
    await page.waitForTimeout(400)
  },
}
const only = process.argv[3] || process.env.ONLY
for (const [size, scheme] of [["desktop", "dark"], ["phone", "dark"], ["desktop", "light"], ["phone", "light"]] as const)
  for (const [id, act] of Object.entries(FLOWS)) {
    if (only && !new RegExp(only).test(id)) continue
    if (scheme === "light" && !/^(01|02|2)/.test(id)) continue
    const phone = size === "phone"
    const context = await browser.newContext({
      viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: scheme,
      hasTouch: phone,
      isMobile: phone,
      reducedMotion: "reduce",
    })
    const page = await context.newPage()
    page.setDefaultTimeout(6000)
    page.on("pageerror", (err) => console.log(size, id, String(err).slice(0, 200)))
    try {
      await page.goto(`${site.origin}/demo.html?bots`)
      await page.getByText("payments-api").first().waitFor()
      await page.waitForTimeout(500)
      await press(page, "Fix flaky refund webhook test")
      if (phone) await press(page, "Views: Terminal")
      await press(page, "Files")
      await act(page, phone)
      console.log(size, id, "ok")
    } catch (err) {
      console.log(size, id, String(err).replaceAll("\n", " ").slice(0, 300))
    }
    const names = await page
      .evaluate(() =>
        [...document.querySelectorAll("button, input, [role=button], [role=menuitem]")]
          .filter((el) => el.getClientRects().length > 0 && el.checkVisibility({ visibilityProperty: true }))
          .map((el) => {
            const r = el.getBoundingClientRect()
            return `${el.tagName} "${el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? el.textContent?.trim().slice(0, 50)}" ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`
          }),
      )
      .catch(() => [])
    await Bun.write(`${out}/${size}-${scheme}-${id}.txt`, names.join("\n"))
    await page.screenshot({ path: `${out}/${size}-${scheme}-${id}.png` }).catch(() => {})
    await context.close()
  }
await browser.close()
site.close()
process.exit(0)

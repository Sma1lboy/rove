import { type Browser, chromium, webkit } from "@playwright/test"
import { serveWebFile } from "../../rove-bridge/src/transport/web-static.ts"
import { checklist } from "./frame-strangers.ts"
import { openWebSite } from "./web-site.ts"

const SHOTS = process.env.ROVE_MATH_SHOTS
const { failures, expect } = checklist("chat math")
const site = await openWebSite()
const root = site.dir ?? ""
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: async (req) => (await serveWebFile({ root }, req)) ?? new Response("", { status: 404 }),
})
const origin = server.url.origin
const isMath = (url: string) => /\/assets\/tex-(?!syntax-)[\w-]+\.(?:js|css)$|KaTeX_/.test(url)

async function open(browser: Browser, phone: boolean, scheme: "light" | "dark", path: string) {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 },
    deviceScaleFactor: 2,
    hasTouch: phone,
    colorScheme: scheme,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const asked: string[] = []
  page.on("request", (req) => asked.push(req.url()))
  await page.goto(`${origin}/${path}`)
  await page.getByText("Yuzu").first().click()
  await page.getByText("Turn 3 done").waitFor()
  return { page, asked }
}

async function chat(browser: Browser, engine: string, phone: boolean, scheme: "light" | "dark") {
  const name = `${engine}, ${phone ? "phone" : "desktop"} ${scheme}`
  const plain = await open(browser, phone, scheme, "demo.html?bots&long=3")
  await plain.page.waitForTimeout(500)
  expect(!plain.asked.some(isMath), `${name}: a chat with no formula fetches no KaTeX (${plain.asked.filter(isMath)})`)
  await plain.page.context().close()

  const { page, asked } = await open(browser, phone, scheme, "demo.html?bots&long=3&math")
  const boxes = page.locator(".katex")
  await boxes.nth(4).waitFor()
  await page.evaluate(() => document.fonts.ready)
  expect(asked.some(isMath), `${name}: the first formula fetches KaTeX`)
  expect((await boxes.count()) === 5, `${name}: the five formulas are drawn (${await boxes.count()})`)
  expect((await page.locator(".katex-error").count()) === 0, `${name}: nothing is drawn as a red error`)
  const said = (await page.locator("body").innerText()).replace(/\s+/g, " ")
  expect(said.includes("$5 到 $10"), `${name}: two prices stay prices`)
  expect(said.includes("$\\frac{1$"), `${name}: a broken formula is shown as typed`)

  const spare = await page
    .locator(".katex-display")
    .evaluateAll((all) =>
      Math.max(...all.map((el) => (el.closest("[data-tex]")?.getBoundingClientRect().height ?? 0) - el.getBoundingClientRect().height)),
    )
  expect(spare < 30, `${name}: a display formula leaves no hole above itself (${spare}px)`)

  const wide = await page.locator(".katex-display").evaluateAll((all) =>
    all.map((el) => {
      const box = el.parentElement as HTMLElement
      box.scrollLeft = box.scrollWidth
      const out = { over: box.scrollWidth - box.clientWidth, moved: box.scrollLeft }
      box.scrollLeft = 0
      return out
    }),
  )
  const page_ = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(page_ <= 0, `${name}: no formula widens the page (${page_}px)`)
  if (phone) expect((wide.at(-1)?.moved ?? 0) > 0, `${name}: a long formula scrolls in its own box`)

  const picked = await page.evaluate(() => {
    const tex = [...document.querySelectorAll("[data-tex]")].find((el) => el.textContent?.includes("boxed"))
    const range = document.createRange()
    range.selectNodeContents(tex as Node)
    const selection = getSelection() as Selection
    selection.removeAllRanges()
    selection.addRange(range)
    return selection.toString()
  })
  expect(picked.trim() === "\\[\n\\frac{0.06}{0.01}=\\boxed{6}\n\\]", `${name}: a selection is the LaTeX once (${JSON.stringify(picked)})`)
  await page.evaluate(() => getSelection()?.removeAllRanges())

  if (SHOTS) {
    await page.locator("[data-tex]").first().scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${SHOTS}/math-${engine}-${phone ? "phone" : "desktop"}-${scheme}.png` })
  }
  await page.context().close()
}

const safari = process.env.ROVE_WALK_BROWSER === "webkit"
const engine = safari ? "webkit" : "chromium"
const browser = await (safari ? webkit : chromium).launch()
try {
  for (const phone of [false, true])
    for (const scheme of ["light", "dark"] as const) await chat(browser, engine, phone, scheme)
} finally {
  await browser.close()
}
await server.stop(true)
site.close()
if (failures.length) process.exit(1)

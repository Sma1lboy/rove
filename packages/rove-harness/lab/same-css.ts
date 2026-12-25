import { chromium } from "@playwright/test"

const [plain, built] = process.argv.slice(2) as [string, string]
const browser = await chromium.launch()
const serve = (dir: string) =>
  Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const { pathname } = new URL(req.url)
      const file = Bun.file(dir + pathname)
      if (!(await file.exists())) return new Response("", { status: 404 })
      return new Response(file, pathname.endsWith(".ts") ? { headers: { "Content-Type": "text/javascript" } } : {})
    },
  })
type Look = { what: string; css: Record<string, string> }[]
async function look(dir: string, path: string, phone: boolean, scheme: "dark" | "light"): Promise<Look> {
  const server = serve(dir)
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    colorScheme: scheme,
    hasTouch: phone,
    isMobile: phone,
    deviceScaleFactor: 2,
    reducedMotion: "reduce",
  })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  await page.goto(`${server.url.origin}/${path}`)
  if (path.startsWith("demo")) {
    const tap = (name: string) => page.getByRole("button", { name, exact: true }).or(page.getByText(name, { exact: true })).filter({ visible: true }).first().click()
    await tap("Fix flaky refund webhook test")
    if (phone) {
      await tap("Views: Terminal")
      await page.waitForTimeout(500)
    }
    await tap("Files")
    await page.waitForTimeout(700)
    await tap("payment-retries.md")
  }
  await page.waitForTimeout(4000)
  const got = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("*")]
      .filter((el) => !el.closest("canvas, .xterm, head"))
      .flatMap((el) =>
        ["", "::before", "::after"].map((pseudo) => {
          const style = getComputedStyle(el, pseudo || null)
          if (pseudo && style.content === "none") return null
          const css: Record<string, string> = {}
          for (const name of style) if (!/^--|^(animation|transition|perspective-origin|transform-origin|(max-|min-)?(width|height|inline-size|block-size)$|top|left|right|bottom|inset)/.test(name)) css[name] = style.getPropertyValue(name)
          return { what: `${el.tagName}${pseudo}.${String(el.getAttribute("class")).slice(0, 90)}`, css }
        }),
      )
      .filter((one) => one !== null),
  )
  await context.close()
  server.stop(true)
  return got
}
for (const path of ["gallery.html", "demo.html?bots"])
  for (const phone of [false, true])
    for (const scheme of ["dark", "light"] as const) {
      const [a, b] = [await look(plain, path, phone, scheme), await look(built, path, phone, scheme)]
      const found = new Map<string, number>()
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        const [x, y] = [a[i], b[i]] as [Look[number], Look[number]]
        if (x.what !== y.what) {
          found.set(`other elements from ${i}: ${x.what} / ${y.what}`, 1)
          break
        }
        for (const name of Object.keys(x.css)) if (x.css[name] !== y.css[name]) found.set(`${name}: ${x.css[name]} -> ${y.css[name]}`.slice(0, 200), (found.get(`${name}: ${x.css[name]} -> ${y.css[name]}`.slice(0, 200)) ?? 0) + 1)
      }
      console.log(`${path} ${phone ? "phone" : "desktop"} ${scheme}: ${a.length}/${b.length} boxes, ${found.size} kinds of difference`)
      for (const [what, n] of [...found].sort((p, q) => q[1] - p[1]).slice(0, 25)) console.log(`   ${n} x ${what}`)
    }
await browser.close()
process.exit(0)

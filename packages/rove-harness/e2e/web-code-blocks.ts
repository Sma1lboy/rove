import type { Browser } from "@playwright/test"
import { engine } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const site = await openWebSite(process.env.ROVE_CODE_BLOCKS_URL)
const origin = site.origin

const failures: string[] = []
const shots = process.env.ROVE_CODE_BLOCKS_SHOTS
const CODE = "[data-md-code]:not([data-md-diagram])"
const CLAUDE_LIGHT_THEME = { "--paper": "#FAF9F5", "--surface": "#F0EEE6", "--inset": "#EAE7DF", "--line": "#D9D5CC", "--ink": "#1A1917", "--muted": "#5E5953", "--subtle": "#8D877D" }

async function measure(browser: Browser, phone: boolean, scheme: "light" | "dark") {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 1800 } : { width: 1000, height: 1800 },
    hasTouch: phone,
    isMobile: phone,
    colorScheme: scheme,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.goto(`${origin}/gallery.html`)
  await page.locator(CODE).first().waitFor({ state: "attached", timeout: 60_000 })
  if (scheme === "light") await page.evaluate((vars) => {
    for (const [name, value] of Object.entries(vars)) document.documentElement.style.setProperty(name, value)
    document.documentElement.style.colorScheme = "light"
  }, CLAUDE_LIGHT_THEME)
  const boxes = await page.locator(CODE).evaluateAll((all) =>
    all.map((box) => {
      const pre = box.querySelector("pre") as HTMLElement
      const code = pre.querySelector("code") as HTMLElement
      const copy = box.querySelector("[data-md-copy]") as HTMLElement
      const p = pre.getBoundingClientRect()
      const c = code.getBoundingClientRect()
      const b = copy.getBoundingClientRect()
      const border = parseFloat(getComputedStyle(pre).borderTopWidth)
      return {
        text: code.textContent?.slice(0, 24),
        above: c.top - p.top - border,
        clientBottom: p.top + border + pre.clientHeight,
        codeBottom: c.bottom,
        scrolls: pre.scrollWidth > pre.clientWidth + 1,
        copyBeside: b.left >= p.right - 1,
        copyUnder: b.top >= c.bottom && b.right <= p.right + 1,
        copySize: Math.min(b.width, b.height),
        copyLabel: copy.getAttribute("aria-label"),
      }
    }),
  )
  if (shots) {
    const body = page.locator(CODE).first().locator("xpath=..")
    await body.evaluate((el) => el.scrollIntoView({ block: "start" }))
    const clip = await body.boundingBox()
    if (clip) await page.screenshot({ path: `${shots}/code-${phone ? "phone" : "desktop"}-${scheme}.png`, clip })
  }
  await context.close()
  return boxes
}

const browser = await engine.launch()
try {
  for (const scheme of ["light", "dark"] as const) {
    for (const box of await measure(browser, true, scheme)) {
      step()
      const below = box.clientBottom - box.codeBottom
      if (Math.abs(box.above - below) > 1)
        failures.push(`phone ${scheme}: "${box.text}" has ${box.above}px above its text and ${below}px below`)
      if (box.scrolls) failures.push(`phone ${scheme}: "${box.text}" scrolls sideways`)
      if (!box.copyUnder) failures.push(`phone ${scheme}: "${box.text}" copy button sits beside the box or over its text`)
      if (box.copySize < 32) failures.push(`phone ${scheme}: copy button is ${box.copySize}px, too small to tap`)
      if (!box.copyLabel) failures.push(`phone ${scheme}: copy button has no label`)
    }
  }
  const desktop = await measure(browser, false, "light")
  for (const _ of desktop) step()
  if (!desktop.some((box) => box.scrolls)) failures.push("desktop: a long line wraps instead of scrolling")
  if (!desktop.every((box) => box.copyBeside)) failures.push("desktop: the copy button left the side of the box")
} finally {
  await browser.close()
  site.close()
}

if (failures.length) {
  console.error(failures.join("\n"))
  process.exit(1)
}
console.log("code blocks: even padding, wrapped on a phone, copy under the box; desktop unchanged")

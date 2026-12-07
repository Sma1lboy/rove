import { chromium } from "@playwright/test"

const [url, dir = "."] = process.argv.slice(2)
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, colorScheme: "dark" })
const errors: string[] = []
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)))
page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)))
await page.goto(url)
await page.waitForTimeout(6000)
for (const step of await page.locator("[data-step]").all()) {
  const id = await step.getAttribute("data-step")
  await step.click()
  await page.waitForTimeout(11000)
  await page.screenshot({ path: `${dir}/step-${id}.png` })
  const single = page.getByRole("button", { name: "改之前" })
  if (await single.isVisible()) {
    await single.click()
    await page.waitForTimeout(8000)
    await page.screenshot({ path: `${dir}/step-${id}-before.png` })
    await page.getByRole("button", { name: "改之后" }).click()
  }
}
console.log(errors.length ? `errors:\n${[...new Set(errors)].join("\n")}` : "no page errors")
await browser.close()

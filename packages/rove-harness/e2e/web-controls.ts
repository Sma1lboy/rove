import { resolve } from "node:path"
import { chromium, expect } from "@playwright/test"

const WEB = resolve(import.meta.dirname, "../../rove-web")

const server = process.env.ROVE_CONTROLS_URL
  ? null
  : Bun.spawn(["bunx", "vite", "dev", "--port", "5532", "--strictPort"], { cwd: WEB, stdout: "pipe", stderr: "ignore" })
let origin = process.env.ROVE_CONTROLS_URL ?? ""
if (server) {
  const decoder = new TextDecoder()
  let seen = ""
  for await (const chunk of server.stdout) {
    seen += decoder.decode(chunk).replace(/\x1b\[[0-9;]*m/g, "")
    origin = /Local:\s+(http:\/\/\S+?)\/?\s/.exec(seen)?.[1] ?? ""
    if (origin) break
  }
  if (!origin) throw new Error(`vite did not start:\n${seen}`)
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(`${origin}/gallery.html`)

  const seg = page.getByRole("radiogroup", { name: "Which components" })
  const all = seg.getByRole("radio", { name: "All", exact: true })
  const next = seg.getByRole("radio", { name: "In the gallery" })
  await expect(all).toHaveAttribute("aria-checked", "true")
  await all.focus()
  await page.keyboard.press("ArrowRight")
  await expect(next).toBeFocused()
  await expect(next).toHaveAttribute("aria-checked", "true")
  await expect(all).toHaveAttribute("tabindex", "-1")
  await expect
    .poll(() =>
      seg.evaluate((el) => {
        const a = el.querySelector("[data-slot=segmented-control-indicator]")?.getBoundingClientRect()
        const b = el.querySelector("[data-checked]")?.getBoundingClientRect()
        return a && b ? Math.round(Math.abs(a.left - b.left) + Math.abs(a.width - b.width)) : -1
      }),
    )
    .toBe(0)

  const num = page.getByRole("spinbutton", { name: "Parallel attempts" })
  await num.click()
  await num.press("End")
  await expect(num).toHaveValue("10")
  await num.press("ArrowUp")
  await expect(num).toHaveValue("10")
  await num.press("Home")
  await num.press("ArrowUp")
  await expect(num).toHaveAttribute("aria-valuenow", "2")
  await num.selectText()
  await page.keyboard.type("42")
  await num.press("Enter")
  await expect(num).toHaveValue("10")
  await expect(num).not.toBeFocused()
  await num.click()
  await num.selectText()
  await page.keyboard.press("Backspace")
  await page.keyboard.press("Tab")
  await expect(num).toHaveValue("10")

  const search = page.getByRole("searchbox", { name: "Find a component" })
  await search.click()
  await page.keyboard.type("chip")
  const clear = search.locator("xpath=..").getByRole("button", { name: "Clear search" })
  await clear.click()
  await expect(search).toHaveValue("")
  await expect(search).toBeFocused()
  await expect(clear).toHaveCount(0)
  await page.keyboard.type("row")
  await page.keyboard.press("Escape")
  await expect(search).toHaveValue("")

  await page.goto(`${origin}/demo.html?bots`)
  await page.getByRole("button", { name: "Settings", exact: true }).click()
  await page.getByRole("button", { name: "General", exact: true }).click()
  const rows = page.getByRole("spinbutton", { name: /Terminal scrollback rows/ })
  const typeInto = async (text: string, key: string) => {
    await rows.click()
    await rows.selectText()
    await page.keyboard.type(text)
    await page.keyboard.press(key)
  }
  await typeInto("1234", "Enter")
  await expect(rows).toHaveValue("1234")
  await rows.click()
  await rows.press("ArrowUp")
  await expect(rows).toHaveValue("1334")
  await rows.press("Alt+ArrowUp")
  await expect(rows).toHaveValue("1335")
  await rows.press("Shift+ArrowDown")
  await expect(rows).toHaveValue("335")
  await typeInto("123", "Tab")
  await expect(rows).toHaveValue("123")
  await typeInto("12.5", "Tab")
  await expect(rows).toHaveValue("123")
  await page.getByRole("button", { name: "Appearance", exact: true }).click()
  await page.getByRole("button", { name: "General", exact: true }).click()
  await expect(rows).toHaveValue("123")
  console.log("controls ok")
} finally {
  await browser.close()
  server?.kill()
}

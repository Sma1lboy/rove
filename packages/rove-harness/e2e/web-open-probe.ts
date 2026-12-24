import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { WIDE, dir, list, open, pick, visit, walk } from "./docs/stand.ts"
const line = "- A task with **bold**, `code` and 一些中文 in one line.\n"
const text = line.repeat(Math.floor(500_000 / Buffer.byteLength(line)))
const once = (n: number) =>
  [`probe-${n}`, WIDE, async (context: any, A: string) => {
    const name = `probe-${n}.md`
    await writeFile(join(dir, name), text)
    const page = await visit(context, A, false, false)
    await list(page).getByRole("button", { name }).waitFor()
    await open(page, name)
    await page.locator(`[data-doc='${name}'] [data-lines]`).first().waitFor({ timeout: 60_000 })
    const root = `[data-doc='${name}']`
    const opened = await page.evaluate(async (root) => {
      const from = performance.now()
      const button = [...document.querySelectorAll(`${root} button`)].find((one) => one.textContent === "Edit") as HTMLElement
      button.click()
      const frame = () => new Promise(requestAnimationFrame)
      const rows = () => document.querySelectorAll(`${root} .ProseMirror li`).length
      while (!rows() && performance.now() - from < 40_000) await frame()
      const first = Math.round(performance.now() - from)
      while (rows() < 8000 && performance.now() - from < 40_000) await frame()
      await frame()
      return { first, whole: Math.round(performance.now() - from) }
    }, root)
    await page.waitForTimeout(1500)
    await page.locator(`${root} .ProseMirror li`).nth(3).click()
    const keys: number[] = []
    for (let i = 0; i < 30; i++) {
      const t0 = performance.now()
      await page.keyboard.press("x")
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(0))))
      keys.push(performance.now() - t0)
      if (i % 5 === 4) await page.waitForTimeout(400)
    }
    keys.sort((a, b) => a - b)
    console.log(`PROBE ${process.env.PROBE_SIDE} first ${opened.first} whole ${opened.whole} key ${Math.round(keys[15] as number)}`)
    await page.close()
  }] as any
await walk(Array.from({ length: 8 }, (_, i) => once(i)))

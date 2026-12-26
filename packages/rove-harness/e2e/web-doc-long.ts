import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { FIRST_ROWS_MS, frames, hold, holdable, press, texts } from "./docs/long.ts"
import { PHONE, WIDE, check, dir, list, mode, onDisk, rich, shoot, until, visit, walk } from "./docs/stand.ts"

const USUAL_SCROLL_MS = 150
const USUAL_KEY_MS = process.env.ROVE_WALK_BROWSER === "webkit" ? 120 : 80
const TEXT = "[data-rich-editor] .ProseMirror"
const VIEW = "[data-doc-text]"

const middle = (all: number[]) => Math.round(all.sort((a, b) => a - b)[all.length >> 1] ?? 0)
const scrollBy = (page: Page, by: number) =>
  page.evaluate(([root, by]) => {
    const dom = [...document.querySelectorAll<HTMLElement>(root)].find((one) => one.getClientRects().length)
    dom?.parentElement?.scrollBy(0, by)
  }, [TEXT, by] as const)

async function noHoles(page: Page): Promise<string[]> {
  const holes: string[] = []
  await scrollBy(page, -10_000_000)
  for (let step = 0; step < 45; step++) {
    await frames(page)
    const hole = await page.evaluate((root) => {
      const dom = [...document.querySelectorAll<HTMLElement>(root)].find((one) => one.getClientRects().length) as HTMLElement
      const box = (dom.parentElement as HTMLElement).getBoundingClientRect()
      const seen = [...dom.querySelectorAll(":scope > *, :scope > ul > li")].flatMap((el) => {
        const { top, bottom, height } = el.getBoundingClientRect()
        const row = Number(/^row (\d+) /.exec(el.textContent ?? "")?.[1] ?? Number.NaN)
        return el.tagName === "UL" || Number.isNaN(row) || height === 0 || bottom < box.top || top > box.bottom ? [] : [{ row, top, bottom }]
      })
      const gap = seen.find((one, i) => i > 0 && (one.row !== (seen[i - 1]?.row ?? 0) + 1 || one.top - (seen[i - 1]?.bottom ?? 0) > 60))
      const spaced = [...dom.querySelectorAll<HTMLElement>(":scope > *, :scope > ul > li")].filter(
        (el) => el.style.marginTop && (el.previousElementSibling as HTMLElement | null)?.style.display !== "none",
      )
      if (spaced.length) return `space left above ${spaced[0]?.textContent?.slice(0, 12)}`
      const [last, tall] = [seen[seen.length - 1], box.bottom - 80]
      return seen.length < 3 || gap || (last?.bottom ?? 0) < tall ? `rows ${seen[0]?.row} to ${last?.row}` : null
    }, TEXT)
    if (hole) holes.push(`step ${step}: ${hole}`)
    await scrollBy(page, 400)
  }
  return holes
}

const long = (kind: keyof typeof texts, phone: boolean) => async (context: BrowserContext, task: string) => {
  const at = `${kind} ${phone ? "phone" : "desktop"}`
  const name = `long-${kind}.md`
  const text = texts[kind]
  await writeFile(join(dir, name), text)
  const page = await visit(context, task, phone, false)
  const file = list(page).getByRole("button", { name })
  await file.waitFor()
  const viewed = await press(file, VIEW)
  check(`${at}: the document shows its first rows within a second`, viewed[0] < FIRST_ROWS_MS, viewed)
  const edit = page.locator("[data-doc]").getByRole("button", { name: "Edit", exact: true }).filter({ visible: true })
  const opened = await press(edit, TEXT)
  await shoot(page, `long-${at.replace(" ", "-")}`)
  check(`${at}: the editor shows the first rows within a second`, opened[0] < FIRST_ROWS_MS, opened)

  const holes = await noHoles(page)
  check(`${at}: no row is missing where the beginning ended`, holes.length === 0, holes.slice(0, 4))

  const scrolls: number[] = []
  for (const by of [...Array(10).fill(700), 30_000, ...Array(5).fill(-900), -60_000]) {
    const from = performance.now()
    await scrollBy(page, by)
    await frames(page)
    scrolls.push(performance.now() - from)
  }
  const scroll = middle(scrolls)
  check(`${at}: scrolling keeps up`, scroll < USUAL_SCROLL_MS, scroll)

  await rich(page).getByText("row 5 with").click()
  await page.keyboard.press("End")
  const keys: number[] = []
  for (let i = 0; i < 20; i++) {
    const from = performance.now()
    await page.keyboard.press("x")
    await frames(page)
    keys.push(performance.now() - from)
    if (i % 5 === 4) await page.waitForTimeout(250)
  }
  const key = middle(keys)
  check(`${at}: typing keeps up`, key < USUAL_KEY_MS, key)
  const typed = "x".repeat(keys.length)
  const saved = async () => (await onDisk(name)) ?? ""
  const kept = await until(async () => (await saved()).includes(typed) && (await saved()).replace(typed, "") === text)
  check(`${at}: only the typed letters change in the file`, kept, (await saved()).length - text.length)
  console.log(`  ${at}: view ${viewed.join(" / ")} ms, edit ${opened.join(" / ")} ms, scroll ${scroll} ms, key ${key} ms`)
}

const early = async (page: Page, context: string) => {
  await rich(page).getByText("row 5 with").waitFor()
  check(`${context}: only the beginning is there`, (await rich(page).getByText("last words").count()) === 0)
}

const between = (kind: keyof typeof texts, phone: boolean) => async (context: BrowserContext, task: string) => {
  const at = `${kind} ${phone ? "phone" : "desktop"}`
  const name = "between.md"
  const text = texts[kind]
  await writeFile(join(dir, name), text)
  await holdable(context)
  const page = await visit(context, task, phone, false)
  await list(page).getByRole("button", { name }).click()
  const same = async (what: string) => {
    await Bun.sleep(1500)
    const now = (await onDisk(name)) ?? ""
    check(`${at}: ${what} while only the beginning shows leaves the file whole`, now === text, now.length - text.length)
  }
  await page.locator(VIEW).getByText("row 5 with").waitFor()

  await mode(page, "Edit")
  await early(page, `${at}, closing`)
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide"))
    document.dispatchEvent(new Event("visibilitychange"))
  })
  await same("hiding the page")
  await early(page, `${at}, switching`)
  await mode(page, "View")
  await same("switching away")
  await mode(page, "Edit")
  await early(page, `${at}, reloading`)
  await page.reload()
  await same("a reload")
  await page.close()

  const again = await visit(context, task, phone, false)
  const file = list(again).getByRole("button", { name })
  if (await until(async () => file.isVisible(), 3000)) await file.click()
  await early(again, `${at}, saving`)
  await rich(again).focus()
  await again.keyboard.press("ControlOrMeta+s")
  await same("saving")
  await again.close()

  const typing = await visit(context, task, phone, false)
  const row = list(typing).getByRole("button", { name })
  if (await until(async () => row.isVisible(), 3000)) await row.click()
  await early(typing, `${at}, typing`)
  await rich(typing).getByText("row 5 with").click()
  await typing.keyboard.type("typed at once")
  await hold(typing, false)
  const kept = async () => (await onDisk(name)) ?? ""
  const whole = await until(async () => (await kept()).includes("typed at once") && (await kept()).replace("typed at once", "") === text)
  check(`${at}: words typed before the rest is there are kept, and so is the rest`, whole, (await kept()).length - text.length)
  const line = (await kept()).split("\n").find((one) => one.includes("typed at once")) ?? ""
  check(`${at}: they are in the row that was clicked`, line.includes("row 5 "), line)
  await typing.close()

  const scrolled = await visit(context, task, phone, false)
  const last = list(scrolled).getByRole("button", { name })
  if (await until(async () => last.isVisible(), 3000)) await last.click()
  await early(scrolled, `${at}, scrolling`)
  await scrollBy(scrolled, 6000)
  await Bun.sleep(300)
  await rich(scrolled).focus()
  await scrolled.keyboard.press("Shift")
  await hold(scrolled, false)
  const holes = await noHoles(scrolled)
  check(`${at}: scrolling before the rest is there leaves no row hidden`, holes.length === 0, holes.slice(0, 4))
}


const { readFileSync, readdirSync, writeFileSync } = await import("node:fs")
const assets = join(import.meta.dirname, "../../rove-web/dist/assets")
const file = join(assets, readdirSync(assets).find((f) => /^worker-/.test(f)) as string)
const cpu = readFileSync(file, "utf8")
const gpu = cpu.replace("{willReadFrequently:!0}", "{}")
if (gpu === cpu) throw new Error("nothing patched")
const load = () => Bun.spawnSync(["bash", "-c", "top -b -n 2 -d 8 -w 200 | awk '/^top -/{n++} n==2' | sed -n '3p;8,60p' | grep -E 'Cpu|WPE' "]).stdout.toString().trim().split("\n").map((l) => l.replace(/\s+/g, " ").split(" ")).map((c) => (c[0]?.startsWith("%Cpu") || c[1]?.startsWith("%Cpu") ? c.join(" ").slice(0, 60) : `${c.at(-1)}:${c.find((x, i) => i >= 8 && /^[\d.]+$/.test(x))}`)).join("  ")
const probe = (name: string, code: string) => async (context: BrowserContext, task: string) => {
  writeFileSync(file, code)
  await writeFile(join(dir, "plan.md"), "# Plan\n")
  const pages: Page[] = []
  for (let i = 0; i < 4; i++) {
    const from = Date.now()
    const page = await visit(context, task, false, false)
    await list(page).getByRole("button", { name: "plan.md" }).waitFor()
    pages.push(page)
    console.log(`COST ${name} page ${i + 1} ready in ${Date.now() - from} ms`)
    await Bun.sleep(4000)
    console.log(`COST ${name} ${i + 1} idle: ${load()}`)
  }
  const first = pages[0] as Page
  const term = first.locator("[data-stream]").filter({ visible: true }).first()
  if (await term.count()) {
    await term.click()
    await first.keyboard.type("for i in $(seq 4000); do echo line $i; sleep 0.01; done")
    await first.keyboard.press("Enter")
    await Bun.sleep(1000)
    console.log(`COST ${name} 4 streaming: ${load()}`)
    await first.keyboard.press("Control+c")
  } else console.log("COST no terminal")
  await shoot(first, `cost-${name}`)
  check("probe", true)
}
await walk([
  ["g1", WIDE, probe("gpu", gpu)],
  ["c1", WIDE, probe("cpu", cpu)],
  ["g2", WIDE, probe("gpu", gpu)],
  ["c2", WIDE, probe("cpu", cpu)],
])

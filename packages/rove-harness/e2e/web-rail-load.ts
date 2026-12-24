import type { BrowserContext, Page } from "@playwright/test"
import { PHONE, READER, WIDE, address, check, home, late, shoot, walk } from "./docs/stand.ts"
import { rove } from "./tour/seed.ts"

const MODS = { kanban: "Kanban", issues: "Issues" } as const
type Mod = keyof typeof MODS
const HELD_MS = 3000

async function watch(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (window !== window.top) return
    const moves: string[] = []
    Object.assign(window, { __railMoves: moves })
    const last = new Map<string, number>()
    const tick = () => {
      const rail = [...document.querySelectorAll("[data-tp-region='rail']")].find((el) => el.checkVisibility())
      const rows = [...(rail?.querySelectorAll<HTMLElement>("[data-row], .rail-nav-row") ?? [])]
      const listed = rows.some((el) => el.dataset.row)
      for (const el of rows) {
        const name = el.dataset.row ?? el.innerText.trim()
        const top = el.getBoundingClientRect().top
        const by = Math.round(top - (last.get(name) ?? top))
        if (Math.abs(by) > 1) moves.push(`${name}: ${by}px`)
        if (listed) last.set(name, top)
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}

const first = (name: string, installed: readonly Mod[], phone = false) => async (context: BrowserContext) => {
  for (const mod of Object.keys(MODS) as Mod[]) rove(home, ["mod", installed.includes(mod) ? "install" : "uninstall", mod])
  await late(context, ["builtinMods.list"], HELD_MS)
  const page = await context.newPage()
  await watch(page)
  await page.goto(address())
  const rail = page.locator("[data-tp-region='rail']").filter({ visible: true })
  await rail.locator("[data-row]", { hasText: READER }).first().waitFor()
  await shoot(page, `${name}-first`)
  const pages = await rail.locator(".rail-nav-row").allInnerTexts()
  const shown = Object.values(MODS).filter((label) => pages.some((text) => text.trim() === label))
  const wanted = phone ? [] : installed.map((mod) => MODS[mod])
  check(`${name}: the sessions come with the pages that are installed`, shown.join() === wanted.join(), { shown, wanted })
  await page.waitForTimeout(HELD_MS + 1500)
  const moves = await page.evaluate(() => (window as unknown as { __railMoves: string[] }).__railMoves)
  check(`${name}: nothing in the list moves after that`, moves.length === 0, moves)
  await shoot(page, `${name}-settled`)
}

await walk([
  ["both", WIDE, first("both", ["kanban", "issues"])],
  ["one", WIDE, first("one", ["issues"])],
  ["none", WIDE, first("none", [])],
  ["phone", PHONE, first("phone", ["kanban", "issues"], true)],
])

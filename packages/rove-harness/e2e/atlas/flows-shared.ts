
import { click, clickText, look, type as typeText } from "../hero-capture.ts"

const KEYS: Record<string, string> = {
  enter: "Enter",
  esc: "Escape",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  tab: "Tab",
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`f${i + 1}`, `F${i + 1}`])),
}
const MODS: Record<string, string> = { ctrl: "Control", alt: "Alt", shift: "Shift" }

type Page = Parameters<typeof click>[0]

const ATLAS_SETTLE_MS = 150

export async function press(page: Page, ...tokens: string[]): Promise<void> {
  for (const token of tokens) {
    const parts = token.toLowerCase().split("+")
    const key = parts.pop() ?? ""
    await page.keyboard.press([...parts.map((p) => MODS[p] ?? p), KEYS[key] ?? key].join("+"))
    await page.waitForTimeout(ATLAS_SETTLE_MS)
  }
}

export { click, clickText, look, typeText }


const SEEDED_TASK = "add-a-request-timeout"

export async function openSeededTab(page: Page): Promise<void> {
  await clickText(page, SEEDED_TASK, 0, { below: 1 })
}

export type Step = {
  readonly name: string
  readonly subject: string
  readonly drive: (page: Page) => Promise<void>
}

export type Flow = {
  readonly name: string
  readonly summary: string
  readonly width?: number
  readonly height?: number
  readonly steps: readonly Step[]
}

export async function intoSidebar(page: Page): Promise<void> {
  await clickText(page, "▎main")
  await press(page, "ctrl+u")
  await press(page, "ctrl+a", "h")
  await page.waitForTimeout(1_500)
}


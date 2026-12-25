
import { resolve } from "node:path"
import type { Page } from "@playwright/test"

export const REPO_ROOT: string = resolve(import.meta.dirname, "../../..")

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

function chord(token: string): string {
  const parts = token.toLowerCase().split("+")
  const key = parts.pop() ?? ""
  return [...parts.map((part) => MODS[part] ?? part), KEYS[key] ?? key].join("+")
}

export async function press(page: Page, ...tokens: string[]): Promise<void> {
  for (const token of tokens) {
    await page.keyboard.press(chord(token))
    await page.waitForTimeout(400)
  }
}

export async function click(page: Page, x: number, y: number, button: "left" | "right" = "left"): Promise<void> {
  await page.getByTestId("opentui-terminal").click({ position: { x, y }, button })
  await page.waitForTimeout(800)
}

const CELL = { width: 7, height: 16 } as const

export async function clickText(
  page: Page,
  needle: string,
  minCol = 0,
  {
    nth = 0,
    below = 0,
    maxCol = Number.POSITIVE_INFINITY,
    button,
  }: { nth?: number; below?: number; maxCol?: number; button?: "left" | "right" } = {},
): Promise<void> {
  const hit = await page.getByTestId("opentui-buffer").evaluate(
    (el, [text, min, skip, max]) => {
      const lines = (el.textContent ?? "").split("\n")
      let seen = 0
      for (const [row, line] of lines.entries()) {
        const col = line.indexOf(text as string, min as number)
        if (col < 0 || col >= (max as number)) continue
        if (seen === skip) return { row, col }
        seen += 1
      }
      return null
    },
    [needle, minCol, nth, maxCol] as const,
  )
  if (!hit) throw new Error(`no ${JSON.stringify(needle)} (match ${nth}) on screen between columns ${minCol} and ${maxCol}`)
  await click(page, (hit.col + 1) * CELL.width, (hit.row + below) * CELL.height + CELL.height / 2, button)
}

export async function type(page: Page, text: string, clear = "ctrl+u"): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await page.keyboard.type(text, { delay: 80 })
    await page.waitForTimeout(900)
    if (await look(page, text.slice(-14), 5_000)) return
    await press(page, clear)
  }
  console.error(`[hero:capture] text never echoed: ${JSON.stringify(text)}`)
}

export async function look(page: Page, needle: string, timeout = 60_000): Promise<boolean> {
  const buffer = await page.getByTestId("opentui-buffer").elementHandle()
  try {
    await page.waitForFunction(
      ([el, text]) => (el as Element | null)?.textContent?.includes(text as string) ?? false,
      [buffer, needle] as const,
      { timeout },
    )
    return true
  } catch {
    console.error(`[hero:capture] never saw ${JSON.stringify(needle)} — moving on`)
    return false
  }
}

export async function gone(page: Page, needle: string, timeout = 180_000): Promise<boolean> {
  const buffer = await page.getByTestId("opentui-buffer").elementHandle()
  try {
    await page.waitForFunction(
      ([el, text]) => !((el as Element | null)?.textContent?.includes(text as string) ?? false),
      [buffer, needle] as const,
      { timeout, polling: 1_000 },
    )
    return true
  } catch {
    console.error(`[hero:capture] ${JSON.stringify(needle)} never cleared — moving on`)
    return false
  }
}

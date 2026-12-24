import type { Page } from "@playwright/test"
import { en, zh } from "../../../rove-web/src/i18n/index.ts"

const MOST_LINES = 3

export async function cutNotes(page: Page, key: "unstored" | "held", widths: readonly number[]): Promise<string[]> {
  const cut: string[] = []
  const before = page.viewportSize() as { width: number; height: number }
  const note = page.getByText(en.editor[key], { exact: true }).filter({ visible: true })
  for (const width of widths) {
    await page.setViewportSize({ width, height: before.height })
    for (const [lang, said] of [["en", en.editor[key]], ["zh", zh.editor[key]]] as const) {
      const at = await note.evaluate((el, said) => {
        const text = el.firstChild as Text
        const was = text.data
        text.data = said
        const words = document.createRange()
        words.selectNodeContents(el)
        const box = el.getBoundingClientRect()
        const out = {
          lines: new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size,
          whole: el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
          inside: box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight,
        }
        for (let around = el.parentElement; around; around = around.parentElement) {
          if (getComputedStyle(around).overflowX === "visible") continue
          const edge = around.getBoundingClientRect()
          out.inside &&= box.left >= edge.left - 0.5 && box.right <= edge.right + 0.5 && box.top >= edge.top - 0.5 && box.bottom <= edge.bottom + 0.5
        }
        text.data = was
        return out
      }, said)
      if (!at.whole || !at.inside || at.lines > MOST_LINES) cut.push(`${width} ${lang} ${JSON.stringify(at)}`)
    }
  }
  await page.setViewportSize(before)
  return cut
}

import type { Page } from "@playwright/test"

const KEY = process.platform === "darwin" ? "Meta+ArrowRight" : "End"

export async function toLineEnd(page: Page): Promise<void> {
  await page.keyboard.press(KEY)
  const left = await page.evaluate(() => {
    const at = getSelection()
    const block = (at?.anchorNode instanceof Element ? at.anchorNode : at?.anchorNode?.parentElement)?.closest("p, li, h1, h2, h3")
    if (!at?.anchorNode || !block) return "no cursor in the text"
    const rest = document.createRange()
    rest.selectNodeContents(block)
    rest.setStart(at.anchorNode, at.anchorOffset)
    const { bottom } = at.getRangeAt(0).getBoundingClientRect()
    const line = [...rest.getClientRects()].filter((one) => one.width > 1 && bottom > 0 && one.top < bottom && one.bottom >= bottom)
    return line.length ? `text is left behind the cursor: ${rest.toString().slice(0, 40)}` : ""
  })
  if (left) throw new Error(`${KEY} did not reach the end of the line: ${left}`)
}

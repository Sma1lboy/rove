import type { Page } from "@playwright/test"

export async function addressBar(page: Page, say: (what: string, ok: boolean, detail?: unknown) => void, touch: boolean) {
  const bar = page.locator("input.browser-url").filter({ visible: true })
  const picked = () =>
    bar.evaluate((el: HTMLInputElement) => ({ from: el.selectionStart ?? -1, to: el.selectionEnd ?? -1, all: el.value.length, value: el.value }))
  const leave = () => bar.evaluate((el: HTMLInputElement) => el.blur())
  const whole = async (how: string) => {
    const got = await picked()
    say(`${how} selects the whole address`, got.value.startsWith("http") && got.from === 0 && got.to === got.all, got)
  }
  await leave()
  await (touch ? bar.tap() : bar.click())
  await whole(touch ? "a tap" : "a click")
  // a tap inside a selection is the browser's own: Chromium keeps the selection, WebKit moves the caret
  if (!touch) {
    await page.waitForTimeout(600)
    await bar.click({ position: { x: 60, y: 8 } })
    const again = await picked()
    say("a second one places the caret", again.from === again.to && again.from > 0 && again.from < again.all, again)
  }
  await leave()
  await bar.focus()
  await whole("focus from code")
  await page.keyboard.press("Shift+Tab")
  await page.keyboard.press("Tab")
  await whole("the Tab key")
  if (!touch) {
    await leave()
    const box = await bar.boundingBox()
    if (!box) throw new Error("no address bar")
    await page.mouse.move(box.x + 30, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + 90, box.y + box.height / 2, { steps: 6 })
    await page.mouse.up()
    const part = await picked()
    say("a drag selects part of it", part.to > part.from && part.to - part.from < part.all, part)
    await leave()
    await bar.focus()
  }
  const { value } = await picked()
  await page.keyboard.type("x")
  say("and typing replaces it", (await bar.inputValue()) === "x", await bar.inputValue())
  await bar.fill(value)
  await leave()
}

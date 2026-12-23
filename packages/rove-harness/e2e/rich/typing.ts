import type { CDPSession, Page } from "@playwright/test"
import { type At, type Check, type ExpectText, type Held, TEXT, saved, settled, shots } from "./page.ts"

export async function ime(cdp: CDPSession, page: Page, check: Check, at: At) {
  await at("/usr/bin")
  await page.keyboard.press("Enter")
  await page.waitForTimeout(1200)
  const before = await saved(page)
  for (const text of ["n", "ni", "ni'h", "ni'hao"]) {
    await cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length })
    await page.waitForTimeout(350)
  }
  check((await saved(page)) === before, "letters still being composed were saved")
  await page.evaluate(() =>
    (window as unknown as Held).richDoc.change((text) => text.replace("# Release plan", "# Release plan 2")),
  )
  await page.waitForTimeout(2500)
  check((await page.locator(TEXT).getByText("ni'hao").count()) === 1, "an outside change broke the word being composed")
  await cdp.send("Input.insertText", { text: "你好" })
  check(await settled(page, "你好"), "the composed word was not saved")
  const text = await saved(page)
  check(text.includes("# Release plan 2"), "the change that arrived while composing was lost")
  check(!text.includes("ni'hao"), "composed letters stayed in the file")
  await page.keyboard.press("Enter")
  await cdp.send("Input.imeSetComposition", { text: "/bt", selectionStart: 3, selectionEnd: 3 })
  await page.waitForTimeout(200)
  check((await page.locator("[data-slash-menu]").count()) === 0, "the slash menu opened while composing")
  await cdp.send("Input.imeSetComposition", { text: "", selectionStart: 0, selectionEnd: 0 })
  await cdp.send("Input.insertText", { text: "、" })
  await page.locator("[data-slash-menu]").waitFor()
  await cdp.send("Input.insertText", { text: "引用" })
  await page.waitForTimeout(200)
  check((await page.locator("[data-slash-menu] button").count()) === 1, "a Chinese query did not narrow the menu")
  await page.keyboard.press("Enter")
  await page.keyboard.type("quoted")
  check(await settled(page, "> quoted"), "a block picked with a Chinese query")
}

export async function aboveKeyboard(page: Page, at: At, check: Check) {
  const SEEN = 420
  await page.evaluate((height) => {
    const view = Object.assign(new EventTarget(), { width: 390, height, offsetTop: 0, offsetLeft: 0, scale: 1 })
    Object.defineProperty(window, "visualViewport", { configurable: true, value: view })
    document.documentElement.style.setProperty("--vvh", `${height}px`)
  }, SEEN)
  await at("Added by an agent.")
  await page.keyboard.press("Enter")
  await page.evaluate((middle) => {
    const at = getSelection()?.anchorNode as Element
    const { top } = (at.nodeType === 1 ? at : (at.parentElement as Element)).getBoundingClientRect()
    window.scrollBy(0, top - middle)
  }, SEEN / 2)
  await page.keyboard.type("/")
  const menu = page.locator("[data-slash-menu]")
  await menu.waitFor()
  await page.waitForTimeout(400)
  const { top, bottom } = await menu.evaluate((el) => el.getBoundingClientRect())
  check(top >= 0 && bottom <= SEEN, `the slash menu goes from ${top} to ${bottom} with ${SEEN}px above the keyboard`)
  const clip = { x: 0, y: 0, width: 390, height: SEEN }
  if (shots) await page.screenshot({ path: `${shots}/phone-slash-keyboard.png`, clip })
  await page.keyboard.press("Backspace")
  await page.keyboard.press("Backspace")
  await page.evaluate(() => {
    Reflect.deleteProperty(window, "visualViewport")
    document.documentElement.style.removeProperty("--vvh")
  })
}

export async function paste(page: Page, mod: string, at: At, expectText: ExpectText, check: Check) {
  const put = (data: Record<string, string>) =>
    page.evaluate(
      ([root, data]) => {
        const transfer = new DataTransfer()
        for (const [type, text] of Object.entries(data as Record<string, string>)) transfer.setData(type, text)
        const event = new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true })
        document.querySelector(root as string)?.dispatchEvent(event)
      },
      [TEXT, data] as const,
    )
  await at("quoted")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Enter")
  await put({
    "text/html":
      '<p onclick="window.hit=1">safe <b>bold</b> <a href="javascript:window.hit=1">bad</a> <a href="https://a.b/c">good</a><img src=x onerror="window.hit=1"><script>window.hit=1</script></p><table><tr><td><p>one</p><p>two</p></td><td>three</td></tr></table>',
  })
  await expectText("safe **bold** bad [good](https://a.b/c)", "pasted HTML")
  await expectText("| one<br>two | three |", "a pasted table")
  check((await page.evaluate(() => (window as unknown as { hit?: number }).hit)) === undefined, "pasted script ran")
  check(!/javascript:|onerror|onclick/.test(await saved(page)), "unsafe HTML reached the file")
  await at("Added by an agent.")
  await page.keyboard.press("Enter")
  await put({ "text/plain": "## Pasted\n\n- x\n- [ ] y" })
  await expectText("## Pasted\n\n- x\n- [ ] y\n\nAnd one more line.", "pasted Markdown")
  await page.keyboard.press(`${mod}+a`)
  const copied = await page.evaluate((root) => {
    const transfer = new DataTransfer()
    const event = new ClipboardEvent("copy", { clipboardData: transfer, bubbles: true, cancelable: true })
    document.querySelector(root as string)?.dispatchEvent(event)
    return transfer.getData("text/plain")
  }, TEXT)
  check(copied.includes("| Step | Owner | Days |") && copied.includes("- [x] Round trip"), `copied text was ${copied}`)
}

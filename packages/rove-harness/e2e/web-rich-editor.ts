import { type Browser, type CDPSession, type Page, chromium, devices, webkit } from "@playwright/test"
import { openWebSite } from "./web-site.ts"

const site = await openWebSite(process.env.ROVE_RICH_EDITOR_URL)
const shots = process.env.ROVE_RICH_EDITOR_SHOTS
const failures: string[] = []
const safari = process.argv.includes("webkit")
const TEXT = "[data-rich-editor] .ProseMirror"

type Held = { richDoc: { text(): string; change(edit: (text: string) => string): void } }
const saved = (page: Page) => page.evaluate(() => (window as unknown as Held).richDoc.text())

async function walk(browser: Browser, phone: boolean) {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 },
    hasTouch: phone,
    isMobile: phone,
    ...(safari ? {} : { permissions: ["clipboard-read", "clipboard-write"] }),
    ...(safari && phone ? { userAgent: devices["iPhone 15"].userAgent } : {}),
  })
  const page = await context.newPage()
  if (safari && phone)
    await page.addInitScript(() => Object.defineProperty(navigator, "platform", { get: () => "iPhone" }))
  const cdp = safari ? null : await context.newCDPSession(page)
  page.setDefaultTimeout(10_000)
  const errors: string[] = []
  page.on("pageerror", (err) => errors.push(String(err)))
  const where = phone ? "phone" : "desktop"
  const check = (ok: boolean, text: string) => {
    if (!ok) failures.push(`${where}: ${text}`)
  }
  const expectText = async (part: string, what: string) => {
    const ok = await page
      .waitForFunction((part) => (window as unknown as Held).richDoc.text().includes(part), part, { timeout: 4000 })
      .then(
        () => true,
        () => false,
      )
    check(ok, ok ? "" : `${what}\n    wanted ${JSON.stringify(part)} in\n${await saved(page)}`)
  }
  const shot = async (name: string) => {
    if (!shots) return
    await page.waitForTimeout(300)
    await page.locator("[data-rich-tile]").screenshot({ path: `${shots}/${where}-${name}.png` })
    await page.screenshot({ path: `${shots}/${where}-${name}-page.png` })
  }
  const caretAfter = (words: string) =>
    page.evaluate(
      ([root, words]) => {
        const dom = document.querySelector(root as string) as HTMLElement
        const walker = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
          const at = node.data.indexOf(words as string)
          if (at < 0) continue
          node.parentElement?.scrollIntoView({ block: "center" })
          dom.focus()
          getSelection()?.collapse(node, at + (words as string).length)
          return true
        }
        return false
      },
      [TEXT, words],
    )
  const at = async (words: string) => {
    check(await caretAfter(words), `no text ${words}`)
    await page.waitForTimeout(60)
  }
  const mod = safari && phone ? "Meta" : "ControlOrMeta"
  const button = (name: string) => page.locator("[data-rich-editor]").getByRole("button", { name, exact: true })
  const press = async (name: string) => {
    const one = button(name)
    await one.scrollIntoViewIfNeeded()
    await (phone ? one.tap() : one.click())
  }
  const item = async (name: string) => {
    const one = page
      .getByRole("menuitem", { name, exact: true })
      .or(page.getByRole("menuitemradio", { name, exact: true }))
    await (phone ? one.first().tap() : one.first().click())
  }

  await page.goto(`${site.origin}/gallery.html`)
  await page.locator(TEXT).waitFor({ timeout: 60_000 })
  await page.locator("[data-rich-tile]").scrollIntoViewIfNeeded()
  const first = await saved(page)
  await page.getByRole("button", { name: "Markdown", exact: true }).click()
  await shot("source")
  await page.getByRole("button", { name: "Formatted" }).click()
  await page.locator(TEXT).waitFor()
  await shot("open")

  await at("Ship the ")
  await page.keyboard.type("new ")
  await expectText("Ship the new **document editor**", "typing did not reach the file")
  const typed = await saved(page)
  check(typed === first.replace("Ship the **", "Ship the new **"), "typing in one paragraph changed something else")

  await page.keyboard.press(`${mod}+z`)
  check(await settleTo(page, first), "undo did not bring the original bytes back")

  await at("on a phone")
  await page.keyboard.press("Enter")
  await page.keyboard.type("on a tablet")
  await expectText("   * on a phone\n   * on a tablet\n   * on a desktop", "Enter in a nested list")

  await at("input method")
  await page.keyboard.press("Enter")
  await page.keyboard.type("Another")
  await expectText("- [ ] Another", "a new task")
  const box = page.locator(`${TEXT} [role=checkbox]`).nth(1)
  await (phone ? box.tap() : box.click())
  await expectText("- [x] Try it with a Chinese", "ticking a task")

  await at("Nothing merges without a green gate.")
  await page.keyboard.press("Enter")
  await page.keyboard.press("Enter")
  await page.keyboard.type("/tab")
  await page.locator("[data-slash-menu]").waitFor()
  await shot("slash")
  await page.keyboard.press("Enter")
  await page.locator(`${TEXT} table`).nth(1).waitFor()
  await page.keyboard.type("Name")
  await page.keyboard.press("Tab")
  await page.keyboard.type("a|b")
  await page.keyboard.press("Enter")
  await page.keyboard.type("below")
  await expectText("| Name | a\\|b |  |\n| --- | --- | --- |\n|  | below |  |", "a table from the slash menu")
  await press("Table options")
  await shot("table-menu")
  await item("Align right")
  await expectText("| --- | --: | --- |", "aligning a column")
  await press("Table options")
  await item("Delete column")
  await expectText("| Name |  |\n| --- | --- |", "deleting a column")
  await press("Table options")
  await item("Delete table")
  check((await page.locator(`${TEXT} table`).count()) === 1, "deleting a table")

  await at("Before the release")
  await page.keyboard.press("Enter")
  await page.keyboard.type("/")
  await page.locator("[data-slash-menu]").waitFor()
  await page.keyboard.press("Escape")
  check((await page.locator("[data-slash-menu]").count()) === 0, "Escape did not close the slash menu")
  await page.keyboard.type("usr/bin")
  check((await page.locator("[data-slash-menu]").count()) === 0, "the slash menu came back")
  await expectText("/usr/bin", "a plain slash")
  await page.keyboard.press("Escape")
  await page.keyboard.press("Tab")
  check(
    await page.evaluate((text) => !document.activeElement?.matches(text), TEXT),
    "Escape and then Tab did not leave the editor",
  )

  if (cdp) await ime(cdp, page, check, at)
  else {
    await at("/usr/bin")
    await page.keyboard.press("Enter")
    await page.keyboard.type("/quote")
    await page.locator("[data-slash-menu]").waitFor()
    await page.keyboard.press("Enter")
    await page.keyboard.type("quoted")
    check(await settled(page, "> quoted"), "a quote from the slash menu")
  }

  const before = await page.evaluate((root) => {
    const dom = document.querySelector(root as string) as HTMLElement
    const scroller = dom.closest("[data-text-editor]") as HTMLElement
    const quote = [...dom.querySelectorAll("blockquote")].at(-1) as HTMLElement
    quote.scrollIntoView({ block: "center" })
    return { top: quote.getBoundingClientRect().top - scroller.getBoundingClientRect().top, y: scroller.scrollTop }
  }, TEXT)
  await at("green gate")
  await page.waitForTimeout(1200)
  await page.evaluate(() =>
    (window as unknown as Held).richDoc.change((text) =>
      text.replace(/# Release plan.*\n/, "$&\nAdded by an agent.\n\nAnd one more line.\n"),
    ),
  )
  await page.locator(TEXT).getByText("Added by an agent.").waitFor({ timeout: 6000 })
  const after = await page.evaluate((root) => {
    const dom = document.querySelector(root as string) as HTMLElement
    const scroller = dom.closest("[data-text-editor]") as HTMLElement
    const quote = [...dom.querySelectorAll("blockquote")].at(-1) as HTMLElement
    const sel = getSelection()
    return {
      top: quote.getBoundingClientRect().top - scroller.getBoundingClientRect().top,
      y: scroller.scrollTop,
      caret: sel?.anchorNode?.textContent?.slice(0, sel.anchorOffset),
    }
  }, TEXT)
  check(Math.abs(after.top - before.top) < 40, `an outside change moved the view by ${after.top - before.top}px`)
  check(after.caret?.endsWith("green gate") === true, `an outside change moved the caret to ${after.caret}`)
  await page.keyboard.type("!")
  await expectText("green gate!", "typing after an outside change")
  await expectText("Added by an agent.", "the outside change was lost")

  await paste(page, mod, at, expectText, check)

  const whole = await saved(page)
  await at("Release plan")
  await page.keyboard.press("End")
  await page.keyboard.press("Enter")
  await page.keyboard.type("two lines")
  await expectText("two lines", "a line to select")
  await page.keyboard.press("Home")
  await page.keyboard.press("Shift+ArrowDown")
  await page.keyboard.press("Enter")
  await page.keyboard.type("after ")
  await expectText("\n\nafter ", "Enter over a whole selected block")
  check(!(await saved(page)).includes("two lines"), "Enter over a whole selected block kept its text")
  let undone = false
  for (let i = 0; i < 6 && !undone; i++) {
    await page.keyboard.press(`${mod}+z`)
    undone = await settleTo(page, whole, 1200)
  }
  check(undone, "undo after Enter over a selected block")
  if (phone) await aboveKeyboard(page, at, check)

  await press("Find in document")
  await page.getByRole("searchbox", { name: "Find in document" }).fill("on a")
  await page.locator("[data-rich-find] output").getByText("1 of 3").waitFor()
  await page.keyboard.press("Enter")
  await page.locator("[data-rich-find] output").getByText("2 of 3").waitFor()
  await shot("find")
  await page.keyboard.press("Escape")
  check((await page.evaluate(() => getSelection()?.toString())) === "on a", "closing find did not select the match")

  await press("Outline")
  await page.getByRole("navigation", { name: "Outline" }).waitFor()
  await shot("outline")
  await (phone ? page.keyboard.press("Escape") : press("Outline"))
  await page.getByRole("navigation", { name: "Outline" }).waitFor({ state: "detached" })
  await outline(page, mod, at, press, check)
  await escapes(page, phone, at, press, check)

  await page.locator(`${TEXT} pre`).first().scrollIntoViewIfNeeded()
  check((await page.locator(`${TEXT} pre [class*=syntax]`).count()) > 3, "code is not coloured")
  await shot("code")

  await page.getByRole("button", { name: "Markdown", exact: true }).click()
  await page.locator(".cm-editor").waitFor()
  await page.getByRole("button", { name: "Formatted" }).click()
  await page.locator(TEXT).waitFor()
  const small = await page.evaluate(() => {
    const bar = document.querySelector("[data-rich-editor] [role=toolbar]") as HTMLElement
    return [...bar.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().height < 32).length
  })
  if (phone) check(small === 0, `${small} toolbar buttons are too small to tap`)
  check(errors.length === 0, `page errors: ${errors.join("; ")}`)
  await context.close()
}

const settleTo = (page: Page, want: string, timeout = 4000) =>
  page
    .waitForFunction((want) => (window as unknown as Held).richDoc.text() === want, want, { timeout })
    .then(
      () => true,
      () => false,
    )

type Check = (ok: boolean, text: string) => void
type At = (words: string) => Promise<void>

async function outline(page: Page, mod: string, at: At, press: At, check: Check) {
  const panel = page.getByRole("navigation", { name: "Outline" })
  const heading = panel.getByRole("button").last()
  const find = page.locator("[data-rich-find]")
  const landsInText = async (how: string, pick: () => Promise<void>) => {
    await page.evaluate(() => {
      const held = window as unknown as { landed?: string }
      held.landed = undefined
      const read = () => {
        const { activeElement: el } = document
        held.landed = el?.matches(".ProseMirror") ? "text" : `${el?.tagName} ${el?.getAttribute("aria-label")}`
      }
      addEventListener("click", () => requestAnimationFrame(() => requestAnimationFrame(read)), { once: true })
    })
    await pick()
    const landed = await page.waitForFunction(() => (window as unknown as { landed?: string }).landed)
    check((await landed.jsonValue()) === "text", `${how} left the focus on ${await landed.jsonValue()}`)
    await panel.waitFor({ state: "detached" })
    await page.keyboard.press(`${mod}+f`)
    const opened = await find.waitFor({ timeout: 2000 }).then(
      () => true,
      () => false,
    )
    check(opened, `the find shortcut did nothing after ${how}`)
    if (opened) await page.keyboard.press("Escape")
  }
  await at("Release plan")
  await press("Outline")
  await landsInText("picking a heading", () => heading.click())
  const opener = page.locator("[data-rich-editor]").getByRole("button", { name: "Outline", exact: true })
  await opener.focus()
  await page.keyboard.press("Enter")
  await panel.waitFor()
  await page.keyboard.press("Escape")
  await panel.waitFor({ state: "detached" })
  await page.waitForTimeout(50)
  check(await opener.evaluate((el) => el === document.activeElement), "Escape did not go back to the Outline button")
  await page.keyboard.press("Enter")
  await heading.focus()
  await landsInText("picking a heading by keyboard", () => page.keyboard.press("Enter"))
}

async function escapes(page: Page, phone: boolean, at: At, press: At, check: Check) {
  const panel = page.getByRole("navigation", { name: "Outline" })
  const find = page.locator("[data-rich-find]")
  const slash = page.locator("[data-slash-menu]")
  const escape = async (what: string, open: string) => {
    await page.keyboard.press("Escape")
    await page.waitForTimeout(400)
    const now: string[] = []
    for (const [name, one] of [["slash", slash], ["find", find], ["outline", panel]] as const)
      if (await one.count()) now.push(name)
    check(now.join(" ") === open, `${what}: Escape in the text left "${now.join(" ")}" open, not "${open}"`)
    const caret = await page.evaluate((text) => {
      const sel = getSelection()
      const said = sel?.isCollapsed ? sel.anchorNode?.textContent?.slice(0, sel.anchorOffset) : "a selection"
      return document.activeElement?.matches(text) ? said : `the focus on ${document.activeElement?.tagName}`
    }, TEXT)
    check(/(Release plan|\/|\/usr)$/.test(caret ?? ""), `${what}: Escape moved the cursor to ${caret}`)
  }
  await press("Find in document")
  await page.getByRole("searchbox", { name: "Find in document" }).fill("on a")
  await at("Release plan")
  await escape("find", "")
  if (await find.count()) await find.getByRole("button", { name: "Close" }).click()
  if (phone) return
  await press("Find in document")
  await page.getByRole("searchbox", { name: "Find in document" }).fill("on a")
  const next = find.getByRole("button", { name: "Next match" })
  await next.click()
  await page.keyboard.press("Escape")
  check((await find.count()) === 0, "Escape after a click on Next left the find bar open")
  if (await find.count()) await find.getByRole("button", { name: "Close" }).click()
  await press("Find in document")
  await page.getByRole("searchbox", { name: "Find in document" }).fill("on a")
  await next.focus()
  await page.keyboard.press("Escape")
  check((await find.count()) === 0, "Escape on the focused Next button left the find bar open")
  if (await find.count()) await find.getByRole("button", { name: "Close" }).click()
  await at("Release plan")
  await press("Outline")
  await panel.waitFor()
  await escape("outline", "")
  if (await panel.count()) await press("Outline")
  await press("Find in document")
  await at("Release plan")
  await press("Outline")
  await panel.waitFor()
  await escape("find under the outline", "outline")
  await escape("then the outline", "")
  await at("Release plan")
  await page.keyboard.press("End")
  await page.keyboard.press("Enter")
  await press("Outline")
  await panel.waitFor()
  await page.keyboard.type("/")
  await slash.waitFor()
  await escape("slash menu over the outline", "outline")
  await escape("then the outline again", "")
  await page.keyboard.press("Backspace")
  await press("Outline")
  await panel.waitFor()
  await page.keyboard.type("/usr")
  await slash.waitFor({ state: "detached" })
  await escape("a slash with no match", "")
  for (let i = 0; i < 5; i++) await page.keyboard.press("Backspace")
}

async function ime(cdp: CDPSession, page: Page, check: Check, at: At) {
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

const settled = (page: Page, part: string) =>
  page
    .waitForFunction((part) => (window as unknown as Held).richDoc.text().includes(part), part, { timeout: 4000 })
    .then(
      () => true,
      () => false,
    )

async function aboveKeyboard(page: Page, at: At, check: Check) {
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

async function paste(page: Page, mod: string, at: At, expectText: (part: string, what: string) => Promise<void>, check: Check) {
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

const browser = await (safari ? webkit : chromium).launch()
try {
  for (const phone of [false, true])
    await walk(browser, phone).catch((err) => failures.push(`${phone ? "phone" : "desktop"}: ${String(err)}`))
} finally {
  await browser.close()
  site.close()
}
if (failures.length) {
  console.error(failures.join("\n"))
  process.exit(1)
}
console.log("rich editor: every step passed at 1280 and 390")

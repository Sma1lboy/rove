import { type Browser, type Page, chromium, devices, webkit } from "@playwright/test"
import { type Held, LINE_END, LINE_START, TEXT, saved, settleTo, settled, shots } from "./rich/page.ts"
import { escapes, foldedTools, outline } from "./rich/tools.ts"
import { aboveKeyboard, ime, paste } from "./rich/typing.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const site = await openWebSite(process.env.ROVE_RICH_EDITOR_URL)
const failures: string[] = []
const safari = process.argv.includes("webkit")
let now: Page | null = null

async function walk(browser: Browser, phone: boolean) {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 },
    hasTouch: phone,
    isMobile: phone,
    ...(safari ? {} : { permissions: ["clipboard-read", "clipboard-write"] }),
    ...(safari && phone ? { userAgent: devices["iPhone 15"].userAgent } : {}),
  })
  const page = await context.newPage()
  now = page
  if (safari && phone)
    await page.addInitScript(() => Object.defineProperty(navigator, "platform", { get: () => "iPhone" }))
  const cdp = safari ? null : await context.newCDPSession(page)
  page.setDefaultTimeout(10_000)
  const errors: string[] = []
  page.on("pageerror", (err) => errors.push(String(err)))
  const where = phone ? "phone" : "desktop"
  const check = (ok: boolean, text: string) => {
    step()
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
  const laidOut = () =>
    page.evaluate(
      () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    )
  const at = async (words: string) => {
    await laidOut()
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

  await page.waitForFunction((text) => document.activeElement?.matches(text), TEXT)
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
  await page.keyboard.press(LINE_END)
  await page.keyboard.press("Enter")
  await page.keyboard.type("two lines")
  await expectText("two lines", "a line to select")
  await page.keyboard.press(LINE_START)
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

  if (phone) await foldedTools(page, press, item, at, expectText, check, shot)
  const tool = async (name: string) => {
    if (phone) await press("More")
    await (phone ? item(name) : press(name))
  }
  await tool("Find in document")
  await page.getByRole("searchbox", { name: "Find in document" }).fill("on a")
  await page.locator("[data-rich-find] output").getByText("1 of 3").waitFor()
  await page.keyboard.press("Enter")
  await page.locator("[data-rich-find] output").getByText("2 of 3").waitFor()
  await shot("find")
  await page.keyboard.press("Escape")
  check((await page.evaluate(() => getSelection()?.toString())) === "on a", "closing find did not select the match")

  const title = safari ? "Release plan" : "Release plan 2"
  await tool("Outline")
  if (phone) await page.getByRole("menuitem", { name: title, exact: true }).waitFor()
  else await page.getByRole("navigation", { name: "Outline" }).waitFor()
  await shot("outline")
  if (phone) {
    await item(title)
    await page.waitForTimeout(400)
    check(await page.evaluate((text) => document.activeElement?.matches(text) === true, TEXT), "a heading from More took the focus out of the text")
  } else {
    await press("Outline")
    await page.getByRole("navigation", { name: "Outline" }).waitFor({ state: "detached" })
    await outline(page, mod, at, press, check)
  }
  await escapes(page, phone, at, tool, check)

  await page.locator(`${TEXT} pre`).first().scrollIntoViewIfNeeded()
  check((await page.locator(`${TEXT} pre [class*=syntax]`).count()) > 3, "code is not coloured")
  await shot("code")

  await page.getByRole("button", { name: "Markdown", exact: true }).click()
  await page.locator(".cm-editor").waitFor()
  await page.getByRole("button", { name: "Formatted" }).click()
  await page.locator(TEXT).waitFor()
  const small = await page.evaluate(() => {
    const bar = document.querySelector("[data-rich-editor] [role=toolbar]") as HTMLElement
    return [...bar.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().height < 44).length
  })
  if (phone) check(small === 0, `${small} toolbar buttons are too small to tap`)
  check(errors.length === 0, `page errors: ${errors.join("; ")}`)
  await context.close()
}

async function scene(phone: boolean): Promise<string> {
  if (!now) return ""
  if (shots) await now.screenshot({ path: `${shots}/failed-${phone ? "phone" : "desktop"}.png` })
  return now.evaluate((text) => {
    const { activeElement: el } = document
    const sel = getSelection()
    return JSON.stringify(
      {
        focus: el && `${el.tagName} ${el.getAttribute("aria-label") ?? el.className}`,
        focused: document.hasFocus(),
        selection: sel && [sel.anchorNode?.nodeName, sel.anchorNode?.textContent, sel.anchorOffset, sel.isCollapsed],
        shown: document.querySelector(text)?.innerHTML,
        saved: (window as unknown as Held).richDoc.text(),
      },
      null,
      1,
    )
  }, TEXT)
}

const browser = await (safari ? webkit : chromium).launch()
try {
  for (const phone of [false, true])
    await walk(browser, phone).catch(async (err) =>
      failures.push(`${phone ? "phone" : "desktop"}: ${String(err)}\n${await scene(phone).catch(String)}`),
    )
} finally {
  await browser.close()
  site.close()
}
if (failures.length) {
  console.error(failures.join("\n"))
  process.exit(1)
}
console.log("rich editor: every step passed at 1280 and 390")

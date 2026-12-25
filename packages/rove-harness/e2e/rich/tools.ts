import type { Page } from "@playwright/test"
import { type At, type Check, type ExpectText, LINE_END, TEXT } from "./page.ts"

export async function outline(page: Page, mod: string, at: At, press: At, check: Check) {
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

export async function escapes(page: Page, phone: boolean, at: At, press: At, check: Check) {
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
  await page.keyboard.press(LINE_END)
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

const pick = (page: Page, word: string) =>
  page.evaluate(
    ([root, word]) => {
      const dom = document.querySelector(root as string) as HTMLElement
      const walker = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        const at = node.data.indexOf(word as string)
        if (at < 0) continue
        node.parentElement?.scrollIntoView({ block: "center" })
        dom.focus()
        getSelection()?.setBaseAndExtent(node, at, node, at + (word as string).length)
        return
      }
    },
    [TEXT, word],
  )

export async function foldedTools(
  page: Page,
  press: At,
  item: At,
  at: At,
  expectText: ExpectText,
  check: Check,
  shot: At,
) {
  const bar = page.locator("[data-rich-editor] [role=toolbar]")
  await at("Release plan")
  const hidden = await bar.evaluate((el) => {
    const { left, right } = el.getBoundingClientRect()
    const out = [...el.querySelectorAll("button")].filter((one) => {
      const box = one.getBoundingClientRect()
      return box.left < left || box.right > right
    })
    return [el.scrollWidth - el.clientWidth, ...out.map((one) => one.getAttribute("aria-label"))]
  })
  check(hidden.join() === "0", `the phone toolbar has something off screen: ${hidden}`)
  await at("green gate")
  await page.keyboard.type(" undoable")
  await expectText("green gate undoable", "typing before Undo")
  await press("Undo")
  await expectText("green gate!", "Undo on the phone toolbar")
  await press("Redo")
  await expectText("green gate undoable", "Redo on the phone toolbar")
  await press("Undo")
  await at("Added by an agent")
  await press("More")
  await shot("more")
  await item("Numbered list")
  await expectText("1. Added by an agent.", "a numbered list from More")
  await press("Undo")
  await page.evaluate((text) => {
    const held = window as unknown as { left: number }
    held.left = 0
    document.querySelector(text)?.addEventListener("focusout", () => held.left++)
  }, TEXT)
  const left = () => page.evaluate(() => (window as unknown as { left: number }).left)
  const picked = () => page.evaluate(() => getSelection()?.toString())
  for (const [name, mark] of [
    ["Italic", "*"],
    ["Strikethrough", "~~"],
    ["Inline code", "`"],
  ] as const) {
    await pick(page, "merges")
    await press("More")
    await item(name)
    await expectText(`Nothing ${mark}merges${mark} without`, `${name} from More on the picked word`)
    check((await picked()) === "merges", `${name} from More dropped the selection`)
    await press("Undo")
    await expectText("Nothing merges without", `taking ${name} back`)
  }
  check((await left()) === 0, "a tool from More took the focus away, so the keyboard would close")
  await pick(page, "merges")
  await press("More")
  await item("Link")
  const address = page.locator(".dialog input")
  await address.fill("https://a.b/merges")
  check(await address.evaluate((el) => el === document.activeElement), "the link address is not focused")
  await page.keyboard.press("Enter")
  await expectText("Nothing [merges](https://a.b/merges) without", "a link from More on the picked word")
  await page.waitForFunction((text) => document.activeElement?.matches(text), TEXT)
  check((await picked()) === "merges", "the link dialog dropped the selection")
  await press("Undo")
}

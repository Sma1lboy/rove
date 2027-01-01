import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { attempt, panel, quick } from "./combined/open.ts"
import { end, has, words } from "./cross/page.ts"
import { PHONE, WIDE, check, editor, home, shoot, toFiles, until, visit, walk } from "./docs/stand.ts"
import { worktree } from "./tour/seed.ts"

const LONG_LINE = `  box{display:flex;justify-content:space-between;align-items:baseline;margin-inline-start:12px;letter-spacing:.02em;color:var(--first-quiet-colour)}`
const CODE = `export function first(one: number) {\n  const inner = one + 1\n  return inner\n}\n\nconst pair = [1, 2]\nconst other = [1, 2]\n`
const SIZE = 5_000_000
const MINIFIED = `var a=[${"1,".repeat(10_000)}0];function f(b){return b&&b.c||{d:"e"}}`
const LARGE: Readonly<Record<string, string>> = {
  "minified.js": `${Array.from({ length: Math.ceil(SIZE / MINIFIED.length) }, () => MINIFIED).join("\n")}\n`,
  "one-line.js": `var a=[${"1234567,".repeat(SIZE / 8)}0]`,
  "styles.css": `${Array.from({ length: Math.ceil(SIZE / LONG_LINE.length) }, () => LONG_LINE).join("\n")}\n`,
}
const MOST_STUCK_MS = 500

const code = (page: Page) => editor(page).first()
const line = (page: Page, text: string) => panel(page).locator(".cm-line", { hasText: text }).filter({ visible: true }).first()
const bubble = (page: Page) => page.locator(".cm-tooltip [role=toolbar]").filter({ visible: true })
const placeOf = (page: Page, text: string) =>
  line(page, text).evaluate((el, text) => {
    const from = (el.textContent ?? "").indexOf(text)
    if (from < 0) return null
    const range = document.createRange()
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let past = 0
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const long = node.textContent?.length ?? 0
      if (from >= past && from < past + long) range.setStart(node, from - past)
      if (from + text.length > past && from + text.length <= past + long) range.setEnd(node, from + text.length - past)
      past += long
    }
    const { left, right, top, height } = range.getBoundingClientRect()
    return { left, right, y: top + height / 2 }
  }, text)
const pick = async (page: Page, text: string) => {
  let at = await placeOf(page, text)
  await until(async () => {
    const before = JSON.stringify(at)
    await page.waitForTimeout(600)
    at = await placeOf(page, text)
    return JSON.stringify(at) === before
  })
  if (!at) throw new Error(`no ${text} on screen`)
  await page.mouse.move(at.left + 1, at.y)
  await page.mouse.down()
  await page.mouse.move(at.right - 1, at.y, { steps: 5 })
  await page.mouse.up()
}

const working = async (context: BrowserContext, task: string) => {
  const dir = await worktree(home, task)
  const disk = (name: string) => readFile(join(dir, name), "utf8")
  await writeFile(join(dir, "tool.ts"), CODE)
  await writeFile(join(dir, "look.css"), `.a{\n${LONG_LINE}\n}\n`)
  const page = await visit(context, task, false, false)
  await toFiles(page)

  await attempt(page, "choosing text", async () => {
    await quick(page, false, "tool.ts")
    await code(page).waitFor()
    const first = await line(page, "export function first").boundingBox()
    const head = await panel(page).locator("[data-doc-top] button").first().boundingBox()
    check("the first line starts below the head", !!first && !!head && first.y >= head.y + head.height, { first, head })
    await pick(page, "inner")
    await bubble(page).waitFor()
    check("chosen text has Comment and Quote beside it", (await bubble(page).innerText()).replace(/\s+/g, " ").trim() === "Comment Quote", await bubble(page).innerText())
    check("and no second Quote floats over it", (await page.locator("[data-quote-selection][data-open='true']").count()) === 0)
    await shoot(page, "code-bubble")
    await bubble(page).getByText("Quote").click()
    const box = page.locator("[data-composer] textarea").filter({ visible: true }).first()
    check("Quote puts the file, its line and the words in the message box", await until(async () => /tool\.ts:2\b[\s\S]*inner/.test(await box.inputValue())), await box.inputValue())
  })

  await attempt(page, "a comment", async () => {
    await pick(page, "inner")
    await bubble(page).getByText("Comment").click()
    const form = panel(page).locator("[data-doc-note-form] textarea")
    await form.waitFor()
    check("the bar over the words goes once it is pressed", await until(async () => (await bubble(page).count()) === 0))
    await page.keyboard.type("name this better")
    await panel(page).getByRole("button", { name: "Add note", exact: true }).click()
    await panel(page).locator("[data-doc-notes]").getByRole("button", { name: /^1 note/ }).waitFor()
    check("the commented words are marked", await until(async () => (await panel(page).locator(".cm-passage").first().innerText()) === "inner"))
    await code(page).click({ position: { x: 60, y: 60 } })
    await page.keyboard.press("ControlOrMeta+Home")
    await page.keyboard.type("// above\n")
    check("the mark moves with its words", await until(async () => (await panel(page).locator(".cm-line", { has: page.locator(".cm-passage") }).innerText()).includes("const inner")))
    await shoot(page, "code-note")
    check("typing above it is saved", await until(async () => (await disk("tool.ts")) === `// above\n${CODE}`), await disk("tool.ts"))
  })

  await attempt(page, "finding", async () => {
    await code(page).click({ position: { x: 60, y: 60 } })
    const top = async () => (await line(page, "// above").boundingBox())?.y
    const before = await top()
    await page.keyboard.press("ControlOrMeta+f")
    const find = page.locator("[data-source-find]").filter({ visible: true })
    await find.waitFor()
    check("the find box floats: the code does not move", before !== undefined && (await top()) === before, [before, await top()])
    check("replace is folded away", (await find.locator("input[name='replace']").filter({ visible: true }).count()) === 0)
    await find.getByRole("button", { name: "Replace", exact: true }).first().click()
    check("and opens", await until(async () => (await find.locator("input[name='replace']").filter({ visible: true }).count()) === 1))
    await shoot(page, "code-find")
    await page.keyboard.press("Escape")
    await find.waitFor({ state: "detached" })
  })

  await attempt(page, "folding", async () => {
    const mark = panel(page).locator(".cm-foldGutter .cm-gutterElement", { hasText: "⌄" }).first()
    await mark.hover()
    await mark.click()
    check("a function folds from the gutter", await until(async () => !(await code(page).innerText()).includes("const inner")))
    await end(page)
    await page.keyboard.type("// after\n")
    check("what is folded away is saved whole", await until(async () => (await disk("tool.ts")) === `// above\n${CODE}// after\n`), await disk("tool.ts"))
    await quick(page, false, "tool.ts:3")
    check("a line inside it opens it", await until(async () => (await code(page).innerText()).includes("const inner")), await code(page).innerText())
  })

  await attempt(page, "its place", async () => {
    await writeFile(join(dir, "far.ts"), `function folded() {\n${"  body()\n".repeat(300)}}\n${Array.from({ length: 400 }, (_, n) => `after${n}()`).join("\n")}\n`)
    await quick(page, false, "far.ts")
    await line(page, "function folded").waitFor()
    const mark = panel(page).locator(".cm-foldGutter .cm-gutterElement", { hasText: "⌄" }).first()
    await mark.hover()
    await mark.click()
    await line(page, "after0()").waitFor()
    const scroller = panel(page).locator(".cm-scroller").filter({ visible: true })
    const first = () =>
      scroller.evaluate((el) => {
        const { top } = el.getBoundingClientRect()
        return [...el.querySelectorAll(".cm-line")].find((one) => one.getBoundingClientRect().bottom > top + 1)?.textContent ?? ""
      })
    await scroller.evaluate((el) => el.scrollTo(0, 4000))
    await page.waitForTimeout(500)
    const before = await first()
    await page.reload()
    await code(page).waitFor()
    const back = await until(async () => (await first()) === before)
    await page.waitForTimeout(700)
    check("a file with a folded part comes back at the same line after a reload", /^after\d+/.test(before) && back && (await first()) === before, [before, await first()])
    await quick(page, false, "tool.ts")
    await line(page, "const pair").waitFor()
  })

  await attempt(page, "several cursors", async () => {
    await pick(page, "[1, 2]")
    await page.keyboard.press("ControlOrMeta+d")
    await page.keyboard.type("[3]")
    const want = (text: string) => text.includes("pair = [3]") && text.includes("other = [3]")
    check("two places are typed in at once", want(await words(page)), (await words(page)).slice(-80))
    await page.keyboard.press("ControlOrMeta+z")
    check("and undone", await has(page, "pair = [1, 2]"))
  })

  await attempt(page, "a long line", async () => {
    await quick(page, false, "look.css")
    await line(page, "display:flex").waitFor()
    await page.waitForTimeout(300)
    const rows = await line(page, "display:flex").evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const lefts = new Map<number, number>()
      for (const { top, left, width } of range.getClientRects()) if (width > 1) lefts.set(Math.round(top / 8), Math.min(left, lefts.get(Math.round(top / 8)) ?? Number.POSITIVE_INFINITY))
      return [...lefts].sort(([a], [b]) => a - b).map(([, left]) => Math.round(left))
    })
    check("a wrapped line goes on further in than it starts", rows.length > 1 && rows.slice(1).every((left) => left > (rows[0] as number)), rows)
    const split = await panel(page).locator(".cm-whole").evaluateAll((all) => all.filter((el) => new Set([...el.getClientRects()].filter((one) => one.width > 1).map((one) => Math.round(one.top))).size > 1).map((el) => el.textContent))
    check("no name with a dash is cut at the end of a line", split.length === 0, split)
    const over = await panel(page).locator(".cm-scroller").filter({ visible: true }).evaluate((el) => el.scrollWidth - el.clientWidth)
    check("and nothing runs off to the side", over <= 0, over)
    await shoot(page, "code-wrapped")
  })
}

const large = async (context: BrowserContext, task: string) => {
  const dir = await worktree(home, task)
  for (const [name, text] of Object.entries(LARGE)) await writeFile(join(dir, name), text)
  const page = await visit(context, task, false, false)
  await toFiles(page)
  await page.evaluate(() => {
    const kept = window as unknown as { stuck: number }
    kept.stuck = 0
    let last = performance.now()
    const tick = () => {
      const now = performance.now()
      kept.stuck = Math.max(kept.stuck, now - last)
      last = now
      setTimeout(tick, 8)
    }
    tick()
  })
  const stuck = () =>
    page.evaluate(() => {
      const kept = window as unknown as { stuck: number }
      const most = Math.round(kept.stuck)
      kept.stuck = 0
      return most
    })
  for (const [name, text] of Object.entries(LARGE))
    await attempt(page, `5 MB ${name}`, async () => {
      const onDisk = () => readFile(join(dir, name), "utf8")
      await stuck()
      const from = Date.now()
      await quick(page, false, name)
      await until(async () => (await panel(page).locator("[data-doc-top]").innerText()).includes(name) && (await code(page).innerText()).trim().length > 20, 30_000)
      const opened = Date.now() - from
      await page.waitForTimeout(1500)
      const open = await stuck()
      await panel(page).locator(".cm-scroller").filter({ visible: true }).evaluate(async (el) => {
        for (let n = 1; n <= 20; n++) {
          el.scrollTo(0, (el.scrollHeight * n) / 20)
          await new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)))
        }
      })
      const scrolled = await stuck()
      await page.keyboard.press("Escape")
      await code(page).focus()
      await page.keyboard.press("ControlOrMeta+Home")
      await page.waitForTimeout(500)
      const top = await stuck()
      await page.keyboard.type("12345", { delay: 60 })
      const typed = await stuck()
      console.log(`  ${name}: open ${opened} ms, longest block: open ${open}, scroll ${scrolled}, back to the top ${top}, typing ${typed}`)
      check(`5 MB ${name} never holds the page for half a second`, Math.max(open, scrolled, top, typed) <= MOST_STUCK_MS, { open, scrolled, top, typed })
      check(`5 MB ${name} is saved whole`, await until(async () => (await onDisk()) === `12345${text}`, 30_000), [(await onDisk()).slice(0, 40), (await onDisk()).length - text.length, (await panel(page).innerText()).slice(0, 80)])
      await shoot(page, `code-${name}`)
    })
}

const phone = async (context: BrowserContext, task: string) => {
  const dir = await worktree(home, task)
  const disk = () => readFile(join(dir, "hand.ts"), "utf8")
  await writeFile(join(dir, "hand.ts"), CODE)
  const page = await visit(context, task, true)
  const press = (name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).last().tap()
  const typing = () => code(page).getAttribute("contenteditable")
  const number = (n: number) => panel(page).locator(".cm-lineNumbers .cm-gutterElement").getByText(String(n), { exact: true })

  await attempt(page, "phone: reading and typing", async () => {
    await quick(page, true, "hand.ts")
    await line(page, "const inner").waitFor()
    await page.waitForTimeout(600)
    check("phone: a file opens to read, and a tap brings no keyboard", (await typing()) === "false")
    const before = await line(page, "const inner").boundingBox()
    const edit = await page.locator("[data-code-tools]").getByRole("button", { name: "Edit", exact: true }).filter({ visible: true }).boundingBox()
    check("phone: Edit is where the thumb is", !!edit && edit.y > 600 && edit.x > 195 && edit.height >= 44, edit)
    await press("Edit")
    check("phone: and lets you type", await until(async () => (await typing()) === "true"))
    const after = await line(page, "const inner").boundingBox()
    check("phone: no line moves when typing starts", JSON.stringify(before) === JSON.stringify(after), { before, after })
    await end(page)
    await page.keyboard.type("// by hand\n")
    check("phone: what is typed is saved", await until(async () => (await disk()) === `${CODE}// by hand\n`), await disk())
    await shoot(page, "phone-typing")
    await press("Done")
    check("phone: Done puts the keyboard away", await until(async () => (await typing()) === "false" && (await page.evaluate(() => document.activeElement === document.body))))
  })

  await attempt(page, "phone: folding", async () => {
    await number(1).tap()
    check("phone: a tap on a line's number folds it", await until(async () => !(await code(page).innerText()).includes("const inner")))
    await number(1).tap()
    check("phone: and another opens it", await until(async () => (await code(page).innerText()).includes("const inner")))
  })

  await attempt(page, "phone: a comment", async () => {
    await line(page, "const inner").evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const chosen = document.getSelection()
      chosen?.removeAllRanges()
      chosen?.addRange(range)
    })
    await page.locator("[data-note-selection]").filter({ visible: true }).tap()
    await panel(page).locator("[data-doc-note-form] textarea").fill("say why one is added")
    await press("Add note")
    await panel(page).locator("[data-doc-notes]").getByRole("button", { name: /^1 note/ }).waitFor()
    check("phone: code is commented on while reading", await until(async () => (await panel(page).locator(".cm-passage").first().innerText()).includes("const inner")))
    const [tools, bar] = [await page.locator("[data-code-tools]").getByRole("button", { name: "Edit", exact: true }).filter({ visible: true }).boundingBox(), await panel(page).locator("[data-doc-notes]").boundingBox()]
    check("phone: and the notes do not cover Edit", !!tools && !!bar && tools.y + tools.height <= bar.y, { tools, bar })
    await shoot(page, "phone-note")
  })
}

await walk([
  ["working", WIDE, working],
  ["large", WIDE, large],
  ["phone", PHONE, phone],
])

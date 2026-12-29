import { chmod, stat, unlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Locator, Page } from "@playwright/test"
import { PHONE, WIDE, browser, check, dir, docMenu, editor, mode, onDisk, open, pick, rich, shoot, text, toFiles, toggleMarkdown, until, visit, walk } from "./docs/stand.ts"
import { toLineEnd } from "./line-end.ts"

const TEXT = "---\nowner: web\n---\n\nPlan\n====\n\nFirst words.\n\n*   one\n*   two\n\nSecond words.\n\n<!-- kept -->\n"
const bar = (page: Page) => page.locator("[data-text-conflict]").filter({ visible: true })
const readOnly = (page: Page) => page.locator("[data-pill-toast]", { hasText: "read-only" }).filter({ visible: true })

async function start(context: BrowserContext, task: string, name: string, phone = false): Promise<Page> {
  const page = await visit(context, task, phone, false)
  await open(page, name)
  await mode(page, "Edit")
  await rich(page).getByText("First words.").waitFor()
  return page
}
async function caret(page: Page, words: string): Promise<void> {
  await rich(page).getByText(words).click()
  await toLineEnd(page)
}

async function together(context: BrowserContext, A: string, B: string): Promise<void> {
  await writeFile(join(dir, "both.md"), TEXT)
  const one = await start(context, A, "both.md")
  const two = await start(await (browser as NonNullable<typeof browser>).newContext(WIDE), B, "both.md")
  await caret(two, "Second words.")
  await caret(one, "First words.")
  await one.keyboard.type(" From A.")
  await rich(two).getByText("First words. From A.").waitFor()
  check("two formatted editors: what one types shows in the other", true)
  await two.keyboard.type(" From B.")
  const both = TEXT.replace("First words.", "First words. From A.").replace("Second words.", "Second words. From B.")
  check("the other keeps its cursor, and both edits are saved", await until(async () => (await onDisk("both.md")) === both), await onDisk("both.md"))
  await rich(one).getByText("Second words. From B.").waitFor()

  await Promise.all([one.keyboard.type(" One more from A."), two.keyboard.type(" One more from B.")])
  let [now, merged, asked] = ["", false, 0]
  const settled = async () => {
    now = (await onDisk("both.md")) ?? ""
    merged = now.includes("One more from A.") && now.includes("One more from B.")
    asked = (await bar(one).count()) + (await bar(two).count())
    return merged || asked === 1
  }
  await until(settled, 20_000)
  await Bun.sleep(1000)
  await settled()
  check("typing at the same moment either keeps both or asks", merged || asked === 1, { now, asked })
  const shown = [await rich(one).innerText(), await rich(two).innerText()]
  check("and nobody loses words from their own screen", shown[0]?.includes("One more from A.") === true && shown[1]?.includes("One more from B.") === true, shown)
  await shoot(two, "rich-together-desktop")
  for (const page of [one, two]) if (await bar(page).count()) await bar(page).getByRole("button", { name: "Overwrite", exact: true }).click()
  const level = async () => (await bar(one).count()) + (await bar(two).count()) === 0 && (await rich(one).innerText()) === (await rich(two).innerText())
  check("after the choice both show the same text", await until(level))

  await toggleMarkdown(two)
  await editor(two).getByText("First words.").click()
  await two.keyboard.press("End")
  await two.keyboard.type(" **Loud** from Markdown.")
  await rich(one).locator("strong", { hasText: "Loud" }).waitFor()
  check("one person in Markdown and one formatted see the same text", true)
}

async function choice(context: BrowserContext, A: string): Promise<void> {
  await writeFile(join(dir, "choice.md"), TEXT)
  await writeFile(join(dir, "other.md"), TEXT)
  const page = await start(context, A, "choice.md")
  check("Edit starts formatted", (await rich(page).count()) === 1)
  await caret(page, "First words.")
  await page.keyboard.type(" Typed, then switched.")
  await toggleMarkdown(page)
  await editor(page).waitFor()
  check("one press goes to the Markdown source, with the words just typed", (await editor(page).innerText()).includes("Typed, then switched."), await editor(page).innerText())
  await shoot(page, "rich-source-desktop")
  await page.reload()
  await editor(page).waitFor()
  check("the choice is remembered after a reload", true)
  await open(page, "other.md")
  await mode(page, "Edit")
  await editor(page).waitFor()
  check("and for other documents", (await rich(page).count()) === 0)
  await toggleMarkdown(page)
  await rich(page).waitFor()
  check("one press goes back", true)
}

async function history(context: BrowserContext, A: string): Promise<void> {
  await writeFile(join(dir, "versions.md"), TEXT)
  const page = await start(context, A, "versions.md")
  await caret(page, "First words.")
  await page.keyboard.type(" Typed just now.")
  await mode(page, "History")
  const versions = page.locator("[data-doc-history] [data-version]").filter({ visible: true })
  await until(async () => (await versions.count()) === 2)
  check("History has the words typed just before it was opened", (await onDisk("versions.md"))?.includes("Typed just now.") === true && (await versions.count()) === 2, await versions.allInnerTexts())
  await versions.nth(1).locator("button[aria-expanded]").click()
  const restore = versions.nth(1).getByRole("button", { name: "Restore this version" })
  let was = -1
  await until(async () => {
    await page.waitForTimeout(200)
    const at = (await restore.boundingBox())?.y ?? -1
    const still = at === was && at > 0
    was = at
    return still
  })
  await restore.click()
  check("an older version comes back byte for byte", await until(async () => (await onDisk("versions.md")) === TEXT), await onDisk("versions.md"))
  await mode(page, "Edit")
  await rich(page).getByText("First words.", { exact: true }).waitFor()
  check("the formatted editor shows the restored text", !(await rich(page).innerText()).includes("Typed just now."))
}

async function keyboard(context: BrowserContext, A: string): Promise<void> {
  await writeFile(join(dir, "keyboard.md"), `# Plan\n\n${Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of the plan.`).join("\n\n")}\n`)
  const page = await visit(context, A, true, false)
  await open(page, "keyboard.md")
  await mode(page, "Edit")
  await rich(page).getByText("Line 12 of the plan.").tap()
  const caret = () => page.evaluate(() => {
    const box = (el: Element | null | undefined) => el?.getBoundingClientRect() ?? new DOMRect()
    const bar = [...document.querySelectorAll("[data-rich-editor] [role=toolbar]")].find((el) => el.getClientRects().length)
    return { line: box(getSelection()?.anchorNode?.parentElement).bottom, top: box(bar).top, bottom: box(bar).bottom, up: document.documentElement.hasAttribute("data-keyboard") }
  })
  const before = await caret()
  await page.evaluate(() => {
    const seen = visualViewport as VisualViewport
    Object.defineProperty(seen, "height", { configurable: true, get: () => 480 })
    seen.dispatchEvent(new Event("resize"))
  })
  await Bun.sleep(400)
  const after = await caret()
  check("keyboard: the line being edited started below where the keyboard comes", before.line > 480, before)
  check("keyboard: the toolbar sits on its top edge", after.up && after.bottom <= 480 && after.bottom > 460, after)
  check("keyboard: the line being edited stays above the toolbar", after.line > 0 && after.line <= after.top, after)
  await shoot(page, "rich-keyboard-phone")
  await page.locator("[data-rich-editor] [role=toolbar]").getByRole("button", { name: "More", exact: true }).tap()
  const sheet = page.getByRole("dialog", { name: "More" })
  await sheet.waitFor()
  await Bun.sleep(500)
  const box = await sheet.boundingBox()
  check("keyboard: More opens above it", box !== null && box.y >= 0 && box.y + box.height <= 481, box)
  await shoot(page, "rich-keyboard-more-phone")
}

async function removed(context: BrowserContext, A: string): Promise<void> {
  await writeFile(join(dir, "removed.md"), TEXT)
  const page = await start(context, A, "removed.md")
  await caret(page, "First words.")
  await page.keyboard.type(" On")
  await until(async () => (await onDisk("removed.md"))?.includes("First words. On") === true)
  const letters = "abcdefghijklmnopqrstuvwxyz".repeat(3)
  const typing = page.keyboard.type(letters, { delay: 70 })
  await Bun.sleep(100)
  await unlink(join(dir, "removed.md"))
  await typing
  await bar(page).waitFor()
  check("a document deleted while I type keeps every letter on screen", (await rich(page).innerText()).includes(`On${letters}`), await rich(page).innerText())
  await bar(page).getByRole("button", { name: "Save it again", exact: true }).click()
  check("and writes them back when I ask", await until(async () => (await onDisk("removed.md")) === TEXT.replace("First words.", `First words. On${letters}`)), await onDisk("removed.md"))
}

const links = (phone: boolean) => async (context: BrowserContext, A: string): Promise<void> => {
  const at = phone ? 390 : 1440
  await writeFile(join(dir, "target.md"), `# Target\n\nYou are there.\n${"\nMore.\n".repeat(60)}\nThe last word.\n`)
  await writeFile(join(dir, "links.md"), "# Links\n\nFirst words.\n\nSee [the target](target.md).\n\nSee [its end](target.md:126).\n\nSee [nothing](src/math.ts).\n\nSee [the app](http://localhost:4321/).\n")
  const from = () => start(context, A, "links.md", phone)
  const menu = async (page: Page, words: string) => {
    await rich(page).getByText(words, { exact: true }).click()
    const tools = page.locator("[data-rich-editor] [role=toolbar]").filter({ visible: true })
    if (phone) await tools.getByRole("button", { name: "More", exact: true }).tap()
    else await tools.getByRole("button", { name: "Insert", exact: true }).click()
    await page.getByRole("menuitemradio", { name: "Link", exact: true }).or(page.getByRole("menuitem", { name: "Link", exact: true })).click()
    await page.getByRole("menuitem", { name: "Remove link", exact: true }).waitFor()
    return page.getByRole("menuitem", { name: "Open link", exact: true })
  }
  const target = (page: Page) => page.locator("[data-doc='target.md']").filter({ visible: true })
  const page = await from()
  await (await menu(page, "the target")).click()
  await target(page).getByText("You are there.").waitFor()
  check(`${at}: a link to another document opens it from the formatted editor`, true)
  await page.close()
  const second = await from()
  if (phone) await (await menu(second, "its end")).click()
  else await rich(second).getByText("its end", { exact: true }).click({ modifiers: ["ControlOrMeta"] })
  await target(second).waitFor()
  const scrolled = () => target(second).evaluate((el) => Math.max(...[...el.querySelectorAll("*")].map((one) => one.scrollTop)))
  check(`${at}: and at the line in the link`, await until(async () => (await scrolled()) > 300, 5000), await scrolled())
  await second.close()
  const third = await from()
  check(`${at}: a link that leads nowhere offers no way to open it`, (await (await menu(third, "nothing")).count()) === 0)
  await third.close()
  const fourth = await from()
  let outside = 0
  context.on("page", () => outside++)
  await (await menu(fourth, "the app")).click()
  const inside = fourth.locator("section[data-kind='browser'] input").filter({ visible: true })
  check(`${at}: a page on this machine opens in Rove's own browser`, (await until(async () => (await inside.evaluateAll((all) => all.map((el) => (el as HTMLInputElement).value))).some((one) => one.includes("4321")), 5000)) && outside === 0, outside)
}

async function states(context: BrowserContext, A: string, phone = false): Promise<void> {
  const where = phone ? "phone" : "desktop"
  const names = { locked: `locked-${where}.md`, kept: `kept-${where}.md`, seen: `seen-${where}.md` }
  const copy = `/docs/kept-${where}.rove-1a2b3c4d.md`
  let heldReads: (() => void)[] | null = null
  let saves = 0
  await context.routeWebSocket(/\/ws/, (ws) => {
    const server = ws.connectToServer()
    const writes = new Set<unknown>()
    ws.onMessage((raw) => {
      const sent = typeof raw === "string" ? JSON.parse(raw) : null
      if (heldReads && sent?.op === "doc.read") return void heldReads.push(() => server.send(raw))
      if (sent?.op === "doc.write") {
        writes.add(sent.id)
        saves++
      }
      server.send(raw)
      if (heldReads && sent?.op === "doc.write") {
        for (const send of heldReads) send()
        heldReads = null
      }
    })
    server.onMessage((raw) => {
      const got = typeof raw === "string" && raw.startsWith("{") ? JSON.parse(raw) : null
      if (got && writes.delete(got.id) && got.result?.conflict) ws.send(JSON.stringify({ ...got, result: { ...got.result, kept: copy } }))
      else ws.send(raw)
    })
  })
  for (const name of Object.values(names)) await writeFile(join(dir, name), TEXT)
  const page = await start(context, A, names.locked, phone)
  const typed = (words: string, text = TEXT) => text.replace("First words.", `First words.${words}`)

  await chmod(join(dir, names.locked), 0o444)
  await caret(page, "First words.")
  await page.keyboard.type(" Mine.")
  await readOnly(page).first().waitFor()
  await shoot(page, `rich-locked-${where}`)
  await page.keyboard.type(" More.")
  check(`${where}: a read-only document of yours is saved with every typed word`, await until(async () => (await onDisk(names.locked)) === typed(" Mine. More.")), await onDisk(names.locked))
  check(`${where}: it stays read-only`, ((await stat(join(dir, names.locked))).mode & 0o222) === 0)
  await Bun.sleep(1000)
  check(`${where}: and says so once`, (await readOnly(page).count()) <= 1, await readOnly(page).allInnerTexts())
  await chmod(join(dir, names.locked), 0o644)

  const again = async (name: string) => {
    await page.evaluate(() => sessionStorage.removeItem("rove.web.phoneChat"))
    await page.goto(page.url())
    if (phone) {
      await pick(page, A, true)
      await toFiles(page)
    }
    await open(page, name)
    await mode(page, "Edit")
    await caret(page, "First words.")
  }
  await again(names.kept)
  heldReads = []
  await page.keyboard.type(" Mine.")
  await writeFile(join(dir, names.kept), typed(" Theirs."))
  await bar(page).waitFor()
  check(`${where}: a conflict names the copy kept beside the document`, await until(async () => (await bar(page).innerText()).includes(copy)), await bar(page).innerText())
  await caret(page, "First words. Mine.")
  await page.keyboard.type(" Still typing.")
  await Bun.sleep(3000)
  check(`${where}: typing on during the conflict never writes over theirs`, (await onDisk(names.kept)) === typed(" Theirs."), await onDisk(names.kept))
  check(`${where}: my words stay on screen during the conflict`, (await rich(page).innerText()).includes("First words. Mine. Still typing."), await rich(page).innerText())
  await shoot(page, `rich-kept-${where}`)
  await bar(page).getByRole("button", { name: "Reload from disk", exact: true }).click()
  await rich(page).getByText("First words. Theirs.").waitFor()
  await page.getByRole("button").getByText("Undo", { exact: true }).click()
  await rich(page).getByText("First words. Mine. Still typing.").waitFor()
  check(`${where}: Reload shows theirs and Undo brings mine back`, true)
  await bar(page).getByRole("button", { name: "Overwrite", exact: true }).click()
  check(`${where}: Overwrite saves mine`, await until(async () => (await onDisk(names.kept)) === typed(" Mine. Still typing.")), await onDisk(names.kept))

  await again(names.seen)
  saves = 0
  let mine = " Mine"
  await page.keyboard.type(mine)
  await writeFile(join(dir, names.seen), typed(" Theirs."))
  for (const end = Date.now() + 15_000; Date.now() < end && !(await bar(page).isVisible()); mine += "!") {
    await page.keyboard.type("!")
    await Bun.sleep(150)
  }
  await bar(page).waitFor()
  const noticed = await bar(page).innerText()
  check(`${where}: a change the page sees before it saves is a conflict, and no copy is named`, saves === 0 && !noticed.includes(".rove-"), { saves, noticed })
  await bar(page).getByRole("button", { name: "Keep my edits", exact: true }).click()
  await bar(page).waitFor({ state: "detached" })
  await Bun.sleep(3000)
  check(`${where}: Keep my edits leaves theirs in the file until the next edit`, (await onDisk(names.seen)) === typed(" Theirs."), await onDisk(names.seen))
  check(`${where}: and mine on screen`, (await rich(page).innerText()).includes(`First words.${mine}`), await rich(page).innerText())
  await caret(page, `First words.${mine}`)
  await page.keyboard.type(" Kept.")
  const kept = typed(`${mine} Kept.`)
  check(`${where}: the next edit saves all of mine`, await until(async () => (await onDisk(names.seen)) === kept), { want: kept, got: await onDisk(names.seen) })
  await mode(page, "History")
  const theirs = page.locator("[data-doc-history] [data-version]").filter({ visible: true }).nth(1)
  await theirs.locator("button[aria-expanded]").click()
  await theirs.getByText("First words. Theirs.").first().waitFor()
  await Bun.sleep(500)
  await shoot(page, `rich-seen-${where}`)
  await theirs.getByRole("button", { name: "Restore this version" }).click()
  check(`${where}: History gives theirs back`, await until(async () => (await onDisk(names.seen)) === typed(" Theirs.")), await onDisk(names.seen))
  await page.getByRole("button").getByText("Undo", { exact: true }).click()
  check(`${where}: and Undo gives mine back`, await until(async () => (await onDisk(names.seen)) === kept), await onDisk(names.seen))
}

async function phone(context: BrowserContext, A: string): Promise<void> {
  await writeFile(join(dir, "phone.md"), TEXT)
  const page = await start(context, A, "phone.md", true)
  await caret(page, "Second words.")
  await page.keyboard.type(" From the phone.")
  const typed = TEXT.replace("Second words.", "Second words. From the phone.")
  check("phone: only the typed words change in the file", await until(async () => (await onDisk("phone.md")) === typed), await onDisk("phone.md"))
  const tools = page.locator("[data-rich-editor] [role=toolbar]").filter({ visible: true })
  await rich(page).getByText("Plan", { exact: true }).tap()
  const style = tools.getByRole("button", { name: "Heading 1", exact: true })
  await style.waitFor()
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await Bun.sleep(400)
    await shoot(page, `rich-tools-${width}`)
    const cut = await tools.evaluate((bar) => {
      const boxes = [...bar.querySelectorAll("button")].map((el) => ({ left: el.getBoundingClientRect().left, right: Math.max(el.getBoundingClientRect().right, ...[...el.children].map((one) => one.getBoundingClientRect().right)) }))
      return boxes.filter(({ left, right }, i) => left < 0 || right > (boxes[i + 1]?.left ?? innerWidth) + 1).length
    })
    check(`phone: every tool is on screen, none over another, at ${width} px`, cut === 0, cut)
    const name = await style.locator("span").first().evaluate((el) => ({ text: el.textContent, cut: el.scrollWidth > el.clientWidth }))
    check(`phone: the heading level is readable at ${width} px`, name.text === "H1" && !name.cut, name)
    const sizes = await tools.getByRole("button").evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map(({ width, height }) => [Math.round(width), Math.round(height)]))
    check(`phone: tools are 44 px tall${width === 390 ? " and wide" : ""} at ${width} px`, sizes.every(([w = 0, h = 0], i) => h >= 44 && (i === 0 || w >= (width === 390 ? 44 : 36))), sizes)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await tools.getByRole("button", { name: "Undo", exact: true }).tap()
  check("phone: Undo is one tap away", await until(async () => (await onDisk("phone.md")) === TEXT), await onDisk("phone.md"))
  await tools.getByRole("button", { name: "Redo", exact: true }).tap()
  check("phone: and so is Redo", await until(async () => (await onDisk("phone.md")) === typed), await onDisk("phone.md"))
  await toggleMarkdown(page)
  await editor(page).waitFor()
  await Bun.sleep(400)
  const source = page.locator("[data-doc='phone.md'] [role=toolbar]").filter({ visible: true })
  const press = (name: string) => source.getByRole("button", { name, exact: true }).tap()
  const boxes = await source.getByRole("button").evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map(({ top, width, height }) => [Math.round(top), Math.round(width), Math.round(height)]))
  check("phone: Markdown has undo, redo and find, 44 px and near the thumb", boxes.length === 3 && boxes.every(([top = 0, w = 0, h = 0]) => top > 500 && w >= 44 && h >= 44), boxes)
  await editor(page).getByText("First words.").tap()
  await page.keyboard.press("End")
  await page.keyboard.type(" In Markdown.")
  const more = typed.replace("First words.", "First words. In Markdown.")
  check("phone: words typed in Markdown are saved", await until(async () => (await onDisk("phone.md")) === more), await onDisk("phone.md"))
  await shoot(page, "rich-source-phone")
  await press("Undo")
  check("phone: Undo takes them back in Markdown", await until(async () => (await onDisk("phone.md")) === typed), await onDisk("phone.md"))
  await press("Redo")
  check("phone: Redo brings them again", await until(async () => (await onDisk("phone.md")) === more), await onDisk("phone.md"))
  await press("Find and replace")
  const find = page.locator("[data-source-find]").filter({ visible: true })
  await find.locator("input[name='search']").fill("words")
  check("phone: Find counts the matches in Markdown", await until(async () => (await find.locator("output").innerText()).endsWith(" of 2")), await find.locator("output").innerText())
  await shoot(page, "rich-source-find-phone")
  await find.locator("input[name='search']").press("Escape")
  await find.waitFor({ state: "detached" })
  await toggleMarkdown(page)
  await rich(page).getByText("From the phone.").waitFor()
  check("phone: one press to Markdown and one back", true)
}

const FENCE = "`".repeat(3)
const BLOCKS = `# Plan\n\nFirst words.\n\n- one\n- two\n\n- [x] done\n- [ ] not done\n\n${FENCE}ts\nconst wide = "${"x".repeat(300)}needle"\n${FENCE}\n\n## Next\n\nSecond words.\n`
const level = (phone: boolean) => async (context: BrowserContext, A: string) => {
  const at = phone ? 390 : 1440
  await writeFile(join(dir, "level.md"), BLOCKS)
  const page = await visit(context, A, phone, false)
  await open(page, "level.md")
  const places = (root: Locator) =>
    root.evaluate((el) =>
      ["Plan", "First words.", "one", "two", "done", "not done", "Next", "Second words."].map((words) => {
        const row = [...el.querySelectorAll("h1,h2,h3,p,li")].findLast((one) => one.textContent?.trim() === words)
        const range = document.createRange()
        if (row) range.selectNodeContents(row)
        const at = range.getClientRects()[range.getClientRects().length - 1]
        return row && at ? [Math.round(at.left), Math.round(at.top)] : null
      }),
    )
  await text(page).getByText("Second words.").waitFor()
  await text(page).evaluate((el) => Promise.all((el.closest("[data-block-body]") ?? el).getAnimations().map((one) => one.finished.catch(() => null))))
  const read = await places(text(page))
  const ticks = await text(page).locator("li [role=img] svg").evaluateAll((all) =>
    all.map((svg) => {
      const { color } = getComputedStyle(svg)
      const box = getComputedStyle(svg.parentElement as Element).backgroundColor
      return color !== box && !/^rgba\(.*, 0\)$|\/ 0\)$/.test(color)
    }),
  )
  check(`${at}: View draws a tick in the done box and none in the other`, ticks.join() === "true,false", ticks)
  const code = text(page).locator("[data-paper-code]")
  check(`${at}: View names the language of a code block, colours it and offers Copy`, (await code.getByText("ts", { exact: true }).count()) === 1 && (await code.getByRole("button", { name: "Copy", exact: true }).count()) === 1 && (await until(async () => (await code.locator("[class*=syntax]").count()) > 0)))
  await mode(page, "Edit")
  await rich(page).getByText("Second words.").waitFor()
  const edit = await places(rich(page))
  const same = read.every((was, i) => was?.every((n, axis) => Math.abs(n - (edit[i]?.[axis] ?? Number.NaN)) <= 1))
  check(`${at}: going from View to Edit leaves every line where it was`, same, { read, edit })

  if (phone) {
    await rich(page).getByText("First words.").tap()
    await page.locator("[data-rich-editor] [role=toolbar]").getByRole("button", { name: "More", exact: true }).tap()
    await page.getByRole("menuitemradio", { name: "Find in document" }).or(page.getByRole("menuitem", { name: "Find in document" })).tap()
  } else await docMenu(page, "Find in document")
  const bar = page.locator("[data-rich-find]").filter({ visible: true })
  const view = () =>
    page.evaluate(() => {
      const shown = (sel: string) => [...document.querySelectorAll(sel)].find((el) => el.getClientRects().length)
      const box = shown("[data-rich-editor] .ProseMirror")
      const code = shown("[data-rich-editor] .ProseMirror pre")
      const hit = shown("[data-rich-editor] .ProseMirror [class*=outline-ring]:not([class*=focus])")?.getBoundingClientRect()
      const frame = code?.getBoundingClientRect()
      let outside = 0
      for (let el = box?.parentElement?.parentElement; el; el = el.parentElement) outside += el.scrollTop
      return {
        outside,
        bar: Math.round(shown("[data-rich-find]")?.getBoundingClientRect().bottom ?? Number.NaN),
        title: Math.round(box?.querySelector("h1")?.getBoundingClientRect().top ?? Number.NaN),
        hit: hit && frame ? [hit.left - frame.left, frame.right - hit.right].map(Math.round) : null,
      }
    })
  await bar.waitFor()
  const opened = await view()
  check(`${at}: Find opens above the title, not over it`, opened.title >= opened.bar && opened.outside === 0, opened)
  await bar.getByRole("searchbox").fill("First")
  await bar.locator("output").getByText("1 of 1").waitFor()
  const near = await view()
  check(`${at}: a match already in sight moves nothing`, near.title === opened.title && near.outside === 0, { opened, near })
  await bar.getByRole("searchbox").fill("needle")
  await bar.locator("output").getByText("1 of 1").waitFor()
  const far = await view()
  check(`${at}: a match far along a code line comes into view`, far.outside === 0 && far.hit !== null && far.hit.every((room) => room >= 0), far)
  await shoot(page, `rich-find-${phone ? "phone" : "desktop"}`)
}

await walk([
  ["together", WIDE, together],
  ["choice", WIDE, choice],
  ["history", WIDE, history],
  ["phone", PHONE, phone],
  ["keyboard", PHONE, keyboard],
  ["removed", WIDE, removed],
  ["links", WIDE, links(false)],
  ["links-phone", PHONE, links(true)],
  ["level", WIDE, level(false)],
  ["level-phone", PHONE, level(true)],
  ["states", WIDE, (context, A) => states(context, A)],
  ["states-phone", PHONE, (context, A) => states(context, A, true)],
])

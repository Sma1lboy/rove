import { type Page, chromium, webkit } from "@playwright/test"
import { type Held, TEXT, saved, settleTo } from "./rich/page.ts"
import { pick as select } from "./rich/tools.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const DOC = [
  "# Plan",
  "First   paragraph, *kept* as written.",
  "Second paragraph.",
  "* one\n* two\n  - inner\n* three",
  "| Name | Age |\n|:--|--:|\n| Ana |  7 |",
  "```ts\nconst a = 1\n```",
  "Last paragraph.",
  "",
].join("\n\n").replace(/\n+$/, "\n")
const [TITLE, FIRST, SECOND, LIST, TABLE, CODE, LAST] = DOC.trimEnd().split("\n\n") as string[]
const doc = (...parts: (string | undefined)[]) => `${parts.join("\n\n")}\n`

const safari = process.env.ROVE_WALK_BROWSER === "webkit"
const shots = process.env.ROVE_RICH_EDITOR_SHOTS
const site = await openWebSite(process.env.ROVE_RICH_EDITOR_URL)
const browser = await (safari ? webkit : chromium).launch()
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}

async function walk(width: number) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: "dark" })
  page.setDefaultTimeout(8000)
  const errors: string[] = []
  page.on("pageerror", (err) => errors.push(String(err)))
  await page.goto(`${site.origin}/gallery.html?bots&paper`)
  await page.locator(TEXT).waitFor({ timeout: 60_000 })
  const change = (text: string) => page.evaluate((text) => (window as unknown as Held).richDoc.change(() => text), text)
  const reset = async () => {
    await change(DOC)
    await page.locator(TEXT).getByText("kept", { exact: true }).waitFor()
  }
  const is = async (what: string, want: string) => {
    const ok = await settleTo(page, want)
    check(`${width}: ${what}`, ok, ok ? "" : { want, got: await saved(page) })
  }
  const grip = page.locator("[data-block-handle]")
  const box = async (words: string) => {
    const one = page.locator(`${TEXT} :is(h1, p, th, code)`, { hasText: words }).last()
    await one.scrollIntoViewIfNeeded()
    const found = await one.boundingBox()
    if (!found) throw new Error(`no box for ${words}`)
    return found
  }
  const hold = async (words: string) => {
    const { x, y, height } = await box(words)
    await page.mouse.move(x + 20, y + height / 2)
    await page.mouse.move(x + 24, y + height / 2)
    await grip.waitFor()
    const at = await grip.boundingBox()
    if (!at) throw new Error(`no handle beside ${words}`)
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
    return at
  }
  const lift = async (words: string, onto: string, edge: "top" | "bottom") => {
    await hold(words)
    await page.mouse.down()
    const { x, y, height } = await box(onto)
    await page.mouse.move(x + 10, y + (edge === "top" ? 1 : height - 1), { steps: 8 })
    await page.locator("[data-drop-line]").waitFor()
  }
  const drag = async (words: string, onto: string, edge: "top" | "bottom") => {
    await lift(words, onto, edge)
    await page.mouse.up()
  }
  const undo = () => page.keyboard.press("ControlOrMeta+z")
  const pick = async (words: string, ...names: string[]) => {
    await hold(words)
    await page.mouse.down()
    await page.mouse.up()
    for (const name of names) await page.getByRole("menuitem", { name, exact: true }).or(page.getByRole("menuitemradio", { name, exact: true })).first().click()
  }
  const shot = (name: string) => shots && page.screenshot({ path: `${shots}/blocks-${width}-${name}.png` })

  await reset()
  const at = await hold("Second paragraph")
  const text = await box("Second paragraph")
  check(`${width}: the handle is beside the text, not on it`, at.x >= 0 && at.x + at.width <= text.x, { at, text })
  await shot("handle")

  await drag("Second paragraph", "First", "top")
  await is("a dragged paragraph lands above the one it was dropped on, and the rest keeps its bytes", doc(TITLE, SECOND, FIRST, LIST, TABLE, CODE, LAST))
  await undo()
  await is("undo brings the original bytes back", DOC)

  await lift("Last paragraph", "Second", "bottom")
  await shot("dragging")
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await is("Escape during a drag moves nothing", DOC)
  check(`${width}: and opens no menu`, (await page.locator("[role=menu]").count()) === 0)

  await lift("Last paragraph", "Second", "top")
  await change(DOC.replace("*kept*", "*kept, says an agent,*"))
  await page.locator(TEXT).getByText("says an agent").waitFor()
  await page.mouse.up()
  const agent = FIRST?.replace("*kept*", "*kept, says an agent,*")
  await is("a change that arrives during a drag is kept", doc(TITLE, agent, LAST, SECOND, LIST, TABLE, CODE))
  await undo()
  await is("and undo takes back the move alone", doc(TITLE, agent, SECOND, LIST, TABLE, CODE, LAST))

  await reset()
  await drag("three", "one", "top")
  await is("a list item moves inside its list", doc(TITLE, FIRST, SECOND, "* three\n* one\n* two\n  - inner", TABLE, CODE, LAST))
  await undo()
  await is("and back", DOC)
  await drag("two", "three", "bottom")
  await is("an item takes its nested list along", doc(TITLE, FIRST, SECOND, "* one\n* three\n* two\n  - inner", TABLE, CODE, LAST))
  await undo()

  await is("undone", DOC)
  await drag("Name", "Second", "top")
  await is("a table moves whole, as written", doc(TITLE, FIRST, TABLE, SECOND, LIST, CODE, LAST))
  await undo()
  await is("undone", DOC)
  await drag("const a", "Second", "top")
  await is("a code block moves whole", doc(TITLE, FIRST, CODE, SECOND, LIST, TABLE, LAST))
  await undo()
  await is("undone", DOC)

  await pick("Second paragraph")
  await page.getByRole("menuitem", { name: "Duplicate", exact: true }).waitFor()
  await shot("menu")
  await page.getByRole("menuitem", { name: "Duplicate", exact: true }).click()
  await is("Duplicate", doc(TITLE, FIRST, SECOND, SECOND, LIST, TABLE, CODE, LAST))
  await undo()
  await is("undone", DOC)
  await pick("Second paragraph", "Turn into", "Heading 2")
  await is("Turn into a heading", doc(TITLE, FIRST, `## ${SECOND}`, LIST, TABLE, CODE, LAST))
  await undo()
  await is("undone", DOC)
  await pick("Name", "Delete")
  await is("Delete a table", doc(TITLE, FIRST, SECOND, LIST, CODE, LAST))
  await undo()
  await is("undone", DOC)
  await pick("Second paragraph", "Move down")
  await is("Move down", doc(TITLE, FIRST, LIST, SECOND, TABLE, CODE, LAST))
  await undo()
  await is("undone", DOC)

  await page.locator(`${TEXT} p`, { hasText: "Second" }).dblclick({ position: { x: 20, y: 8 } })
  const bubble = page.getByRole("button", { name: "Bold", exact: true }).filter({ visible: true }).last()
  await bubble.waitFor()
  await shot("bubble")
  await bubble.click()
  await is("Bold from the bar over a selection", DOC.replace("Second", "**Second**"))
  await undo()
  await is("undone", DOC)
  await reset()
  await page.locator(TEXT).getByText("Second paragraph").click()
  await grip.waitFor()
  await page.keyboard.type("typed")
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(0)))))
  check(`${width}: typing puts the handle away until the mouse moves`, !(await grip.isVisible()))
  await hold("Second")
  check(`${width}: no page errors`, errors.length === 0, errors)
  await page.close()
}

async function touch(width: number, height: number) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: "dark", hasTouch: true, isMobile: true })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  await page.goto(`${site.origin}/gallery.html?bots&paper`)
  await page.locator(TEXT).waitFor({ timeout: 60_000 })
  await page.evaluate((text) => (window as unknown as Held).richDoc.change(() => text), DOC)
  await page.locator(TEXT).getByText("kept", { exact: true }).waitFor()
  const small = await page.locator("[data-doc-top] button").evaluateAll((all) =>
    all.flatMap((one) => {
      const { left, right, top, bottom, width, height } = one.getBoundingClientRect()
      if (!width || right > innerWidth) return []
      const [x, y] = [(left + right) / 2, (top + bottom) / 2]
      const reach = ([dx, dy]: readonly number[]) => one.contains(document.elementFromPoint(x + (dx as number), y + (dy as number)))
      const all = [[0, -21.9], [0, 21.9], ...(width < 44 ? [[-21.9, 0], [21.9, 0]] : [])].every(reach)
      return all ? [] : [`${one.getAttribute("aria-label")} ${width}x${height}`]
    }),
  )
  check(`touch ${width}: every top button takes a tap anywhere in 44 px`, small.length === 0, small)
  const bar = page.locator("[data-rich-editor] [role=toolbar][data-align-controls]")
  const box = () => bar.evaluate((el) => (({ top, bottom }) => ({ top, bottom }))(el.getBoundingClientRect()))
  const before = await box()
  await select(page, "Second")
  await page.locator("[data-selection-bar][data-align-controls]").waitFor()
  await page.waitForTimeout(500)
  if (shots) await page.screenshot({ path: `${shots}/touch-${width}-selected.png` })
  const at = `touch ${width}`
  check(`${at}: the bar does not move when words are selected`, JSON.stringify(await box()) === JSON.stringify(before), [before, await box()])
  const buttons = await bar.getByRole("button").evaluateAll((all) =>
    all.map((one) => {
      const { left, right, height, width } = one.getBoundingClientRect()
      return { name: one.getAttribute("aria-label"), left, right, height, width }
    }),
  )
  const names = ["Bold", "Italic", "Link", "Write a note on this passage", "Quote", "More"]
  check(`${at}: it holds what a selection needs`, names.every((name) => buttons.some((one) => one.name === name)), buttons)
  const wrong = buttons.filter((one, i) => one.left < 0 || one.right > width || one.height < 44 || one.width < 36 || one.left < (buttons[i - 1]?.right ?? 0) - 0.5)
  check(`${at}: every button is on screen, big enough and clear of the next`, wrong.length === 0, wrong)
  check(`${at}: nothing floats over the words`, (await page.locator("[data-quote-selection][data-open='true']").count()) === 0)
  await bar.getByRole("button", { name: "Bold", exact: true }).tap()
  const bold = await settleTo(page, DOC.replace("Second", "**Second**"))
  const kept = await page.evaluate((text) => [getSelection()?.toString(), document.activeElement?.matches(text)], TEXT)
  check(`${at}: Bold keeps the words selected and the keyboard up`, bold && kept[0] === "Second" && kept[1] === true, [bold, kept])
  await bar.getByRole("button", { name: "More", exact: true }).tap()
  await page.getByRole("menuitem", { name: "Undo", exact: true }).tap()
  check(`${at}: Undo is under More`, await settleTo(page, DOC), await saved(page))
  await context.close()
}

const open = (): Page | undefined => browser.contexts().at(-1)?.pages().at(-1)
try {
  for (const width of [1280, 640])
    await walk(width).catch(async (err) => {
      check(`${width}: ${String(err).split("\n").slice(0, 3).join(" ")}`, false)
      if (shots) await open()?.screenshot({ path: `${shots}/blocks-${width}-failed.png` })
    })
  for (const [width, height] of [[390, 844], [320, 568], [820, 1180]] as const)
    await touch(width, height).catch((err) => check(`touch ${width}: ${String(err).split("\n").slice(0, 3).join(" ")}`, false))
} finally {
  await browser.close()
  site.close()
}
if (failures.length) process.exit(1)

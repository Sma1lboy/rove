import { toCode } from "../cross/page.ts"
import { chmod, readFile, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Locator, Page } from "@playwright/test"

export interface EditWalk {
  readonly page: Page
  readonly phone: boolean
  readonly dir: string
  readonly outside: string
  readonly open: (typed: string) => Promise<void>
  readonly step: (what: string, body: () => Promise<void>) => Promise<void>
  readonly check: (what: string, ok: boolean, detail?: unknown) => void
  readonly shot: (what: string) => Promise<void>
}

const until = async (ready: () => Promise<boolean>): Promise<boolean> => {
  for (let i = 0; i < 60; i++) {
    if (await ready()) return true
    await Bun.sleep(150)
  }
  return false
}

export async function editWalk({ page, phone, dir, outside, open, step, check, shot }: EditWalk): Promise<void> {
  const file = join(dir, "script.ts")
  const disk = () => readFile(file, "utf8")
  const editor = page.locator("[data-text-editor] .cm-content[contenteditable=true]").filter({ visible: true })
  const conflict = page.locator("[data-text-conflict]").filter({ visible: true })
  const act = (name: string) => conflict.getByRole("button", { name, exact: true }).click()
  const mode = async (name: "View" | "Edit") => {
    if (phone) {
      await page.getByRole("button", { name: "More", exact: true }).filter({ visible: true }).first().click()
      await page.getByRole("menuitemradio", { name, exact: true }).or(page.getByRole("menuitem", { name, exact: true })).first().click()
    } else if (name === "Edit") await toCode(page)
  }
  const typeAtEnd = async (text: string) => {
    await editor.click()
    await page.keyboard.press("ControlOrMeta+End")
    await page.keyboard.type(text)
  }

  await step("edit a file", async () => {
    await writeFile(file, "const one = 1\r\nfunction two() {}")
    await chmod(file, 0o755)
    await open("script.ts")
    await mode("Edit")
    await editor.getByText("const one").waitFor()
    await page.waitForFunction(() => document.querySelector("[data-text-editor] .cm-line span") !== null)
    check("edit: the code is coloured", true)
    await editor.click()
    await page.keyboard.press("ControlOrMeta+End")
    await page.keyboard.press("Enter")
    await page.keyboard.type("// three")
    const saved = await until(async () => (await disk()) === "const one = 1\r\nfunction two() {}\r\n// three")
    check("edit: typing is saved with the file's own line endings", saved, await disk())
    check("edit: permissions stay", ((await stat(file)).mode & 0o777) === 0o755)
    await page.getByText("Saved", { exact: true }).filter({ visible: true }).first().waitFor()
    await shot("edit")
  })
  const unfold = async (find: Locator) => {
    await find.getByRole("button", { name: "Replace", exact: true }).first().click()
  }
  await step("undo and find", async () => {
    await editor.click()
    await page.keyboard.press("ControlOrMeta+z")
    check("edit: undo is saved too", await until(async () => !(await disk()).includes("// three")), await disk())
    await page.keyboard.press("ControlOrMeta+f")
    await page.locator("[data-source-find] input[name='search']").fill("two")
    await unfold(page.locator("[data-source-find]"))
    await page.locator("[data-source-find] input[name='replace']").fill("second")
    await page.locator("[data-source-find] button[name='replaceAll']").click()
    check("edit: replace all is saved", await until(async () => (await disk()).includes("function second()")), await disk())
    await page.locator("[data-source-find] input[name='search']").press("Escape")
  })
  const tool = (name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first().click()
  const undo = async () => {
    if (phone) return tool("Undo")
    await editor.click()
    await page.keyboard.press("ControlOrMeta+z")
  }
  await step("undo after looking away", async () => {
    const before = await disk()
    await typeAtEnd("// first")
    check("undo: the first words are saved", await until(async () => (await disk()) === `${before}// first`), await disk())
    await mode("View")
    await mode("Edit")
    await editor.getByText("// first").waitFor()
    await undo()
    check("undo: still works after View and back", await until(async () => (await disk()) === before), await disk())
    await typeAtEnd("// second")
    check("undo: the second words are saved", await until(async () => (await disk()) === `${before}// second`), await disk())
    await open("long:3")
    await page.getByText("value3 ").filter({ visible: true }).first().waitFor()
    await writeFile(file, `// from the agent\r\n${await disk()}`)
    await open("script.ts")
    if (!(await editor.count())) await mode("Edit")
    await editor.getByText("// from the agent").waitFor()
    await undo()
    const kept = `// from the agent\r\n${before}`
    check("undo: after another file and an agent's change, only the typed words go", await until(async () => (await disk()) === kept), await disk())
    await writeFile(file, before)
    await editor.getByText("// from the agent").waitFor({ state: "detached" })
  })
  await step("the find panel", async () => {
    await open("long:1")
    await mode("Edit")
    await editor.getByText("value3 ").first().waitFor()
    if (phone) await tool("Find and replace")
    else {
      await editor.click()
      await page.keyboard.press("ControlOrMeta+Home")
      await page.keyboard.press("ControlOrMeta+f")
    }
    const panel = page.locator("[data-source-find]").filter({ visible: true })
    const words = panel.locator("input[name='search']")
    await words.waitFor()
    await unfold(panel)
    check("find: opening it puts the cursor in the field", await until(() => words.evaluate((el) => el === document.activeElement)))
    await page.keyboard.type("value1")
    const said = async (want: string) => until(async () => (await panel.locator("output").innerText()) === want)
    check("find: it says which match of how many", await said("1 of 1110"), await panel.locator("output").innerText())
    await words.press("Enter")
    check("find: Enter goes to the next", await said("2 of 1110"), await panel.locator("output").innerText())
    await panel.getByRole("button", { name: "Whole word", exact: true }).click()
    check("find: whole word narrows it", await said("1 of 1"), await panel.locator("output").innerText())
    await panel.getByRole("button", { name: "Whole word", exact: true }).click()
    await said("1 of 1110")
    await panel.getByRole("button", { name: "Regular expression", exact: true }).click()
    await words.fill("(.*)*#")
    check("find: a regular expression that never ends is given up, and the page still answers", await said("Too slow"), await panel.locator("output").innerText())
    await words.fill("^")
    const spot = async () => Number(/^(\d+) of /.exec(await panel.locator("output").innerText())?.[1] ?? 0)
    await until(async () => (await spot()) > 0)
    const start = await spot()
    await words.press("Enter")
    check("find: Enter moves on over empty matches", await until(async () => (await spot()) === start + 1), await panel.locator("output").innerText())
    await panel.getByRole("button", { name: "Regular expression", exact: true }).click()
    await words.fill("value1")
    await said("1 of 1110")
    const size = await panel.evaluate((el) => ({
      high: el.getBoundingClientRect().height,
      wide: el.scrollWidth - el.clientWidth,
      small: [...el.querySelectorAll("button, input")].filter((one) => one.getBoundingClientRect().height < 44 && one.getAttribute("aria-label") !== "Clear search").length,
      rows: new Set([...el.querySelectorAll("input")].map((one) => Math.round(one.getBoundingClientRect().top))).size,
    }))
    check("find: two rows", size.rows === 2 && size.wide <= 0 && size.high < (phone ? 104 : 76), size)
    if (phone) check("find: everything is 44px high", size.small === 0, size)
    await shot("find")
    await page.keyboard.press("Escape")
    await panel.waitFor({ state: "detached" })
    if (phone) {
      const tools = await page.locator("[role=toolbar] button").filter({ visible: true }).evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map(({ top, width, height }) => ({ top, width, height })))
      check("undo, redo, find and Done are 44px and near the thumb", tools.length === 4 && tools.every((one) => one.width >= 44 && one.height >= 44 && one.top > 500), tools)
    }
    await shot("edit-tools")
    await mode("View")
    await open("script.ts")
    if (!(await editor.count())) await mode("Edit")
    await editor.waitFor()
  })
  await step("a Makefile", async () => {
    await writeFile(join(dir, "Makefile"), "# build it\nOUT := dist\n\nall: $(OUT)\n\tbun run build --out $(OUT)\n\n.PHONY: all\n")
    await open("Makefile")
    await mode("Edit")
    await editor.getByText("# build it").waitFor()
    check("edit: a Makefile is coloured", await until(async () => (await editor.locator(".cm-line span").count()) > 3))
    await shot("makefile")
    await mode("View")
    await open("script.ts")
    if (!(await editor.count())) await mode("Edit")
    await editor.waitFor()
  })
  await step("a change on disk", async () => {
    await writeFile(file, "from the agent\r\n")
    await editor.getByText("from the agent").waitFor()
    check("edit: a change on disk shows while nothing is unsaved", true)
    await typeAtEnd("mine")
    await writeFile(file, "from the agent again\r\n")
    await conflict.waitFor()
    await Bun.sleep(1_500)
    check("edit: a conflict leaves the disk alone", (await disk()) === "from the agent again\r\n", await disk())
    await shot("conflict")
    await act("Reload from disk")
    await editor.getByText("from the agent again").waitFor()
    await page.locator("button:not([role=toolbar] button)", { hasText: /^Undo$/ }).click()
    await conflict.waitFor()
    check("edit: a reload can be undone", (await editor.innerText()).includes("mine"))
    await act("Overwrite")
    check("edit: overwrite saves mine", await until(async () => (await disk()) === "from the agent\r\nmine"), await disk())
  })
  await step("a read-only file", async () => {
    await writeFile(file, "read only\n")
    await editor.getByText("read only").waitFor()
    await chmod(file, 0o444)
    await typeAtEnd("mine")
    const notice = page.locator("[data-pill-toast]", { hasText: "read-only" }).first()
    await notice.waitFor()
    await shot("read-only")
    check("edit: a read-only file is saved by typing", await until(async () => (await disk()) === "read only\nmine"), await disk())
    check("edit: it stays read-only", ((await stat(file)).mode & 0o777) === 0o444)
  })
  await chmod(file, 0o644)
  if (phone) await step("view after editing", async () => {
    await mode("View")
    await page.locator("section[data-kind='browser'] .cm-content[contenteditable=false] .cm-line", { hasText: "mine" }).filter({ visible: true }).waitFor()
    check("edit: the view shows what was saved", true)
  })
  if (phone)
    await step("a menu opened right after another", async () => {
      await mode("Edit")
      await mode("View")
      await page.getByRole("button", { name: "More", exact: true }).filter({ visible: true }).first().click()
      await Bun.sleep(1_000)
      const edit = page.getByRole("menuitemradio", { name: "Edit", exact: true })
      check("edit: a menu opened while the last one closes stays open", await edit.isVisible())
      await edit.click()
      await mode("View")
    })
  await step("edit outside the session", async () => {
    await open(`${outside}/notes.txt`)
    await mode("Edit")
    await editor.getByText("a needle elsewhere").waitFor()
    await typeAtEnd("added")
    const saved = await until(async () => (await readFile(join(outside, "notes.txt"), "utf8")).endsWith("elsewhere\nadded"))
    check("edit: a file outside the session is saved", saved)
    await writeFile(join(outside, "notes.txt"), "one\ntwo\na needle elsewhere\n")
    await editor.getByText("added").waitFor({ state: "detached" })
    await mode("View")
  })
  await step("edit from the middle of a file", async () => {
    await open("long:2000")
    if (phone) await page.locator('section[data-kind="browser"] .cm-line', { hasText: "value2000 " }).filter({ visible: true }).waitFor()
    await Bun.sleep(900)
    await mode("Edit")
    await editor.getByText("value2000 ").waitFor()
    check("edit: the editor opens where the view was", true)
    await shot("edit-code")
    await open("long:300")
    await editor.getByText("value300 ").waitFor()
    check("edit: a line number moves an open editor", true)
    await mode("View")
  })
}

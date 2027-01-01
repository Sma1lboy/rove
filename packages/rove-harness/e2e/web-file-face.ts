import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { attempt, panel, quick, said } from "./combined/open.ts"
import { SAMPLES, WORD } from "./combined/samples.ts"
import { WIDE, check, home, shoot, toFiles, until, visit, walk } from "./docs/stand.ts"
import { button } from "./markup/tools.ts"
import { worktree } from "./tour/seed.ts"

const CODE = `export const WAITS = [5, 60]\nexport const ${WORD} = WAITS.length\n`
const BIG = `${Array.from({ length: 800_000 }, (_, i) => `export const value${i} = "a line of a very long file, number ${i}"`).join("\n")}\n`
const DRAWN = ["notes.md", "flow.mmd", "rows.csv", "book.ipynb", "shape.svg"]
const FIXED = ["photo.png", "tone.wav", "paper.pdf"]

const head = (page: Page) => panel(page).locator("[data-doc-top]").filter({ visible: true })
const look = async (page: Page, name: string) => {
  await page.waitForTimeout(700)
  await shoot(page, name)
}
const code = (page: Page) => panel(page).locator("[data-file-paper] .cm-content").filter({ visible: true })
const named = (page: Page, name: string) => head(page).getByRole("button", { name, exact: true })
const menu = async (page: Page, name: string, pick: string) => {
  await named(page, name).click()
  await page.getByRole("menuitem", { name: pick, exact: true }).filter({ visible: true }).first().click()
}

const put = async (task: string, name: string, body: string | Buffer) => {
  const at = join(await worktree(home, task), name)
  await mkdir(dirname(at), { recursive: true })
  await writeFile(at, body)
}

const kinds = async (context: BrowserContext, task: string) => {
  for (const sample of SAMPLES) await put(task, sample.name, sample.body(1))
  await put(task, "app.ts", CODE)
  await put(task, "big.ts", BIG)
  await put(task, "old.txt", Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]))
  const page = await visit(context, task, false, false)
  await toFiles(page)
  const own = async (name: string) => {
    await named(page, name).waitFor()
    const bars = await panel(page).locator("form").filter({ visible: true }).count()
    const words = (await panel(page).first().innerText()).split("\n")
    check(`${name} has its own head and no address bar`, bars === 0 && !words.includes("Edit") && !words.includes("Read"), words.slice(0, 8))
  }

  for (const name of [...DRAWN, ...FIXED])
    await attempt(page, name, async () => {
      const sample = SAMPLES.find((one) => one.name === name)!
      await quick(page, false, name)
      check(`${name} keeps its viewer`, await until(() => sample.shows(page, 1)), await said(page))
      await own(name)
      await look(page, `face-${name}`)
      check(`${name} ${FIXED.includes(name) ? "has no code" : "has its code one press away"}`, (await named(page, "Source").count()) === (FIXED.includes(name) ? 0 : 1))
      if (FIXED.includes(name)) return
      await named(page, "Source").click()
      await code(page).waitFor()
      await named(page, "Preview").click()
      check(`${name} comes back to its viewer`, await until(() => sample.shows(page, 1)))
    })

  await attempt(page, "a JSON file", async () => {
    await quick(page, false, "tree.json")
    await code(page).waitFor()
    await own("tree.json")
    await look(page, "face-json-code")
    await named(page, "Preview").click()
    await panel(page).locator('[role="treeitem"]').first().waitFor()
    check("a JSON file opens as its code, and its tree is one press away", true)
    await look(page, "face-json-tree")
    await named(page, "Source").click()
    await code(page).waitFor()
  })

  await attempt(page, "a web page", async () => {
    await quick(page, false, "page.html")
    await code(page).waitFor()
    await own("page.html")
    await look(page, "face-html-code")
    await named(page, "Preview").click()
    await button(page, "Mark up this page").waitFor()
    check("a web page opens as its code, and the page is one press away, in a tab of its own", await until(() => SAMPLES.find((one) => one.name === "page.html")!.shows(page, 1)))
  })

  await attempt(page, "a code file", async () => {
    await quick(page, false, "app.ts")
    await code(page).waitFor()
    await own("app.ts")
    await code(page).click()
    await page.keyboard.type("typed")
    await menu(page, "app.ts", "Undo")
    check("a code file is typed in at once, and undone from its menu", await until(async () => !(await code(page).innerText()).includes("typed")))
    await menu(page, "app.ts", "Find and replace")
    check("find opens from its menu", await until(async () => (await panel(page).locator("input").filter({ visible: true }).count()) > 0))
    await look(page, "face-ts")
  })

  await attempt(page, "a file over the size limit", async () => {
    await quick(page, false, "big.ts:20000")
    await named(page, "big.ts").waitFor()
    const line = panel(page).locator('[data-row="19999"]')
    check("a file too large to edit is still read, on the line asked for", await until(async () => (await line.count()) > 0 && (await line.isVisible()), 30_000), await said(page))
    await own("big.ts")
    await look(page, "face-big")
  })

  await attempt(page, "a file in an old encoding", async () => {
    await quick(page, false, "old.txt")
    await panel(page).locator("[data-pick-encoding]").waitFor()
    await own("old.txt")
    check("a file in an old encoding asks for it, over its text", await until(async () => (await said(page)).includes("caf")), await said(page))
  })
}

await walk([["kinds", WIDE, kinds]])

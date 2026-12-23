import { chmod, readFile, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Page } from "@playwright/test"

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
  const editor = page.locator("[data-text-editor] .cm-content").filter({ visible: true })
  const conflict = page.locator("[data-text-conflict]").filter({ visible: true })
  const act = (name: string) => conflict.getByRole("button", { name, exact: true }).click()
  const mode = async (name: "View" | "Edit") => {
    if (phone) {
      await page.getByRole("button", { name: "More", exact: true }).filter({ visible: true }).first().click()
      await page.getByRole("menuitemradio", { name, exact: true }).or(page.getByRole("menuitem", { name, exact: true })).first().click()
    } else await page.locator("section[data-kind='browser']").getByRole("button", { name, exact: true }).click()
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
  await step("undo and find", async () => {
    await editor.click()
    await page.keyboard.press("ControlOrMeta+z")
    check("edit: undo is saved too", await until(async () => !(await disk()).includes("// three")), await disk())
    await page.keyboard.press("ControlOrMeta+f")
    await page.locator(".cm-search input[name='search']").fill("two")
    await page.locator(".cm-search input[name='replace']").fill("second")
    await page.locator(".cm-search button[name='replaceAll']").click()
    check("edit: replace all is saved", await until(async () => (await disk()).includes("function second()")), await disk())
    await page.locator(".cm-search input[name='search']").press("Escape")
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
    await page.getByRole("button", { name: "Undo", exact: true }).click()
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
    await Bun.sleep(1_500)
    await shot("read-only")
    check("edit: a read-only file is not saved by typing", (await disk()) === "read only\n", await disk())
    const locked = page.locator("[data-text-locked]").filter({ visible: true })
    await locked.getByRole("button", { name: "Save anyway", exact: true }).click()
    check("edit: Save anyway saves it", await until(async () => (await disk()) === "read only\nmine"), await disk())
    check("edit: it stays read-only", ((await stat(file)).mode & 0o777) === 0o444)
    await locked.waitFor({ state: "detached" })
    await typeAtEnd("!")
    check("edit: Save anyway is asked once", await until(async () => (await disk()).endsWith("mine!")), await disk())
    await chmod(file, 0o644)
  })
  await step("view after editing", async () => {
    await mode("View")
    await page.locator("section[data-kind='browser'] [data-row]", { hasText: "mine" }).filter({ visible: true }).waitFor()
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
    await page.locator('section[data-kind="browser"] [data-row="1999"]').filter({ visible: true }).waitFor()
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

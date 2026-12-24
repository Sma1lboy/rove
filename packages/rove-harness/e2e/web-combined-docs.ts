import { rename, unlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, BrowserContextOptions, Page } from "@playwright/test"
import { PHONE, WIDE, browser, check, dir, editor, home, list, mode, offline, onDisk, open, pick, select, shoot, text, until, visit, walk } from "./docs/stand.ts"
import { worktree } from "./tour/seed.ts"

const PLAN = "# Release plan\n\nShip the login fix first.\n\nNobody owns this yet.\n"
let turn = 0

const conflict = (page: Page) => page.locator("[data-text-conflict]").filter({ visible: true })
const act = (page: Page, name: string) => conflict(page).getByRole("button", { name, exact: true }).click()
const versions = (page: Page) => page.locator("[data-doc-history]:not([aria-busy]) > li").filter({ visible: true })
const end = async (page: Page) => {
  await editor(page).click()
  await page.keyboard.press("ControlOrMeta+End")
}
const notes = (page: Page) => page.locator("[data-doc-notes]").filter({ visible: true })
const item = async (page: Page, name: string, label: string) => {
  await list(page).getByRole("button", { name }).click({ button: "right" })
  await page.getByRole("menuitem", { name: label }).click()
}

async function restore(page: Page, words: string): Promise<void> {
  await mode(page, "History")
  await versions(page).first().waitFor()
  const rows = await versions(page).elementHandles()
  for (const row of rows.slice(1).reverse()) {
    const toggle = await row.$("button[aria-expanded]")
    await toggle?.click()
    const button = await row.waitForSelector("button:has-text('Restore this version')")
    await row.waitForSelector("[data-align-skip^='diff text'], p")
    if ((await row.innerText()).includes(words)) return button.click()
    await toggle?.click()
  }
  throw new Error(`no version with ${words}`)
}

const two = (phone: boolean, fixed = false) => async (context: BrowserContext, A: string, B: string) => {
  const on = phone ? "phone" : fixed ? "opened" : "desktop"
  const look: BrowserContextOptions = phone ? PHONE : WIDE
  const name = `shared-${on}.md`
  const step = async (what: string, body: () => Promise<void>) => {
    try {
      await body()
    } catch (err) {
      check(`${on}: ${what}`, false, String(err).split("\n").slice(0, 3).join(" "))
      await shoot(one, `stuck-${on}-${++turn}-one`)
      await shoot(other, `stuck-${on}-${turn}-other`)
    }
    const said = (page: Page) => editor(page).innerText({ timeout: 1000 }).catch(() => null)
    const state = { disk: await onDisk(name), one: await said(one), other: await said(other), question: await conflict(other).count().catch(() => -1), undo: await one.getByRole("button", { name: "Undo", exact: true }).count().catch(() => -1), crashed: crashes }
    console.log(`state ${on} after ${what}: ${JSON.stringify(state)}`)
  }
  const crashes: string[] = []
  const has = (words: string) => until(async () => (await onDisk(name))?.includes(words) === true)
  await writeFile(join(dir, name), PLAN)
  const one = await visit(context, A)
  await open(one, name)
  await mode(one, "Edit")
  const other = await visit(await browser.newContext(look), B, phone)
  one.on("crash", () => crashes.push("one"))
  other.on("crash", () => crashes.push("other"))
  await open(other, name)
  await text(other).getByText("Ship the login fix").waitFor()

  await step("viewing", async () => {
    await end(one)
    await one.keyboard.type("From one.")
    await text(other).getByText("From one.").waitFor()
    check(`${on}: an open view follows the other session`, true)
  })
  await step("editing", async () => {
    await mode(other, "Edit")
    await editor(other).getByText("From one.").waitFor()
    await end(one)
    await one.keyboard.type(" More.")
    await editor(other).getByText("From one. More.").waitFor()
    check(`${on}: an open editor without edits follows it too`, (await conflict(other).count()) === 0)
  })
  await step("both at once", async () => {
    await end(other)
    await other.keyboard.type(" OTHER")
    await end(one)
    await one.keyboard.type(" ONE")
    await until(async () => (await conflict(one).count()) + (await conflict(other).count()) > 0 || ((await onDisk(name)) ?? "").includes("OTHER ONE"))
    const texts = [await editor(one).innerText(), await editor(other).innerText(), (await onDisk(name)) ?? ""].join("\n")
    check(`${on}: typing in both loses neither`, texts.includes("OTHER") && texts.includes("ONE"), texts)
    await shoot(other, `docs-both-${on}`)
    for (const page of [one, other]) if (await conflict(page).count()) await act(page, "Overwrite")
    await until(async () => (await conflict(one).count()) + (await conflict(other).count()) === 0)
  })
  await step("history", async () => {
    await mode(other, "History")
    await versions(other).first().waitFor()
    const before = await versions(other).count()
    await writeFile(join(dir, name), `${PLAN}\nAn agent wrote this.\n`)
    check(`${on}: an open history gets the new version`, await until(async () => (await versions(other).count()) > before), before)
  })
  await step("restore under an editor", async () => {
    await mode(other, "Edit")
    await editor(other).getByText("An agent wrote this.").waitFor()
    await end(other)
    await other.keyboard.type("Unsaved words.")
    await has("Unsaved words.")
    await editor(one).getByText("Unsaved words.").waitFor()
    await restore(one, "Nobody owns this yet.")
    const old = await until(async () => !((await onDisk(name)) ?? "").includes("Unsaved words."))
    check(`${on}: a restore reaches the disk`, old, await onDisk(name))
    check(`${on}: and the other session's editor`, await until(async () => !(await editor(other).innerText()).includes("Unsaved words.")), await editor(other).innerText())
    await one.getByRole("button", { name: "Undo", exact: true }).click()
    check(`${on}: Undo brings the other session's words back`, await has("Unsaved words."), await onDisk(name))
    await editor(other).getByText("Unsaved words.").waitFor()
  })
  await step("restore against unsaved words", async () => {
    await mode(one, "History")
    await versions(one).first().waitFor()
    await end(other)
    await other.keyboard.type(" Typing now")
    await writeFile(join(dir, name), `${PLAN}\nA restore from elsewhere.\n`)
    const kept = async () => (await editor(other).innerText()).includes("Typing now") || ((await onDisk(name)) ?? "").includes("Typing now")
    await other.waitForTimeout(3000)
    check(`${on}: words typed while the file is replaced stay`, await kept(), await editor(other).innerText())
    if (await conflict(other).count()) {
      await mode(other, "History")
      await versions(other).first().waitFor()
      check(`${on}: History still shows the open question`, (await conflict(other).count()) === 1)
      await shoot(other, `docs-history-conflict-${on}`)
      const id = await versions(other).nth(1).getAttribute("data-version")
      const latest = other.locator(`[data-doc-history] > li[data-version="${id}"]`).filter({ visible: true })
      await latest.locator("button[aria-expanded]").click()
      await latest.getByRole("button", { name: "Restore this version" }).click()
      await other.waitForTimeout(2500)
      await mode(other, "Edit")
      const undo = other.getByRole("button", { name: "Undo", exact: true })
      const shown = await editor(other).innerText()
      check(`${on}: a restore over an open question does not drop the typed words silently`, shown.includes("Typing now") || (await undo.count()) > 0 || (await conflict(other).count()) > 0, shown)
      await shoot(other, `docs-restore-over-question-${on}`)
      if (await conflict(other).count()) await act(other, "Reload from disk")
    }
  })
  await step("notes and an older version", async () => {
    await writeFile(join(dir, name), `${PLAN}\nA line for a note.\n`)
    await mode(other, "View")
    await text(other).getByText("A line for a note.").waitFor()
    await select(other, "A line for a note.")
    await other.locator("[data-note-selection]").click()
    const form = other.locator("[data-doc-note-form]").filter({ visible: true })
    await form.locator("textarea").fill("Keep this.")
    await form.getByRole("button", { name: "Add note" }).click()
    await mode(one, "View")
    await text(one).getByText("A line for a note.").waitFor()
    await restore(one, "From one.")
    await until(async () => !((await onDisk(name)) ?? "").includes("A line for a note."))
    await other.waitForTimeout(2500)
    const fold = notes(other).getByRole("button", { name: "1 note" })
    const seen = await notes(other).getByText("Keep this.").isVisible().catch(() => false)
    console.log(`fold ${on}: isVisible ${seen}, open ${await fold.getAttribute("aria-expanded")}, innerText ${JSON.stringify(await notes(other).innerText())}, textContent ${JSON.stringify(await notes(other).textContent())}`)
    if (fixed ? (await fold.getAttribute("aria-expanded")) !== "true" : !seen) await fold.click()
    check(`${on}: a note outlives a restore of older text`, await until(async () => (await notes(other).innerText()).includes("Keep this.")), await notes(other).innerText())
    check(`${on}: and says its text changed`, (await notes(other).innerText()).includes("Text changed"), await notes(other).innerText())
    await shoot(other, `docs-note-restored-${on}`)
    await one.getByRole("button", { name: "Undo", exact: true }).click()
    check(`${on}: Undo of the restore gives the note its place back`, await until(async () => !(await notes(other).innerText()).includes("Text changed")), await notes(other).innerText())
  })
  await step("offline words", async () => {
    if (fixed && !(await onDisk(name))?.includes("A line for a note.")) await writeFile(join(dir, name), `${PLAN}\nA line for a note.\n`)
    await mode(other, "Edit")
    await editor(other).getByText("A line for a note.").waitFor()
    await offline(async () => {
      await end(other)
      await other.keyboard.type("Written offline.")
      await other.waitForTimeout(1500)
    })
    check(`${on}: words typed offline are saved after reconnecting`, await until(async () => (await onDisk(name))?.includes("Written offline.") === true, 30_000), await onDisk(name))
    await offline(async () => {
      await end(other)
      await other.keyboard.type(" Again offline.")
      await writeFile(join(dir, name), `${PLAN}\nThe agent went on.\n`)
      await other.waitForTimeout(1200)
    })
    await conflict(other).waitFor({ timeout: 30_000 })
    check(`${on}: and never over what an agent wrote meanwhile`, (await onDisk(name)) === `${PLAN}\nThe agent went on.\n`, await onDisk(name))
    check(`${on}: with the typed words still there`, (await editor(other).innerText()).includes("Again offline."))
    if (!phone) {
      await pick(other, A)
      await other.waitForTimeout(500)
      await pick(other, B)
      check(`${on}: the question waits while you look at another session`, await until(async () => (await conflict(other).count()) === 1 && (await editor(other).innerText()).includes("Again offline.")))
    }
    await act(other, "Reload from disk")
  })
  await step("renamed and deleted elsewhere", async () => {
    const next = `moved-${on}.md`
    await end(other)
    await other.keyboard.type(" Typed before the rename.")
    await has("Typed before the rename.")
    await list(one).getByRole("button", { name }).first().waitFor()
    await rename(join(dir, name), join(dir, next))
    const followed = await until(async () => (await other.locator(`[data-doc='${next}']`).filter({ visible: true }).count()) === 1, 15_000)
    check(`${on}: an open editor follows a rename`, followed)
    await end(other)
    await other.keyboard.type(" Words at risk")
    await unlink(join(dir, next))
    await other.waitForTimeout(3500)
    const safe = async () => (await onDisk(next))?.includes("Words at risk") === true || ((await conflict(other).count()) === 1 && (await editor(other).innerText()).includes("Words at risk"))
    check(`${on}: words typed as the file is deleted are kept`, await until(safe), await onDisk(next))
    await shoot(other, `docs-deleted-${on}`)
  })
}

async function carry(context: BrowserContext, A: string, B: string): Promise<void> {
  const work = await worktree(home, A)
  await writeFile(join(work, "carry.md"), PLAN)
  const page = await visit(context, A)
  await list(page).getByRole("button", { name: "Import a file" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("File", { exact: true }).fill("carry.md")
  await dialog.getByRole("button", { name: "Import", exact: true }).click()
  await page.locator("[data-doc='carry.md']").waitFor()
  await mode(page, "Edit")
  await end(page)
  await page.keyboard.type("Typed a moment ago.")
  await until(async () => (await onDisk("carry.md"))?.includes("Typed a moment ago.") === true)
  await item(page, "carry.md", "Save a copy to…")
  const shown = dialog.locator("[data-export-preview]")
  await shown.getByText("Typed a moment ago.").waitFor()
  const other = await visit(await browser.newContext(WIDE), B)
  await open(other, "carry.md")
  await mode(other, "Edit")
  await end(other)
  await other.keyboard.type(" Added by another session.")
  await until(async () => (await onDisk("carry.md"))?.includes("another session") === true)
  await dialog.getByRole("button", { name: "Overwrite", exact: true }).click()
  await dialog.getByText("changed since you opened this").waitFor()
  check("export: text changed elsewhere is not written unseen", (await Bun.file(join(work, "carry.md")).text()) === PLAN)
  await shown.getByText("Added by another session.").waitFor()
  await dialog.getByRole("button", { name: "Overwrite", exact: true }).click()
  check("export: once seen, it is", await until(async () => (await Bun.file(join(work, "carry.md")).text()).includes("another session")))
}

await walk([
  ["desktop", WIDE, two(false)],
  ["opened", WIDE, two(false, true)],
])

void carry

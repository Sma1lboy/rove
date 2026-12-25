import { mkdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { type Run, type Viewport, must, row, taskApi, until } from "./harness.ts"
import { sh } from "../tour/seed.ts"
import { A, type Scenario, toList } from "./steps.ts"

const TITLE = "Trip notes"
const SAYS = "This folder is not a git repository"
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true }).filter({ visible: true }).first()

async function views(page: Page): Promise<void> {
  await button(page, /^Views:/).click()
  await button(page, "Files").waitFor()
}

async function offers(page: Page, phone: boolean, want: boolean): Promise<boolean> {
  const diff = button(page, "Diff")
  return until(async () => {
    if (phone && !(await button(page, "Files").isVisible())) await views(page)
    return (await diff.isVisible()) === want
  }, 9000)
}

async function walk(run: Run, viewport: Viewport): Promise<void> {
  const { page, w, step } = run
  const phone = viewport === "phone"
  const wrong: string[] = []
  const shoot = (name: string) => page.screenshot({ path: join(w.out, `${viewport}-plain-folder-${name}.png`) })
  const settle = async (name: string) => {
    await Bun.sleep(600)
    await shoot(name)
  }
  const leaveSheet = async () => {
    if (phone) await button(page, "Terminal").click()
  }
  const folder = join(w.a.home.root, "trip-notes")
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, "packing.md"), "# Packing\n\n- passport\n")
  const { taskId } = taskApi(w, ["add", "--repo", folder, "--title", TITLE, "--command", "sh", "--start"]) as { taskId: string }
  try {
    await step("a session in a repository offers Diff", async () => {
      await row(page, A).click()
      must(await offers(page, phone, true), "Diff is missing")
      await settle("repo")
      await leaveSheet()
    })
    await toList(run)
    await step("a session in a plain folder is opened", async () => {
      await row(page, TITLE).click()
      if (!(await offers(page, phone, false))) wrong.push("Diff is offered in a plain folder")
      await settle("plain")
      await leaveSheet()
    })
    if (!phone)
      await step("its files offer no diff either", async () => {
        await button(page, "Files").click()
        const file = page.getByText("packing.md", { exact: true }).filter({ visible: true }).first()
        await file.click({ button: "right" })
        await page.getByRole("menuitem", { name: /^Show in Finder/ }).waitFor()
        if (await page.getByRole("menuitem", { name: /^Open diff/ }).count()) wrong.push("the file menu offers Open diff")
        await settle("menu")
        await page.keyboard.press("Escape")
        await button(page, "Files").click()
      })
    await step("after git init Diff is offered, with no reload", async () => {
      await page.evaluate(() => Reflect.set(window, "__sameLoad", true))
      sh(w.a.home.root, folder, "git init -q -b main", w.a.home.env)
      must(await offers(page, phone, true), "Diff never came back")
      must(await page.evaluate(() => Reflect.get(window, "__sameLoad") === true), "the page was loaded again")
      await settle("init")
    })
    await step("Diff opens on the new repository", async () => {
      await button(page, "Diff").click()
      await page.getByText("packing.md").filter({ visible: true }).first().waitFor()
      await settle("open")
    })
    const said = page.getByText(SAYS).filter({ visible: true }).first()
    await step("the open Diff is there when the repository goes away", async () => {
      await rm(join(folder, ".git"), { recursive: true, force: true })
      if (!(await until(() => said.isVisible(), 9000))) wrong.push("the open Diff does not say why it is empty")
      await settle("gone")
    })
    await step("the page is loaded again with Diff open", async () => {
      await page.reload()
      if (!(await until(() => said.isVisible(), 9000))) wrong.push("a restored Diff does not say why it is empty")
      await settle("restored")
    })
    await step("nothing was wrong on the way", async () => must(wrong.length === 0, wrong.join("; ")))
  } finally {
    taskApi(w, ["delete", "--task-id", taskId, "--force"])
  }
}

export const PLAIN_FOLDER: readonly Scenario[] = [
  { id: "desktop-plain-folder", viewport: "desktop", engine: "chromium", ci: true, body: (run) => walk(run, "desktop") },
  { id: "phone-plain-folder", viewport: "phone", engine: "webkit", ci: true, body: (run) => walk(run, "phone") },
]

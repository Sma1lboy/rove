import { existsSync } from "node:fs"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { type Run, chat, chatShows, composer, must, pageUrl, restartBridge, typedCount, until } from "./harness.ts"
import { A, B, type Scenario, go, openChat } from "./steps.ts"

async function openOn({ page, w }: Run, title: string): Promise<void> {
  const url = new URL(pageUrl(w))
  url.searchParams.set("task", chat(w, title).taskId)
  await page.goto("about:blank")
  await page.goto(url.toString())
}

const DRAFT = "a draft nobody sent yet"

export const KEEPS: readonly Scenario[] = [
  {
    id: "desktop-draft-through-bridge-restart",
    viewport: "desktop",
    engine: "chromium",
    ci: true,
    async body(run) {
      const { page, w } = run
      await openChat(run, A)
      await run.step("a message is typed and not sent", () => composer(page).fill(DRAFT))
      await run.step("the bridge restarts", () => restartBridge(w))
      await run.step("the draft is still in the box", async () => {
        must(await until(async () => (await composer(page).inputValue()) === DRAFT), "the draft is gone")
      })
      await run.step("the page is reloaded on that session", async () => {
        await openOn(run, A)
        await go(page, A)
      })
      await run.step(
        "the draft is still in the box after the reload",
        async () => {
          must(await until(async () => (await composer(page).inputValue()) === DRAFT, 25_000), "the draft is gone")
        },
        30_000,
      )
      await run.step("sending it reaches the engine once", async () => {
        await composer(page).press("Enter")
        must(await until(async () => (await typedCount(chat(w, A), DRAFT)) >= 1), "the draft never reached the engine")
        await Bun.sleep(1500)
        const n = await typedCount(chat(w, A), DRAFT)
        must(n === 1, `the engine got it ${n} times`)
      })
    },
  },
  {
    id: "desktop-worktree-deleted",
    viewport: "desktop",
    engine: "chromium",
    ci: true,
    async body(run) {
      const { page, w } = run
      await openChat(run, A)
      await run.step(`the folder of ${B} is deleted behind Rove's back`, () => rm(chat(w, B).cwd, { recursive: true, force: true }))
      await run.step(`${B} still shows its chat`, async () => {
        await go(page, B)
        await chatShows(page, `First answer in ${B}`)
      })
      const gone = page.getByText("This session's folder is no longer on disk").filter({ visible: true }).first()
      await run.step("its files panel says the folder is gone", async () => {
        await page.locator("button:has(svg.tabler-icon-folder)").filter({ visible: true }).first().click()
        await gone.waitFor()
        await page.mouse.move(400, 500)
      })
      await Bun.sleep(600)
      await run.step("the files block reaches the right edge", async () => {
        const spare = await page.locator('section[data-kind="files"]').filter({ visible: true }).evaluate((el) => {
          const panel = el.closest("[data-blocks]")!
          return Math.round(panel.getBoundingClientRect().right - el.getBoundingClientRect().right)
        })
        must(spare < 12, `${spare}px beside it are empty`)
      })
      await page.screenshot({ path: join(w.out, "folder-gone-1440.png") })
      const again = page.getByRole("button", { name: "Recreate folder", exact: true }).filter({ visible: true })
      await run.step("a phone says it too, with the same button", async () => {
        const wide = page.viewportSize()!
        await page.setViewportSize({ width: 390, height: 844 })
        await page.evaluate((id) => localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "files" })), chat(w, B).taskId)
        await openOn(run, B)
        await gone.waitFor()
        await again.waitFor()
        await Bun.sleep(600)
        await page.screenshot({ path: join(w.out, "folder-gone-390.png") })
        await page.setViewportSize(wide)
        await openOn(run, B)
        await gone.waitFor()
      }, 30_000)
      await run.step(
        "one press makes the folder again and lists its files",
        async () => {
          await again.click()
          await gone.waitFor({ state: "hidden", timeout: 30_000 })
          await page.locator('[data-row="0"]').filter({ visible: true }).first().waitFor()
          must(existsSync(chat(w, B).cwd), "the folder is not back where it was")
          await chatShows(page, `First answer in ${B}`)
        },
        45_000,
      )
    },
  },
]

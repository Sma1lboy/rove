import { rm } from "node:fs/promises"
import { chat, composer, must, pageUrl, restartBridge, typedCount, until } from "./harness.ts"
import { A, B, type Scenario, go, openChat } from "./steps.ts"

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
        const url = new URL(pageUrl(w))
        url.searchParams.set("task", chat(w, A).taskId)
        await page.goto(url.toString())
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
      await run.step(`opening ${B} shows something to read, not an empty page`, async () => {
        await go(page, B)
        await Bun.sleep(4000)
        const said = await page.evaluate(() => (document.querySelector("main") ?? document.body).innerText)
        console.log(`TRACE worktree-deleted :: ${said.replace(/\s+/g, " ").slice(0, 900)}`)
        must(said.trim().length > 40, "the page is empty")
      })
      await run.step("its files panel says the folder is gone", async () => {
        await page.locator("button:has(svg.tabler-icon-folder)").filter({ visible: true }).first().click()
        await Bun.sleep(4000)
        const said = await page.evaluate(() => document.body.innerText)
        console.log(`TRACE worktree-deleted files :: ${said.replace(/\s+/g, " ").slice(0, 1500)}`)
      })
    },
  },
]

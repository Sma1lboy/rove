import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { must, row, taskApi, until } from "./harness.ts"
import type { Scenario } from "./steps.ts"

export const EARLY: Scenario = {
  id: "desktop-typed-before-terminal",
  viewport: "desktop",
  engine: "chromium",
  ci: true,
  async body({ page, w, step }) {
    const log = join(w.a.home.home, "early.log")
    const ran = async () => (await readFile(log, "utf8").catch(() => "")).split("\n").filter(Boolean)
    const shell = (title: string) =>
      (taskApi(w, ["add", "--repo", w.a.repo, "--no-parent", "--title", title, "--command", "sh", "--start"]) as { taskId: string }).taskId
    const tasks = [shell("Early shell"), shell("Other shell")]
    const terminal = page.locator("[data-term-engine]").filter({ visible: true })
    let letGo = () => {}
    let held = Promise.resolve()
    await page.route(/term-mount[^/]*\.js/, async (route) => {
      await held
      await route.continue()
    })
    const reloadHeld = async () => {
      held = new Promise((done) => {
        letGo = done
      })
      await page.reload()
      await row(page, "Early shell").click()
      await page.locator("[data-stream]").filter({ visible: true }).first().waitFor()
    }
    const typeEarly = async (word: string) => {
      await reloadHeld()
      await page.keyboard.type(`echo ${word} >> ${log}`)
      await page.keyboard.press("Enter")
      must((await terminal.count()) === 0, "the terminal was there before the typing ended")
    }
    try {
      await step("a command is typed before the terminal is there", () => typeEarly("early"))
      await step("it runs once the terminal is there", async () => {
        letGo()
        must(await until(async () => (await ran()).length === 1), "the command never ran")
      })
      await step("it runs only once", async () => {
        await Bun.sleep(3000)
        must((await ran()).join() === "early", `the shell ran ${(await ran()).join()}`)
      })
      const box = page.locator('input[aria-label="Open a file"]')
      await step("Ctrl+A then g opens the file box before the terminal is there", async () => {
        await reloadHeld()
        await page.keyboard.press("Control+a")
        await page.keyboard.press("g")
        await box.waitFor()
        must((await terminal.count()) === 0, "the terminal was there before the shortcut")
        await page.keyboard.press("Escape")
        await box.waitFor({ state: "detached" })
        letGo()
      })
      await step("what is typed before the box shows does not reach the session", async () => {
        let letBox = () => {}
        const boxHeld = new Promise<void>((done) => {
          letBox = done
        })
        const chunk = /lazy-panels[^/]*\.js/
        await page.route(chunk, async (route) => {
          await boxHeld
          await route.continue()
        })
        await reloadHeld()
        await page.keyboard.press("Control+a")
        await page.keyboard.press("g")
        await page.keyboard.type(`echo box >> ${log}`)
        await page.keyboard.press("Enter")
        letGo()
        await terminal.first().waitFor()
        letBox()
        await box.waitFor()
        await Bun.sleep(3000)
        must((await ran()).join() === "early", `the shell ran ${(await ran()).join()}`)
        await page.unroute(chunk)
        await page.keyboard.press("Escape")
        await box.waitFor({ state: "detached" })
      })
      await step("a command is typed early again, then another session is opened", async () => {
        await typeEarly("stray")
        await row(page, "Other shell").click()
      })
      const refused = () => page.getByText("Not typed, the terminal was not ready").filter({ visible: true }).first().waitFor()
      await step("the page says it was not typed", refused)
      await step("it runs in neither session", async () => {
        letGo()
        await terminal.first().waitFor()
        await row(page, "Early shell").click()
        await Bun.sleep(3000)
        must((await ran()).join() === "early", `a shell ran ${(await ran()).join()}`)
      })
      await step("a command typed early into a session that waits for an answer is refused", async () => {
        taskApi(w, ["engine-report", "--task-id", tasks[0]!, "--tab", "tab-1", "--kind", "awaiting-input"])
        await typeEarly("answer")
        letGo()
        await refused()
        await Bun.sleep(3000)
        must((await ran()).join() === "early", `the shell ran ${(await ran()).join()}`)
      })
    } finally {
      letGo()
      for (const id of tasks) taskApi(w, ["delete", "--task-id", id, "--force"])
    }
  },
}

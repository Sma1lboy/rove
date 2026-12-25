import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { must, restartBridge, row, taskApi, until } from "./harness.ts"
import type { Scenario } from "./steps.ts"

const ran = async (log: string) => (await readFile(log, "utf8").catch(() => "")).split("\n").filter(Boolean).length

export const TYPING: Scenario = {
  id: "desktop-typed-through-bridge-restart",
  viewport: "desktop",
  engine: "chromium",
  ci: true,
  async body(run) {
    const { page, w } = run
    const log = join(w.a.home.home, "typed.log")
    const { taskId } = taskApi(w, ["add", "--repo", w.a.repo, "--no-parent", "--title", "Typing shell", "--command", "sh", "--start"]) as {
      taskId: string
    }
    const term = page.locator("[data-term-engine]").filter({ visible: true }).first()
    await run.step("open a shell session", async () => {
      await row(page, "Typing shell").click()
      await term.waitFor()
    })
    await run.step("the terminal takes the keyboard", async () => {
      const focused = () => page.evaluate(() => document.activeElement?.closest("[data-term-engine]") != null)
      const ready = await until(async () => {
        if (await focused()) return true
        await term.click()
        return focused()
      })
      must(ready, "the terminal never took focus")
    })
    await run.step("a command typed before the restart runs", async () => {
      await page.keyboard.type(`echo before >> ${log}`)
      await page.keyboard.press("Enter")
      must(await until(async () => (await ran(log)) === 1), "the shell never ran it")
    })
    await run.step("the bridge restarts, a command is typed while it is down", () =>
      restartBridge(w, async () => {
        await page.keyboard.type(`echo during >> ${log}`)
        await page.keyboard.press("Enter")
      }),
    )
    await run.step(
      "the command runs once the page is back, or waits behind Send",
      async () => {
        const held = page.locator("[data-keys-held]")
        must(await until(async () => (await ran(log)) === 2 || (await held.count()) > 0, 40_000), "the typed command was lost")
        if ((await ran(log)) === 2) return
        await held.getByRole("button", { name: "Send" }).click()
        must(await until(async () => (await ran(log)) === 2), "Send did not type the command")
      },
      60_000,
    )
    await run.step("it never runs twice", async () => {
      await Bun.sleep(3000)
      const n = await ran(log)
      must(n === 2, `the shell ran ${n - 1} copies of the command`)
    })
    taskApi(w, ["delete", "--task-id", taskId, "--force"])
  },
}

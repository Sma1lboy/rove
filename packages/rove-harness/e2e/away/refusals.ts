import { rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { must, row, taskApi, until } from "./harness.ts"
import type { Scenario } from "./steps.ts"

const refusing = (id: string, cause: string, says: string, code: number, next: string): Scenario => ({
  id,
  viewport: "desktop",
  engine: "chromium",
  ci: true,
  async body(run) {
    const { page, w } = run
    const title = `Refused: ${cause}`
    const refusal = join(w.a.home.home, "claude-refuses.json")
    const add = () => {
      try {
        taskApi(w, ["add", "--repo", w.a.repo, "--no-parent", "--title", title, "--command", "claude", "--start"])
      } catch (err) {
        console.log(`the add itself said: ${String(err).split("\n").slice(0, 3).join(" ").slice(0, 400)}`)
      }
      const { tasks } = taskApi(w, ["list", "--fields", "id,title"]) as { tasks: { id: string; title: string }[] }
      const made = tasks.find((task) => task.title === title)
      if (!made) throw new Error("the refused session was not kept")
      return made.id
    }
    let taskId = ""
    const card = page.locator(`[data-engine-failure="${cause}"]`).filter({ visible: true }).first()
    try {
      await writeFile(refusal, JSON.stringify({ says, code }))
      taskId = add()
      await run.step(
        "a session whose engine cannot start says why",
        async () => {
          await row(page, title).click()
          const start = page.getByRole("button", { name: /^Start / }).filter({ visible: true }).first()
          let asked = false
          const shown = await until(async () => {
            if ((await card.count()) > 0) return true
            if (!asked && (await start.count()) > 0) {
              asked = true
              await start.click()
            }
            return false
          }, 40_000)
          must(shown, "no card names the reason")
        },
        45_000,
      )
      await run.step(`the card offers "${next}"`, () => card.getByRole("button", { name: next }).waitFor())
      await rm(refusal)
      await run.step(
        "once that is fixed, Retry starts the engine",
        async () => {
          await card.getByRole("button", { name: "Retry" }).click()
          await card.waitFor({ state: "hidden", timeout: 30_000 })
          const alive = () => {
            const { tabs } = taskApi(w, ["get-task", "--task-id", taskId]) as { tabs?: { engineAlive?: boolean }[] }
            return Promise.resolve(tabs?.some((tab) => tab.engineAlive) === true)
          }
          must(await until(alive, 10_000, 500), "no engine is running")
        },
        45_000,
      )
    } finally {
      await rm(refusal, { force: true })
      if (taskId) taskApi(w, ["delete", "--task-id", taskId, "--force"])
    }
  },
})

export const REFUSALS: readonly Scenario[] = [
  refusing("desktop-engine-not-installed", "notInstalled", "zsh:1: command not found: claude", 127, "Install"),
  refusing("desktop-engine-signed-out", "signIn", "Not logged in · Please run /login", 1, "Sign in"),
  refusing("desktop-engine-out-of-quota", "usageLimit", "You've hit your session limit · resets 9pm", 1, "Continue"),
]

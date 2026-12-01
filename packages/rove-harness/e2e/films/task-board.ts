
import { look, press } from "../hero-capture.ts"
import { HERO_REPO } from "../hero-env.ts"
import { heroApi } from "../hero-fixture.ts"
import { BOARD_TASK_TITLE, openWorkspace, pickBackwards, pluginFilm } from "./plugin-shared.ts"

export const taskBoard = pluginFilm({
  name: "task-board",
  rate: 2,
  storyboard: async (page) => {
    await openWorkspace(page)

    await press(page, "ctrl+e")
    await look(page, "Task Board", 10_000)
    await page.waitForTimeout(3_000)

    await pickBackwards(page, 2)
    await page.waitForTimeout(1_200)
    await press(page, "enter")
    await look(page, "TASK BOARD", 20_000)
    await page.waitForTimeout(5_000)

    heroApi(["add", "--repo", HERO_REPO, "--title", BOARD_TASK_TITLE, "--start", "--command", "bash --norc --noprofile -i"])
    await look(page, BOARD_TASK_TITLE, 20_000)
    await page.waitForTimeout(6_000)
  },
})

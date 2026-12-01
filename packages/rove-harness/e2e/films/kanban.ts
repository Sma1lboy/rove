
import { clickText, look, press, type as typeText } from "../hero-capture.ts"
import { HERO_REPO } from "../hero-env.ts"
import { heroApi } from "../hero-fixture.ts"
import type { Film } from "../film/film.ts"

const NEW_STORY = {
  title: "Warn on unbounded page size",
  body: "Reject page sizes over 500 instead of truncating silently.",
} as const

function agentPicksUpStory(): void {
  const { issues } = heroApi(["issue-list", "--repo", HERO_REPO])
  const story = Array.isArray(issues)
    ? issues.find((issue) => issue?.title === NEW_STORY.title && typeof issue.id === "number")
    : undefined
  if (!story) throw new Error("the intake beat filed no story")
  const { taskId } = heroApi([
    "add",
    "--repo",
    HERO_REPO,
    "--title",
    `#${story.id} ${story.title}`,
    "--start",
    "--command",
    "bash --norc --noprofile -i",
  ])
  if (typeof taskId !== "string") throw new Error("no task created for the agent move")
  heroApi(["issue-update", "--repo", HERO_REPO, "--id", String(story.id), "--task", taskId])
}

export const kanban: Film = {
  name: "kanban",
  async take(page, cue) {
    await page.waitForTimeout(800)
    await cue("open")
    await clickText(page, "Kanban")
    await look(page, "In progress", 15_000)
    await page.waitForTimeout(4_000)

    await press(page, "left")
    await page.waitForTimeout(700)
    for (let step = 0; step < 3; step += 1) {
      await press(page, "down")
      await page.waitForTimeout(500)
    }
    await page.waitForTimeout(1_200)

    await press(page, "enter")
    await look(page, "WORKSPACE", 10_000)
    await page.waitForTimeout(3_000)
    await press(page, "shift+tab")
    await page.waitForTimeout(600)
    await press(page, "right", "right", "left", "left")
    await page.waitForTimeout(600)
    await press(page, "tab")
    await page.waitForTimeout(600)
    await press(page, "down", "down", "up", "up")
    await page.waitForTimeout(1_500)
    await press(page, "esc")
    await page.waitForTimeout(2_000)

    await press(page, "n")
    await look(page, "NEW STORY", 10_000)
    await page.waitForTimeout(1_000)
    await typeText(page, NEW_STORY.title)
    await press(page, "tab")
    await typeText(page, NEW_STORY.body)
    await page.waitForTimeout(1_000)
    await press(page, "ctrl+s")
    await look(page, "unbounded", 10_000)
    await page.waitForTimeout(2_500)

    agentPicksUpStory()
    await page.waitForTimeout(14_000)
    await cue("end")
  },
  cut: [{ from: "open", to: "end", rate: 3 }],
  out: { mp4: "docs/assets/kanban.mp4", gif: "docs/assets/kanban.gif" },
}

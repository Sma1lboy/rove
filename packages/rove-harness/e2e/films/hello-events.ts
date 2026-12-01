
import { look, press } from "../hero-capture.ts"
import { HERO_REPO } from "../hero-env.ts"
import { heroApi } from "../hero-fixture.ts"
import type { Film } from "../film/film.ts"
import { openPluginsSection, pluginFilm, resetTakeState, STORY_TITLE } from "./plugin-shared.ts"

function removeFiledStory(): void {
  const { issues = [] }: { issues?: { id: number; title: string }[] } = heroApi(["issue-list", "--repo", HERO_REPO])
  const copies = issues.filter((issue) => issue.title === STORY_TITLE)
  const filed = copies.length > 1 ? copies.reduce((a, b) => (b.id > a.id ? b : a)) : undefined
  if (!filed) return
  heroApi(["issue-delete", "--repo", HERO_REPO, "--id", String(filed.id)])
  console.log(`[film:hello-events] removed filed story #${filed.id}`)
}

const base = pluginFilm({
  name: "hello-events",
  rate: 2,
  storyboard: async (page) => {
    await press(page, "ctrl+a")
    await page.waitForTimeout(600)
    await press(page, ",")
    await look(page, "Settings", 15_000)
    await page.waitForTimeout(1_500)
    await openPluginsSection(page)
    await look(page, "examples.hello-events", 10_000)
    await page.waitForTimeout(4_000)

    heroApi(["issue-create", "--repo", HERO_REPO, "--title", STORY_TITLE])
    await page.waitForTimeout(4_000)

    await press(page, "h")
    await page.waitForTimeout(600)
    await press(page, "j")
    await page.waitForTimeout(1_500)
    await press(page, "k")
    await page.waitForTimeout(1_200)
    await press(page, "l")
    await look(page, "issue.changed", 10_000)
    await page.waitForTimeout(5_000)

    await press(page, "esc")
    await page.waitForTimeout(1_500)
  },
})

export const helloEvents: Film = {
  ...base,
  afterTake: async (): Promise<void> => {
    await resetTakeState()
    removeFiledStory()
  },
}

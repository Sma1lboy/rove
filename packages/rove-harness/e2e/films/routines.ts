
import { clickText, look, press, type as typeText } from "../hero-capture.ts"
import { heroApi } from "../hero-fixture.ts"
import type { Film } from "../film/film.ts"

const NEW_ROUTINE = {
  name: "Midday changelog sweep",
  prompt: "Summarize today's merges and update the changelog.",
} as const

function removeComposedRoutine(): void {
  type Automation = { id: string; name: string }
  const listed = (heroApi(["routine-list"]) as { automations?: Automation[] }).automations ?? []
  const composed = listed.find((automation) => automation.name === NEW_ROUTINE.name)
  if (!composed) {
    console.error(`[film:routines] the compose beat created nothing — nothing to clean up`)
    return
  }
  heroApi(["routine-delete", "--id", composed.id])
  console.log(`[film:routines] removed ${composed.id} — fixture restored to 3 routines`)
}

export const routines: Film = {
  name: "routines",
  async take(page, cue) {
    await page.waitForTimeout(800)
    await cue("open")
    await clickText(page, "Routines")
    await look(page, "ROUTINES", 15_000)
    await page.waitForTimeout(4_000)

    await press(page, "j")
    await page.waitForTimeout(2_400)
    await press(page, "j")
    await page.waitForTimeout(2_800)

    await press(page, "e")
    await page.waitForTimeout(1_800)
    await press(page, "e")
    await page.waitForTimeout(1_800)
    await press(page, "k", "k")
    await page.waitForTimeout(1_200)

    await press(page, "n")
    await look(page, "New routine", 10_000)
    await page.waitForTimeout(1_200)
    await typeText(page, NEW_ROUTINE.name)
    await press(page, "tab")
    await page.waitForTimeout(1_000)
    await press(page, "tab")
    await press(page, "tab")
    await page.waitForTimeout(800)
    await typeText(page, NEW_ROUTINE.prompt)
    await page.waitForTimeout(1_000)

    await press(page, "tab")
    await page.waitForTimeout(1_200)
    await press(page, "right")
    await page.waitForTimeout(600)
    await press(page, "up", "up", "up")
    await page.waitForTimeout(1_800)
    await press(page, "right", "right", "right")
    await page.waitForTimeout(600)
    await press(page, "down")
    await page.waitForTimeout(1_400)
    await press(page, "up")
    await page.waitForTimeout(2_200)

    await press(page, "tab")
    await page.waitForTimeout(800)
    await press(page, "enter")
    await look(page, NEW_ROUTINE.name, 10_000)
    await page.waitForTimeout(5_000)
    await cue("end")
  },
  afterTake: removeComposedRoutine,
  cut: [{ from: "open", to: "end", rate: 3 }],
  out: { mp4: "docs/assets/routines.mp4", gif: "docs/assets/routines.gif" },
}

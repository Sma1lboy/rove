
import { look, press } from "../hero-capture.ts"
import { openModsSection, modFilm } from "./mod-shared.ts"

export const settingsDemo = modFilm({
  name: "settings-demo",
  rate: 2,
  storyboard: async (page) => {
    await press(page, "ctrl+a")
    await page.waitForTimeout(600)
    await press(page, ",")
    await look(page, "Settings", 15_000)
    await page.waitForTimeout(2_000)
    await openModsSection(page)
    await look(page, "examples.settings-demo", 10_000)
    await page.waitForTimeout(4_000)

    for (let step = 0; step < 5; step += 1) {
      await press(page, "j")
      await page.waitForTimeout(600)
    }
    await page.waitForTimeout(3_000)

    await press(page, "enter")
    await page.waitForTimeout(2_500)
    await press(page, "esc")
    await page.waitForTimeout(2_500)
  },
})

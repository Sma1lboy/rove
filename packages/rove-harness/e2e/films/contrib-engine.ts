
import { look, press } from "../hero-capture.ts"
import { openWorkspace, pickBackwards, pluginFilm } from "./plugin-shared.ts"

export const contribEngine = pluginFilm({
  name: "contrib-engine",
  rate: 2,
  storyboard: async (page) => {
    await openWorkspace(page)

    await press(page, "ctrl+e")
    await look(page, "fake-coder", 10_000)
    await page.waitForTimeout(4_000)

    await pickBackwards(page, 4)
    await page.waitForTimeout(4_000)
    await press(page, "esc")
    await page.waitForTimeout(1_500)
  },
})

import { join } from "node:path"
import type { Page } from "@playwright/test"
import { LONG } from "./fixture.ts"
import { type Run, bridgeCall, chat, comeBack, leave, must, pageUrl, row, taskApi, until } from "./harness.ts"
import { A, B, type Scenario, toList } from "./steps.ts"

type Rgb = readonly [number, number, number]
interface Paint {
  readonly want: Rgb
  readonly share: number
  readonly black: number
}

const parseRgb = (css: string): Rgb => {
  const [r = 0, g = 0, b = 0] = (css.match(/\d+(\.\d+)?/g) ?? []).map(Number)
  return [r, g, b]
}

async function screenPaint(page: Page): Promise<Paint | null> {
  const term = page.locator(".gespenst").filter({ visible: true }).first()
  const box = await term.boundingBox()
  if (!box || box.width < 50 || box.height < 50) return null
  const want = parseRgb(await term.evaluate((el) => getComputedStyle(el).getPropertyValue("--gespenst-terminal-background")))
  const png = (await page.screenshot({ clip: box })).toString("base64")
  const [share, black] = await page.evaluate(
    async ([png, want]) => {
      const image = new Image()
      image.src = `data:image/png;base64,${png}`
      await image.decode()
      const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d")!
      ctx.drawImage(image, 0, 0)
      const data = ctx.getImageData(0, 0, image.width, image.height).data
      let bg = 0
      let dark = 0
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!]
        if (Math.abs(r - want[0]) + Math.abs(g - want[1]) + Math.abs(b - want[2]) <= 6) bg++
        if (r + g + b < 24) dark++
      }
      const n = data.length / 4
      return [bg / n, dark / n]
    },
    [png, want] as const,
  )
  return { want, share, black }
}

async function painted(run: Run, what: string, light: boolean): Promise<void> {
  await run.step(`${what}: the terminal shows its ${light ? "light" : "dark"} theme background, not black`, async () => {
    await run.page.locator(".gespenst").filter({ visible: true }).first().waitFor({ timeout: 25_000 })
    let last: Paint | null = null
    const ok = await until(async () => {
      last = await screenPaint(run.page)
      const lum = last ? (last.want[0] + last.want[1] + last.want[2]) / 3 : 0
      return !!last && last.share > 0.6 && (light ? lum > 200 && last.black < 0.02 : lum < 80)
    }, 10_000)
    await run.page.screenshot({ path: join(run.w.out, `terminal-${what.replace(/\W+/g, "-")}.png`) })
    must(ok, `last read: ${JSON.stringify(last)}`)
  }, 40_000)
}

const setTheme = (run: Run, mode: "light" | "dark") => bridgeCall(run.w, "prefs.set", { key: "themeMode", value: mode })

export const TERM_PAINT: Scenario = {
  id: "phone-terminal-background",
  viewport: "phone",
  engine: "chromium",
  ci: true,
  async body(run) {
    const { page, w } = run
    await run.step("light theme, no opening wave over the terminal, sessions open on their terminal", async () => {
      await setTheme(run, "light")
      await bridgeCall(w, "prefs.set", { key: "sessionWave", value: false })
      await page.evaluate(() => {
        localStorage.setItem("rove.phoneChatFirst", "0")
        localStorage.setItem("rove.web.phoneView", "{}")
      })
    })
    await run.step(`cold start straight into ${A}`, async () => {
      const url = new URL(pageUrl(w))
      url.searchParams.set("task", chat(w, A).taskId)
      await page.goto(url.toString())
    })
    await painted(run, "cold start", true)

    const { taskId } = taskApi(w, ["add", "--repo", w.a.repo, "--no-parent", "--title", "Fresh shell", "--command", "sh", "--start"]) as {
      taskId: string
    }
    await toList(run)
    await run.step("tap the session that was just made", () => row(page, "Fresh shell").click())
    await painted(run, "new session", true)

    await run.step("the phone goes to the home screen and back", async () => {
      await leave(page, false)
      await Bun.sleep(2000)
      await comeBack(page, false)
    })
    await painted(run, "back from the home screen", true)

    await run.step("switch to the dark theme", () => setTheme(run, "dark"))
    await painted(run, "dark theme", false)
    await run.step("switch back to the light theme", () => setTheme(run, "light"))
    await painted(run, "light theme again", true)

    for (const title of [A, B, LONG]) {
      await toList(run)
      await run.step(`open ${title}`, () => row(page, title).click())
      await painted(run, title, true)
    }
    await setTheme(run, "dark")
    await bridgeCall(w, "prefs.set", { key: "sessionWave", value: true })
    taskApi(w, ["delete", "--task-id", taskId, "--force"])
  },
}

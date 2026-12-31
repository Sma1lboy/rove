import type { Page } from "@playwright/test"
import { lessonAt } from "./lesson.ts"
import { markColor, marksIn } from "./picture.ts"
import { askedIn } from "./sent.ts"
import { type Marked, button, tools } from "./tools.ts"

interface Seat extends Marked {
  readonly at: ReturnType<Page["locator"]>
}

interface Walk {
  readonly visit: (url: string, task: string, path: string, phone: boolean) => Promise<Seat>
  readonly send: (seat: Seat) => Promise<Buffer[]>
  readonly shot: (page: Page, name: string) => Promise<void>
  readonly check: (what: string, ok: boolean, detail?: unknown) => void
  readonly outside: () => string
}

export const fallbackParts = ({ visit, send, shot, check, outside }: Walk) => {
  async function marked(url: string, task: string): Promise<Seat> {
    const seat = await visit(url, task, "/scene", false)
    const m = tools(seat)
    await m.until("the scene", async () => (await m.rect("#gl")).height > 0)
    await m.begin()
    await (await m.frame()).evaluate(() => document.querySelector("#gl")!.scrollIntoView({ block: "center", behavior: "instant" }))
    await m.rest()
    await m.circle("#gl", [100, 40])
    return seat
  }

  return {
    async still(url: string, task: string) {
      const seat = await marked(url, task)
      const m = tools(seat)
      await seat.page.mouse.wheel(0, 2600)
      await m.rest()
      await seat.page.evaluate(() => Reflect.set(window, "__roveStill", true))
      const b = await m.box()
      const color = await markColor(seat.page)
      const toast = seat.page.getByText("1 of your marks did not get into the pictures").first()
      const [pictures, said] = await Promise.all([send(seat), toast.waitFor().then(() => true, () => false)])
      const seen = await Promise.all(pictures.map((png) => marksIn(seat.page, png, color)))
      check("a shared screen that stops changing still sends the whole view, and says a mark is missing", (await m.top()) > 2600 && seen.length === 1 && Math.abs(seen[0]!.height - b.height) <= 1 && said, [seen, b, said])
      return seat
    },

    async fallback(url: string, task: string) {
      const seat = await marked(url, task)
      const { page } = seat
      const m = tools(seat)
      const ink = await markColor(page)
      const green = async (pictures: Buffer[]) => (await Promise.all(pictures.map((png) => marksIn(page, png, "rgb(10, 125, 79)")))).map((one) => one.marked)
      const drawnIn = async (pictures: Buffer[]) => (await Promise.all(pictures.map((png) => marksIn(page, png, ink)))).reduce((sum, one) => sum + one.marked, 0)
      const onScreen = (await green([await page.screenshot()]))[0] ?? 0
      const webkit = page.context().browser()?.browserType().name() === "webkit"
      if (onScreen === 0) console.log("  this browser leaves the 3D scene blank on the screen itself")
      const asOnScreen = (seen: number) => (webkit && onScreen === 0 ? seen === 0 : seen > 20_000)
      const one = await send(seat)
      const [first, big] = [await green(one), await drawnIn(one)]
      check("a mark on a 3D scene that cannot be read is taken from the screen instead", first.length === 1 && asOnScreen(first[0]!) && (await askedIn(page)) === 1, [first, onScreen, await askedIn(page)])
      await m.begin()
      await m.circle("#gl", [60, 30])
      const two = await send(seat)
      const [second, small] = [await green(two), await drawnIn(two)]
      check("the next one does not ask again", second.length === 1 && asOnScreen(second[0]!) && (await askedIn(page)) === 1, [second, await askedIn(page)])
      check("and shows the page as it is now, with the new mark and not the old one", small > 80 && small < big * 0.85, [big, small])
      await page.evaluate(() => {
        for (const track of (Reflect.get(window, "__roveStream") as MediaStream).getTracks()) track.stop()
        Reflect.set(window, "__roveRefuse", true)
      })
      await m.begin()
      await m.circle("#gl", [60, 30])
      const toast = page.getByText("Not in the picture: a 3D scene.").first()
      const [third, said] = await Promise.all([send(seat), toast.waitFor().then(() => true, () => false)])
      const drawn = await Promise.all(third.map((png) => marksIn(page, png, "rgb(10, 125, 79)")))
      const color = await markColor(page)
      const marks = await Promise.all(third.map((png) => marksIn(page, png, color)))
      check("refused, the drawn picture is sent and what it lacks is named", said && drawn.length === 1 && drawn[0]!.marked < 100 && marks[0]!.marked > 80 && (await askedIn(page)) === 2, [said, drawn, marks, await askedIn(page)])
      await shot(page, "named")
      return seat
    },

    async closed(_: string, task: string) {
      const seat = await visit(outside(), task, "/", false)
      const { page } = seat
      await page.waitForTimeout(1500)
      await button(page, "Mark up this page").click()
      const b = (await seat.at.boundingBox())!
      await page.mouse.move(b.x + 200, b.y + 200)
      await page.mouse.wheel(0, 300)
      const said = page.getByText("This page can't scroll while you mark it up")
      check("a page Rove cannot reach into says that it will not scroll", await said.waitFor().then(() => true, () => false))
      await page.mouse.down()
      await page.mouse.move(b.x + 300, b.y + 260, { steps: 4 })
      await page.mouse.up()
      check("it can still be drawn on", (await page.locator("section[data-kind='browser'] svg path[d*='L']").filter({ visible: true }).count()) > 0)
      await shot(page, "no-channel")
      const one = await send(seat)
      await button(page, "Mark up this page").click()
      const two = await send(seat)
      check("its pictures come from the screen, and the browser asks once for both", one.length === 1 && two.length === 1 && (await askedIn(page)) === 1, [one.length, two.length, await askedIn(page)])
      await page.mouse.move(b.x + 200, b.y + 200)
      await page.mouse.wheel(0, 300)
      await page.waitForTimeout(500)
      const frame = page.frames().find((one) => one.url().startsWith(lessonAt("/")))
      check("and scrolls again once marking stops", ((await frame?.evaluate(() => scrollY)) ?? 0) > 0)
      return seat
    },
  }
}

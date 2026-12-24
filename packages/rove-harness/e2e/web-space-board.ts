import { chromium, webkit } from "@playwright/test"
import { releaseBoardPage } from "../../rove-api/src/cli/api/spaces/release-board.ts"
import { step } from "./steps.ts"

const LONG = "Alexandra Montgomery-Fitzgerald"
const SHOTS = process.env.ROVE_SPACE_BOARD_SHOTS
let failed = 0
const check = (what: string, ok: boolean, saw: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok ? "" : `: ${JSON.stringify(saw)}`}`)
  if (!ok) failed++
}

function rove(names: readonly string[]) {
  const rows = new Map(
    [["Ship the new release", "todo"], ["Write the release notes", "doing"], ["Check the installer on Windows", "review"], ["Update the docs", "done"]].map(
      ([title, column], i) => [`card/${i}`, { key: `card/${i}`, value: { title, column }, by: { name: names[i % names.length] } }] as const,
    ),
  )
  const hear: Array<() => void> = []
  const list = (prefix: string) => [...rows.values()].filter((row) => row.key.startsWith(prefix))
  const set = async (key: string, value: unknown) => {
    rows.set(key, { key, value, by: { name: names[0] } } as never)
    for (const tell of hear) tell()
  }
  Object.assign(window, {
    rove: {
      ready: Promise.resolve(),
      me: { role: "owner" },
      theme: { mode: "light", colors: { paper: "#ffffff", inset: "#f5f3ef", line: "#e3dfd7", ink: "#26241f", subtle: "#807a6f", accent: "#c15f3c" }, on() {} },
      data: {
        get: (key: string) => rows.get(key),
        set,
        update: (key: string, change: (value: unknown) => unknown) => set(key, change(rows.get(key)?.value)),
        on: (prefix: string, fn: (rows: unknown[]) => void) => {
          hear.push(() => fn(list(prefix)))
          fn(list(prefix))
        },
      },
    },
  })
}

const browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
const added = { en: ["Review", "Testing", "Ready", "Later"], zh: ["评审", "测试", "可以发布", "以后再说"] }
for (const lang of ["en", "zh"] as const)
  for (const width of [1280, 700, 390]) {
    const at = `${lang}, ${width} wide`
    const page = await browser.newPage({ viewport: { width, height: 720 } })
    const extra = added[lang].map((name, i) => `[${JSON.stringify(["review", "testing", "ready", "later"][i])}, ${JSON.stringify(name)}],`).join("")
    const html = releaseBoardPage("Release board", lang).replace('    ["done",', `    ${extra}\n    ["done",`)
    await page.setContent(html.replace("<meta charset", `<script>(${rove})(${JSON.stringify(["Sam", LONG])})</script><meta charset`))
    await page.locator("article").first().waitFor()
    const names = await page.locator(".by").evaluateAll((all) =>
      all.map((el) => ({ name: el.textContent, wide: el.clientWidth, cut: el.scrollWidth > el.clientWidth, dots: getComputedStyle(el).textOverflow })),
    )
    check(`${at}: a short name is whole`, names.filter((n) => n.name === "Sam").every((n) => !n.cut), names)
    check(`${at}: a long name ends in dots after a few letters`, names.filter((n) => n.name !== "Sam").every((n) => !n.cut || (n.dots === "ellipsis" && n.wide >= 36)), names)
    const out = await page.locator("article").evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth).length)
    check(`${at}: nothing sticks out of a card`, out === 0, out)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${lang}-${width}.png` })
    const rows = await page.locator("section").evaluateAll((all) => new Set(all.map((el) => el.getBoundingClientRect().top)).size)
    check(`${at}: ${width > 500 ? "one row" : "one column under the other"}`, rows === (width > 500 ? 1 : 7), rows)
    if (width > 500) {
      const place = () => page.locator("main").evaluate((el) => Math.round(el.scrollLeft))
      await page.locator("main").evaluate((el) => el.scrollTo(1e6, 0))
      const before = await place()
      check(`${at}: the row slides`, before > 0, before)
      const cards = page.locator("section").last().locator("article")
      await cards.first().locator("select").selectOption("later")
      await page.locator("section").nth(5).locator("article").waitFor()
      check(`${at}: moving a card keeps the place`, (await place()) === before, [before, await place()])
      await page.evaluate(() => (window as never as { rove: { data: { set: (key: string, value: unknown) => void } } }).rove.data.set("card/new", { title: "From someone else", column: "done" }))
      await cards.getByText("From someone else").waitFor()
      check(`${at}: a change from someone else keeps the place`, (await place()) === before, [before, await place()])
    }
    await page.close()
  }
for (const lang of ["en", "zh"] as const)
  for (const width of [1280, 700]) {
    const at = `${lang}, ${width} wide, the board as it comes`
    const page = await browser.newPage({ viewport: { width, height: 720 } })
    const html = releaseBoardPage("Release board", lang)
    await page.setContent(html.replace("<meta charset", `<script>(${rove})(${JSON.stringify(["Sam", LONG])})</script><meta charset`))
    await page.locator("article").first().waitFor()
    const slides = await page.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth)
    check(`${at}: fits without sliding`, slides === 0, slides)
    const feet = await page.locator("article > div").evaluateAll((all) =>
      all.map((el) => {
        const name = el.querySelector(".by") as Element
        const [by, menu, remove] = [name, el.querySelector("select"), el.querySelector("button")].map((one) => (one as Element).getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect]
        const words = document.createRange()
        words.selectNodeContents(name)
        const style = getComputedStyle(el)
        const needs = Number.parseFloat(getComputedStyle(name).paddingLeft) + words.getBoundingClientRect().width + Number.parseFloat(style.columnGap) + remove.right - menu.left
        const spare = Math.round((el.getBoundingClientRect().width - needs) * 10) / 10
        return { name: name.textContent, spare, cut: name.scrollWidth > name.clientWidth, one: by.bottom > menu.top + 1, together: Math.abs(menu.top - remove.top) < 1 }
      }),
    )
    check(`${at}: a short name is whole`, feet.every((foot) => foot.name !== "Sam" || !foot.cut), feet)
    check(`${at}: the column menu and Remove stay on one line`, feet.every((foot) => foot.together), feet)
    check(`${at}: the foot of a card is one line where it fits`, feet.every((foot) => Math.abs(foot.spare) < 1 || foot.one === foot.spare > 0), feet)
    if (width === 1280) check(`${at}: a short name leaves it on one line`, feet.every((foot) => foot.name !== "Sam" || foot.one), feet)
    console.log(`  spare: ${feet.map((foot) => foot.spare).join(", ")}`)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${lang}-${width}-three.png` })
    await page.close()
  }
await browser.close()
console.log(failed ? `${failed} failed` : "space board: all steps passed")
process.exit(failed ? 1 : 0)

import { execFileSync } from "node:child_process"
import { type Page, chromium, webkit } from "@playwright/test"
import { openWebSite } from "./web-site.ts"

const [name, engine, mode] = [process.argv[2], process.argv[3], process.argv[4]]
const keys = mode === "keys"
const site = await openWebSite()
const kind = engine === "webkit" ? webkit : chromium
const calm = process.env.ROVE_FIND_FRESH === "1"
const states = calm ? ["fresh"] : ["fresh", "after 5 s", "reply growing"]
const hows = keys ? ["ctrl+f"] : calm ? ["find", "focus"] : ["find", "shift+tab", "focus"]
const jobs = [1, 2, 3, 4, 5, 6, 7, 8].slice(0, Number(process.argv[5] ?? 5)).flatMap((n) => [true, false].flatMap((phone) => states.flatMap((state) => hows.map((how) => ({ n, phone, state, how })))))
const late = (ms: number) => new Promise<"late">((done) => setTimeout(() => done("late"), ms))

async function one(page: Page, job: (typeof jobs)[number]) {
  const { phone, state, how } = job
  await page.goto(`${site.origin}/demo.html?bots&rich`)
  await page.getByRole("button", { name: "Alfred" }).filter({ visible: true }).first().click()
  const chat = page.locator('[data-tp-part="transcript"]').filter({ visible: true })
  const words = chat.locator('[data-tp-part="entry"][data-role="user"]').last().locator('[data-tp-part="entry-text"] p').first()
  await words.waitFor()
  if (state !== "fresh") await page.waitForTimeout(5000)
  const thread = chat.locator('[data-tp-part="transcript-thread"]')
  const below = () => thread.evaluate((el) => Math.round(el.scrollHeight - el.clientHeight - el.scrollTop))
  if (state === "reply growing")
    await thread.evaluate((el) => {
      const last = [...el.querySelectorAll('[data-tp-part="entry"]')].at(-1)!
      const p = last.appendChild(document.createElement("p"))
      let i = 0
      setInterval(() => p.append(i++ % 8 ? " more words" : document.createElement("br")), 30)
    })
  if (state === "reply growing") await page.waitForTimeout(700)
  const start = await below()
  await page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLElement>('[data-tp-part="transcript-thread"]')].find((e) => e.clientHeight)!
    const far = { most: 0 }
    Reflect.set(window, "__far", far)
    el.addEventListener("scroll", () => (far.most = Math.max(far.most, el.scrollHeight - el.clientHeight - el.scrollTop)), true)
  })
  const text = (await words.textContent())!.trim()
  if (how === "ctrl+f") {
    await page.bringToFront()
    execFileSync("xdotool", ["key", "ctrl+f"])
    await page.waitForTimeout(400)
    execFileSync("xdotool", ["type", "--delay", "25", text])
    await page.waitForTimeout(500)
    execFileSync("xdotool", ["key", "shift+Return"])
  } else if (how === "find")
    await page.evaluate((text) => (window as unknown as { find(...a: unknown[]): boolean }).find(text, false, true, true), text)
  else if (how === "focus") await words.evaluate((el) => (el.closest('[data-tp-part="entry"]')!.querySelector("button") as HTMLElement).focus())
  else {
    await chat.locator('[data-tp-part="entry"][data-role="assistant"]').last().locator("button").first().evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    for (let i = 0; i < 25; i++) await page.keyboard.press(process.platform !== "linux" && engine === "webkit" ? "Alt+Shift+Tab" : "Shift+Tab")
  }
  await page.waitForTimeout(1000)
  const far = await page.evaluate(() => Math.round((Reflect.get(window, "__far") as { most: number }).most))
  const end = await below()
  const focus = await page.evaluate(() => { const el = document.activeElement; const box = el?.getBoundingClientRect(); return `${el?.tagName} ${Math.round(box?.top ?? 0)}` })
  console.log(`FIND ${JSON.stringify({ name, engine, ...job, start, far, end, focus, client: await thread.evaluate((el) => el.clientHeight) })}`)
}

const queue = [...jobs]
await Promise.all(
  Array.from({ length: keys || calm ? 1 : 3 }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const browser = await kind.launch({ headless: !keys })
      const context = await browser.newContext(job.phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: !keys } : { viewport: { width: 1200, height: 800 } })
      const page = await context.newPage()
      page.setDefaultTimeout(12_000)
      const how = await Promise.race([one(page, job).then(() => "ok", (err) => String(err).split("\n")[0]), late(40_000)])
      if (how !== "ok") console.log(`BAD ${JSON.stringify({ name, engine, ...job, how })}`)
      if (keys && job.n === 1) try { execFileSync("import", ["-window", "root", `${process.env.WALK_OUT ?? "/tmp"}/${name}-${job.phone}-${job.state.replaceAll(" ", "-")}.png`]) } catch {}
      await Promise.race([browser.close().catch(() => {}), late(8000)])
    }
  }),
)
site.close()
process.exit(0)

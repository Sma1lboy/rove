import { type Page, chromium, webkit } from "@playwright/test"
import { touching } from "./find-browser.ts"
import { openWebSite } from "./web-site.ts"

const [name, engine] = [process.argv[2], process.argv[3]]
const site = await openWebSite()
const say = (row: object) => console.log(`FOLLOW ${JSON.stringify({ name, engine, ...row })}`)

async function walk(page: Page, phone: boolean, kind: "bot" | "group") {
  await page.goto(`${site.origin}/demo.html?bots&rich`)
  await page.getByRole("button", { name: kind === "bot" ? "Alfred" : "Release planning" }).filter({ visible: true }).first().click()
  const chat = page.locator(kind === "bot" ? '[data-tp-part="transcript-thread"]' : "[data-group-chat] [data-quote-to]").filter({ visible: true })
  const one = kind === "bot" ? '[data-tp-part="entry"]' : "[data-msg]"
  await chat.locator(one).last().waitFor()
  await page.waitForTimeout(5000)
  const rest = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))))
  const below = () => chat.evaluate((el) => Math.round(el.scrollHeight - el.clientHeight - el.scrollTop))
  const reset = async () => {
    await chat.evaluate((el) => {
      for (const added of el.querySelectorAll("[data-added]")) added.remove()
    })
    await rest()
    await page.waitForTimeout(400)
    await chat.evaluate((el) => {
      el.dispatchEvent(new WheelEvent("wheel", { deltaY: -200, bubbles: true }))
      el.scrollTop -= 200
    })
    await rest()
    for (let i = 0; i < 2; i++) {
      await chat.evaluate((el) => {
        el.scrollTop = el.scrollHeight
      })
      await rest()
    }
  }
  const client = await chat.evaluate((el) => el.clientHeight)
  for (const how of ["one frame", "one frame, view moved", "two frames"])
    for (const [shrink, grow] of [[200, 0], [200, 100], [200, 500], [900, 0], [900, 100], [900, 1100], [900, 2500], [0, 200], [0, 900]] as const) {
      await reset()
      const ready = await below()
      await chat.evaluate(
        async (el, { one, how, shrink, grow }) => {
          const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))))
          const all = [...el.querySelectorAll(one)]
          const block = (to: Element, px: number) => {
            const added = document.createElement("div")
            added.dataset.added = ""
            added.style.height = `${px}px`
            to.append(added)
            return added
          }
          const above = block(all.at(-3)!, shrink)
          await frames()
          above.remove()
          const end = el.scrollHeight - el.clientHeight
          if (how === "two frames") await new Promise(requestAnimationFrame)
          block(all.at(-1)!, grow)
          if (how === "one frame, view moved" && shrink) el.scrollTop = end
          await frames()
        },
        { one, how, shrink, grow },
      )
      await rest()
      const lost = await below()
      say({ phone, kind, want: "end", what: `${how}: -${shrink} +${grow}`, ready, below: lost, client })
      if (lost > 1) {
        const button = page.locator("[data-group-chat]").getByRole("button", { name: /latest/i }).filter({ visible: true }).first()
        const pressed = await button.click({ timeout: 4000 }).then(() => true, () => false)
        await page.waitForTimeout(500)
        const back = await below()
        await chat.evaluate((el, one) => {
          const added = document.createElement("div")
          added.dataset.added = ""
          added.style.height = "250px"
          ;[...el.querySelectorAll(one)].at(-1)!.append(added)
        }, one)
        await rest()
        say({ phone, kind, want: "end", what: "to latest, then +250", ready: back, below: pressed ? Math.max(back, await below()) : 9999, client })
      }
    }
  const growing = (on: boolean) =>
    chat.evaluate((el, { one, on }) => {
      clearInterval(Reflect.get(window, "__more"))
      const last = [...el.querySelectorAll(one)].at(-1)!
      if (on) Reflect.set(window, "__more", setInterval(() => last.append(Object.assign(document.createElement("p"), { textContent: "more", dataset: {} })), 20))
      else for (const p of [...last.querySelectorAll(":scope > p")]) if (p.textContent === "more") p.remove()
    }, { one, on })
  const reader = async (what: string, act: () => Promise<unknown>) => {
    await reset()
    const ready = await below()
    await growing(true)
    await page.waitForTimeout(150)
    await act()
    await page.waitForTimeout(700)
    say({ phone, kind, want: "up", what, ready, below: await below(), client })
    await growing(false)
  }
  const jump = (px: number) => chat.evaluate((el, px) => void (el.scrollTop -= px), px)
  for (const px of [150, 300, 500, 1200]) await reader(`moved up ${px} by the browser`, () => jump(px))
  await chat.evaluate((el) => ((el as HTMLElement).tabIndex = -1))
  await reader("Shift+Tab", async () => {
    await chat.locator(one).last().evaluate((el) => {
      const at = [...el.querySelectorAll<HTMLElement>("button, a[href]")].find((b) => b.getClientRects().length) ?? (el as HTMLElement)
      at.tabIndex = 0
      at.focus({ preventScroll: true })
    })
    for (let i = 0; i < 20; i++) await page.keyboard.press("Shift+Tab")
  })
  if (!phone) {
    const box = (await chat.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + 200)
    await reader("wheel up", async () => {
      for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -50)
    })
  } else {
    const touch = await touching(page)
    await reader("finger", async () => {
      await touch("touchStart", { x: 200, y: 300 })
      for (let y = 310; y <= 480; y += 10) {
        await touch("touchMove", { x: 200, y })
        if (engine === "webkit") await jump(10)
        await page.waitForTimeout(16)
      }
      await touch("touchEnd")
    })
  }
}

const good = new Map<boolean, number>()
await Promise.all([true, false].map(async (phone) => {
  for (const kind of ["group", "group", "group", "group", "group"] as const) {
    if ((good.get(phone) ?? 0) > 2) break
    const browser = await (engine === "webkit" ? webkit : chromium).launch()
    const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1200, height: 800 } })
    const page = await context.newPage()
    page.setDefaultTimeout(12_000)
    await walk(page, phone, kind).then(() => good.set(phone, (good.get(phone) ?? 0) + 1)).catch((err) => console.log(`BAD ${name} ${engine} ${phone} ${kind} ${String(err).split("\n")[0]}`))
    await Promise.race([browser.close().catch(() => {}), new Promise((done) => setTimeout(done, 8000))])
  }
}))
site.close()
process.exit(0)

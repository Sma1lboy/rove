import type { Page } from "@playwright/test"
import { tellCrashes } from "./crash/why-stuck.ts"
import { engine, touching, whereStopped } from "./browser.ts"
import { step } from "./steps.ts"
import { backSwipe } from "./web-back-swipe.ts"
import { fileBack } from "./web-file-back.ts"
import { askingBar } from "./web-asking-bar.ts"
import { insideChat } from "./web-inside-chat.ts"
import { phoneAddress } from "./web-phone-address.ts"
import { phoneEnds, terminalEnd } from "./web-phone-ends.ts"
import { chatTaps } from "./web-phone-taps.ts"
import { openWebSite } from "./web-site.ts"
import { ONE_LOOK, swipeBreaks } from "./web-swipe-breaks.ts"
import { newPicks } from "./web-new-picks.ts"
import { urlBar } from "./web-url-bar.ts"

const STEP_MS = 10_000
const DRAFT = "Retry failed charges with exponential backoff"

const site = await openWebSite(process.env.ROVE_PHONE_TABS_URL)
const origin = site.origin

const failures: string[] = []
const check = (ok: boolean, what: string) => {
  step()
  if (!ok) failures.push(what)
}
const tabs = (page: Page) => page.locator("[data-phone-tabs]")
const tab = (page: Page, id: string) => page.locator(`[data-phone-tabs] [data-tab="${id}"]`)
const current = (page: Page) => page.locator('[data-phone-tabs] [aria-current="page"]').getAttribute("data-tab")
const top = (page: Page, css: string) =>
  page.locator(css).filter({ visible: true }).first().evaluate((el) => el.getBoundingClientRect().top)
const keys = (page: Page) => page.locator(".term-keys").filter({ visible: true })
const field = (page: Page, name: string) => page.locator(`form [data-field="${name}"]`)

interface Play {
  id: string
  wrong: string
}
const plays = (page: Page) => page.evaluate(() => Reflect.get(window, "tabPlays") as Play[])
const watchPlays = () => {
  const seen: Play[] = []
  Reflect.set(window, "tabPlays", seen)
  const inspect = (copy: HTMLElement) => {
    const button = copy.closest("[data-tab]") as HTMLElement
    const icon = button.querySelector("svg") as SVGSVGElement
    const badge = copy.nextElementSibling
    const paths = [...copy.querySelectorAll("path")]
    const drawn = new Set(paths.map((path) => path.getAttribute("d")))
    const runs = copy.getAnimations({ subtree: true })
    const poses = new Set<string>()
    const spots = new Set([JSON.stringify(badge?.getBoundingClientRect())])
    for (const at of [0, 90, 180, 270, 360]) {
      for (const run of runs) run.currentTime = at
      poses.add([copy, ...copy.querySelectorAll("span")].map((el) => getComputedStyle(el).transform).join())
      spots.add(JSON.stringify(badge?.getBoundingClientRect()))
    }
    for (const run of runs) run.currentTime = 0
    const [from, to] = [icon, copy].map((el) => el.getBoundingClientRect())
    const wrong = [
      [...icon.children].some((path) => !drawn.has(path.getAttribute("d"))) && "part of it is missing",
      paths.some((path) => getComputedStyle(path).visibility !== "visible") && "the moving copy is hidden",
      getComputedStyle(icon).visibility !== "hidden" && "it shows twice",
      Math.abs(from.left - to.left) + Math.abs(from.top - to.top) > 0.5 && "it jumps when it starts",
      poses.size < 4 && `only ${poses.size} poses`,
      spots.size > 1 && "its badge moves",
    ].filter(Boolean)
    seen.push({ id: button.dataset.tab ?? "", wrong: wrong.join(", ") })
  }
  new MutationObserver((changes) => {
    for (const { addedNodes } of changes)
      for (const node of addedNodes) if (node instanceof HTMLElement && node.dataset.tabPlay) inspect(node)
  }).observe(document, { childList: true, subtree: true })
}

const status = (page: Page, kind: string) =>
  page.evaluate((kind) => {
    const demo = Reflect.get(window, "__roveDemo")
    const tasks = structuredClone(demo.answer("tasks.subscribe"))
    const row = tasks.tasks.find((task: { id: string }) => task.id === "T-WAIT")
    row.tabStatus["tab-1"] = { ...row.tabStatus["tab-1"], kind, state: kind === "running" ? "running" : "turn_complete" }
    demo.put("tasks.subscribe", tasks)
    demo.push("tasks", tasks)
  }, kind)

const lightDot = async (page: Page) => {
  await page.evaluate(() => {
    const demo = Reflect.get(window, "__roveDemo")
    demo.put("routine.list", { ...demo.answer("routine.list"), automations: [] })
    demo.put("connectors.chat", {
      connectors: [{ id: "lark", connected: true, botTaskId: "B1", health: { state: "down", fault: "keychain" } }],
    })
    demo.push("connectors", {})
    for (const key of Object.keys(localStorage)) if (key.startsWith("rove.web.reply.")) localStorage.removeItem(key)
    document.dispatchEvent(new Event("visibilitychange"))
  })
  await page.locator('[data-tab="more"] [data-tab-dot]').waitFor()
}
const dotOn = (page: Page, id: string) =>
  page.evaluate((id) => {
    const real = document.querySelector("[data-tab-dot]") as HTMLElement
    const button = document.querySelector(`[data-phone-tabs] [data-tab="${id}"]`) as HTMLElement
    const icon = button.querySelector("svg") as SVGSVGElement
    const dot = icon.parentElement?.appendChild(real.cloneNode()) as HTMLElement
    const pill = document.querySelector("[data-tab-pill] > span")?.getBoundingClientRect() as DOMRect
    const [d, i, b, c] = [dot, icon, button, button.lastElementChild as Element].map((el) => el.getBoundingClientRect())
    dot.remove()
    const r = pill.height / 2
    const right = b.left + b.width / 2 + pill.width / 2
    const x = d.left + d.width / 2 - (right - r)
    const y = d.top + d.height / 2 - (pill.top + r)
    if (d.left < i.right && d.top < i.bottom) return "covers the icon"
    if (Math.hypot(Math.max(x, 0), y) + d.width / 2 > r) return "crosses the edge of the selected pill"
    if (d.bottom > c.top) return "touches the caption"
    return ""
  }, id)

const browser = tellCrashes(await engine.launch())
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  await page.addInitScript(watchPlays)
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("payments-api").first().waitFor()

  try {
    check((await current(page)) === "sessions", "the home list does not light Sessions")
    const barTop = await top(page, "[data-phone-tabs]")
    check((await tab(page, "more").getAttribute("aria-label")) === "More, 2", "the More tab lost the routines that need you")
    const captions = await page.locator("[data-phone-tabs] [data-tab]").evaluateAll((all) => all.map((el) => (el as HTMLElement).innerText.split("\n").at(-1)))
    check(captions.join() === "Sessions,Bots,New,Inbox,More", `the tabs are not named: ${captions}`)

    check((await plays(page)).length === 0, "a tab icon plays without a tap")
    for (const id of ["sessions", "bots", "new", "inbox", "more"]) {
      await tab(page, id).click()
      const play = (await plays(page)).at(-1)
      check(play?.id === id && !play.wrong, `the ${id} icon: ${play?.id === id ? play.wrong : "did not play"}`)
    }
    await tab(page, "sessions").dblclick()
    await page.locator("[data-tab-play]").first().waitFor({ state: "detached" })
    const hidden = await page.locator("[data-phone-tabs] svg").evaluateAll((all) => all.filter((el) => getComputedStyle(el).visibility === "hidden").length)
    check(!hidden, "a tab icon stays hidden after it played")
    const before = (await plays(page)).length
    await tab(page, "bots").evaluate((el) => (el as HTMLElement).click())
    await page.emulateMedia({ reducedMotion: "reduce" })
    await tab(page, "sessions").click()
    check((await plays(page)).length === before, "a tab icon plays when the app moves by itself, or with reduced motion")
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await page.getByText("payments-api").first().waitFor()

    const slide = await page.evaluate(async () => {
      const pill = document.querySelector("[data-tab-pill]") as HTMLElement
      const lit = () => document.querySelector('[data-phone-tabs] [aria-current="page"]')?.getAttribute("data-tab")
      const from = pill.style.transform
      ;(document.querySelector('[data-phone-tabs] [data-tab="inbox"]') as HTMLElement).click()
      await null
      const [move] = pill.getAnimations()
      move?.pause()
      await new Promise((r) => requestAnimationFrame(r))
      const first = { to: pill.style.transform, lit: lit() }
      const lasts = Number(move?.effect?.getComputedTiming().duration ?? 0)
      const seen = new Set<number>()
      for (const part of [0, 0.1, 0.2, 0.4, 0.6]) {
        if (!move) break
        move.currentTime = lasts * part
        seen.add(Math.round(pill.getBoundingClientRect().left))
      }
      move?.finish()
      return { from, first, steps: lasts >= 100 ? seen.size : 0 }
    })
    check(
      slide.first.to !== slide.from && slide.first.lit === "sessions",
      "the tab pill waits for the new page to be drawn instead of setting off in the frame the tab is pressed",
    )
    check(slide.steps >= 4, `the tab pill jumped instead of sliding (${slide.steps} positions)`)
    await tab(page, "sessions").click()
    await page.getByText("payments-api").first().waitFor()

    await tab(page, "new").click()
    await page.locator("form textarea").waitFor()
    check((await current(page)) === "new", "the new session page does not light +")
    check((await top(page, "[data-phone-tabs]")) === barTop, "the tab bar moved on the new session page")
    check(
      !(await page.locator("main").getByRole("button", { name: "Sessions", exact: true }).filter({ visible: true }).count()),
      "the new session page still has a back button",
    )
    await page.locator("form textarea").fill(DRAFT)
    await field(page, "repo").click()
    await page.getByRole("option", { name: "payments-api" }).click()
    await field(page, "engine").click()
    await page.getByRole("option", { name: "Codex", exact: true }).click()
    await page.keyboard.press("Escape")
    await page.locator("[data-engine-panel]").waitFor({ state: "hidden" })
    const composerTop = await top(page, "form[data-composer], form textarea")

    for (const away of ["bots", "sessions"]) {
      await tab(page, away).click()
      await page.locator("form textarea").waitFor({ state: "hidden" })
      check((await current(page)) === away, `the ${away} tab does not light after pressing it`)
      await tab(page, "new").click()
      await page.locator("form textarea").waitFor()
      check((await page.locator("form textarea").inputValue()) === DRAFT, `going to ${away} and back lost the prompt`)
      check((await field(page, "repo").innerText()).includes("payments-api"), `going to ${away} and back lost the folder`)
      check((await field(page, "engine").innerText()).includes("Codex"), `going to ${away} and back lost the engine`)
      check((await top(page, "form[data-composer], form textarea")) === composerTop, `the composer moved after ${away}`)
    }

    const backs = () => page.locator("[data-nav=back]").filter({ visible: true }).count()
    await tab(page, "more").click()
    const routines = page.locator('[data-more-row="routines"]')
    await routines.waitFor()
    check((await current(page)) === "more", "the More page does not light More")
    check(!(await backs()), "the More page has a back button")
    check((await routines.innerText()).includes("2"), "the More page's Routines row lost its count")
    await routines.click()
    await routines.waitFor({ state: "hidden" })
    check((await current(page)) === "more", "a page opened from More does not light More")
    await page.locator("[data-nav=back]").filter({ visible: true }).click()
    await routines.waitFor()
    await page.locator('[data-more-row="archive"]').click()
    const sessions = page.locator("main h1", { hasText: "Sessions" })
    await sessions.waitFor()
    check(
      (await page.locator("main").getByRole("tab", { name: /^Archived/ }).getAttribute("aria-selected")) === "true",
      "Archived sessions on the More page does not open the archived sessions",
    )
    check((await current(page)) === "more", "Archived sessions opened from More does not light More")
    await page.locator("main").getByRole("tab", { name: /^Active/ }).click()
    const list = page.locator("main [data-row]")
    await list.first().waitFor()
    const cut = await list.first().evaluate((el) => {
      const card = el.parentElement as HTMLElement
      return card.scrollHeight - card.clientHeight
    })
    check(cut <= 1, `the Sessions list cuts off ${cut}px of its rows`)
    await page.locator("[data-nav=back]").filter({ visible: true }).click()
    await routines.waitFor()
    const moreTitleTop = await page.locator("main h1").first().evaluate((el) => el.getBoundingClientRect().top)

    await tab(page, "bots").click()
    const bots = page.locator("main h1", { hasText: "Bots" })
    await bots.waitFor()
    check(!(await backs()), "the Bots page has a back button")
    check(
      (await bots.evaluate((el) => el.getBoundingClientRect().top)) === moreTitleTop,
      "the Bots title does not sit where the More title does",
    )
    const primary = page.locator("[data-bottom-bar]:not([inert]) button")
    await primary.filter({ hasText: "New bot" }).waitFor()
    await page.locator("main").getByRole("tab", { name: "Groups" }).click()
    await primary.filter({ hasText: "New group" }).waitFor()

    await tab(page, "inbox").click()
    const inbox = page.locator("main h1", { hasText: "Inbox" })
    const review = page.locator("main").getByText("Document id", { exact: false }).first()
    await review.waitFor()
    check((await current(page)) === "inbox", "the Inbox page does not light Inbox")
    check(!(await backs()), "the Inbox page has a back button")
    const small = page.locator("[data-phone-head]")
    check((await small.getAttribute("data-phone-head")) === "large", "the Inbox opens with its title already in the top bar")
    await review.evaluate((el) => {
      let box = el.parentElement
      while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement
      const pad = document.createElement("div")
      pad.style.cssText = "flex:none;height:1200px"
      box?.append(pad)
      if (box) box.scrollTop = 200
    })
    await page.locator('[data-phone-head="small"]').waitFor()
    await review.evaluate((el) => {
      let box = el.parentElement
      while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement
      if (box) {
        box.scrollTop = 0
        box.lastElementChild?.remove()
      }
    })
    const unread = await page.locator("main [data-unread]").count()
    const touch = await touching(page)
    const drag = async (from: number, to: number, y: number, held?: () => Promise<void>) => {
      await touch("touchStart", { x: from, y })
      for (let i = 1; i <= 8; i++) {
        await touch("touchMove", { x: from + ((to - from) * i) / 8, y })
        await page.waitForTimeout(16)
      }
      await held?.()
      await touch("touchEnd")
      await page.waitForTimeout(350)
    }
    await review.evaluate((el) => el.scrollIntoView({ block: "center" }))
    const rowBox = await review.boundingBox()
    if (!rowBox) throw new Error("the Inbox row to swipe is not on screen")
    let moved = 0
    await drag(120, 330, rowBox.y + rowBox.height / 2, async () => {
      moved = ((await review.boundingBox())?.x ?? 0) - rowBox.x
    })
    check(moved > 40, `an Inbox row moved ${moved}px under a 210px swipe to the right`)
    check((await current(page)) === "inbox", "swiping an Inbox row right to put it off also left the Inbox")
    check(unread > 0, "the demo Inbox has nothing unread, so undoing Handle all proves nothing")
    const rows = await page.locator("main [data-inbox-row]").count()
    const handleAll = page.locator("[data-inbox-handle-all]")
    const bar = await handleAll.boundingBox()
    check(!!bar && bar.height >= 44 && bar.y > 844 * 0.6, "Handle all is not a 44px control in the lower part of the screen")
    check(!!bar && bar.x + bar.width / 2 > 195 && bar.width < 240, "Handle all is not a small control on the right")
    const lowest = await page.locator("main [data-phone-list]").filter({ visible: true }).evaluate((list) => {
      list.scrollTop = list.scrollHeight
      return Math.max(...[...list.querySelectorAll("[data-inbox-row]")].map((row) => row.getBoundingClientRect().bottom))
    })
    check(!!bar && bar.y - lowest >= 16, `at the end of the list Handle all sits ${bar ? bar.y - lowest : 0}px under the last row, under 16`)
    await handleAll.click()
    await page.waitForFunction((n) => document.querySelectorAll("main [data-inbox-row]").length < n, rows)
    await page.getByRole("button", { name: "Undo" }).click()
    await page.waitForFunction((n) => document.querySelectorAll("main [data-inbox-row]").length === n, rows)
    check((await page.locator("main [data-unread]").count()) === unread, "undoing Handle all changed the Inbox")
    await review.click()
    await inbox.waitFor({ state: "hidden" })
    await page.locator("[data-nav=back]").filter({ visible: true }).click()
    await inbox.waitFor()
    check((await current(page)) === "inbox", "back from a session opened in Inbox does not return to Inbox")
    await page.reload()
    await inbox.waitFor()
    check((await current(page)) === "inbox", "a reload on the Inbox page leaves it")

    await tab(page, "sessions").click()
    await page.getByText("Verify refund webhook signatures").first().click()
    await page.getByRole("button", { name: /^Views: / }).filter({ visible: true }).first().click()
    await page.getByText("Chat", { exact: true }).last().click()
    await page.locator("form[data-composer]").filter({ visible: true }).first().waitFor()
    check((await keys(page).count()) === 1, "a chat waiting at its engine's menu has no key row")
    check(!(await tabs(page).isVisible()), "the tab bar shows over the key row while the chat waits at a menu")
    const atMenu = await top(page, "form[data-composer]")

    await status(page, "idle")
    await keys(page).first().waitFor({ state: "hidden" })
    await tabs(page).waitFor()
    const answered = await top(page, "form[data-composer]")
    check(answered === atMenu, `the composer moved from ${atMenu} to ${answered} when the menu was answered`)

    await status(page, "running")
    await page.waitForTimeout(300)
    check(!(await keys(page).count()), "a running chat shows the key row")
    check(await tabs(page).isVisible(), "a running chat lost the tab bar")
  } catch (err) {
    failures.push(`phone: ${whereStopped(err)}`)
  }
  await context.close()

  failures.push(...(await backSwipe(browser, origin, process.env.ROVE_BACK_SWIPE_SHOTS)))
  failures.push(...(await swipeBreaks(browser, origin, undefined, ONE_LOOK)))
  failures.push(...(await fileBack(browser, origin, [{ width: 390, full: false }])))
  failures.push(...(await askingBar(browser, origin)))
  failures.push(...(await insideChat(browser, origin)))
  failures.push(...(await phoneAddress(browser, origin)))
  failures.push(...(await chatTaps(browser, origin)))
  failures.push(...(await urlBar(browser, origin)))
  failures.push(...(await newPicks(browser, origin)))

  const visit = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const fresh = await visit.newPage()
  fresh.setDefaultTimeout(STEP_MS)
  try {
    await fresh.goto(`${origin}/demo.html?bots`)
    await fresh.getByText("payments-api").first().waitFor()
    await fresh.evaluate(() => {
      const demo = Reflect.get(window, "__roveDemo")
      const github = demo.answer("github.status")
      demo.put("github.status", { status: { ...github.status, account: null, login: null } })
      demo.put("phone.list", { phones: [] })
      demo.put("connectors.chat", { connectors: [{ id: "lark", connectable: true, connected: false }] })
      demo.put("e2b.status", { key: "env", github: null })
      for (const key of Object.keys(localStorage)) if (key.startsWith("rove.web.reply.")) localStorage.removeItem(key)
      demo.load.set("slow")
    })
    await tab(fresh, "more").click()
    await fresh.getByText("Connectors", { exact: true }).last().click()
    const phone = fresh.locator('[data-pick="phone"]')
    await phone.waitFor()
    const seen = await phone.boundingBox()
    await fresh.locator('[data-pick="e2b"]', { hasText: "Connected" }).waitFor()
    const x = (seen?.x ?? 0) + 24
    const y = (seen?.y ?? 0) + (seen?.height ?? 0) / 2
    await fresh.touchscreen.tap(x, y)
    await fresh.locator('[data-connector="phone"]').waitFor({ timeout: 3000 }).catch(() => {})
    const opened = await fresh.locator("[data-connector]").getAttribute("data-connector")
    check(opened === "phone", `a press where Other devices was first drawn opened ${opened}: the connector rows moved`)

    const kanban = (installed: boolean) =>
      fresh.evaluate((installed) => {
        const demo = Reflect.get(window, "__roveDemo")
        demo.load.set("live")
        demo.put("builtinMods.list", { mods: [{ id: "kanban", installed }] })
        document.dispatchEvent(new Event("visibilitychange"))
      }, installed)
    await kanban(true)
    await tab(fresh, "more").click()
    await fresh.locator('[data-more-row="kanban"]').click()
    const board = fresh.locator("main h1", { hasText: "Kanban" }).filter({ visible: true })
    await board.waitFor()
    await kanban(false)
    await fresh.getByText("Kanban is turned off.").waitFor()
    check(await board.isVisible(), "the Kanban page lost its title when its mod was turned off")
    await fresh.getByRole("button", { name: "Open Mods" }).click()
    await fresh.locator("main h1", { hasText: "Mods" }).filter({ visible: true }).waitFor()
  } catch (err) {
    failures.push(`fresh phone: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`)
  }
  await visit.close()

  const dotted = await browser.newContext({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true })
  const small = await dotted.newPage()
  small.setDefaultTimeout(STEP_MS)
  try {
    await small.goto(`${origin}/demo.html?bots`)
    await small.getByText("payments-api").first().waitFor()
    await lightDot(small)
    for (const id of ["sessions", "bots", "new", "inbox", "more"]) {
      const wrong = await dotOn(small, id)
      check(!wrong, `a dot on the ${id} tab ${wrong}`)
    }
  } catch (err) {
    failures.push(`tab dot: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`)
  }
  await dotted.close()

  const surf = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const web = await surf.newPage()
  web.setDefaultTimeout(STEP_MS)
  try {
    await web.goto(`${origin}/demo.html?bots`)
    await web.getByText("Add retry backoff").first().tap()
    await web.locator("[data-nav]").filter({ visible: true }).last().tap()
    await web.getByRole("button", { name: "Browser", exact: true }).filter({ visible: true }).first().tap()
    const address = web.getByRole("textbox", { name: "Address" }).filter({ visible: true })
    await address.waitFor()
    const field = await address.boundingBox()
    check((field?.width ?? 0) > 240, `the address bar is ${field?.width}px wide between Back and More`)
    check((field?.height ?? 0) >= 44, `the address bar is ${field?.height}px high`)
    check(!(await web.locator("[data-browser-tools]").count()), "an empty tab shows buttons it cannot use")
    await web.evaluate(() =>
      Reflect.get(window, "__roveDemo").put("browser.probe", { reachable: true, frameable: true }),
    )
    await address.fill("https://example.com/")
    await address.press("Enter")
    const tools = web.locator("[data-browser-tools]")
    await web.locator("[data-browser-tools] button[aria-label='Reload']:enabled").waitFor()
    const row = await tools.boundingBox()
    check((row?.y ?? 0) > 844 * 0.6, `the browser buttons sit at y=${row?.y}, out of thumb reach`)
  } catch (err) {
    failures.push(`phone browser: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`)
  }
  await surf.close()

  failures.push(...(await phoneEnds(browser, origin)))
  failures.push(...(await terminalEnd(browser, origin)))

  const wide = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  wide.setDefaultTimeout(STEP_MS)
  await wide.goto(`${origin}/demo.html?bots`)
  await wide.getByText("payments-api").first().waitFor()
  check(!(await wide.locator("[data-phone-tabs]").count()), "the desktop got the phone tab bar")
  await wide.close()
} finally {
  await browser.close()
  site.close()
}
if (failures.length) {
  console.error(failures.join("\n"))
  process.exit(1)
}
console.log(
  "phone tabs: Sessions, Bots, +, Inbox and More sit under the list, the new session page and chats; + keeps its prompt, folder and engine across tabs without moving the composer; Inbox and More are pages with no back button, and back from what they open returns to them; the routines that need you count on More and its Routines row; a chat shows the key row only while its engine waits at a menu, and the composer stays put when it goes; a swipe back whose pressed node is removed, or that a second finger joins, puts the panel back and the next swipe works, in a chat and in Settings; a page opened from a chat (Browser, Files, a file, the diff, a space) has no tab bar and reaches the safe area, and Back brings the chat and its bar in one frame; the desktop has no tab bar; a tapped icon plays once and comes back whole; More and Inbox scroll their last row clear of the tab bar at any window height; a bot chat's bar, question numbers, step numbers, reply versions and a round's attempts take taps on 44 px with 8 px between, and Send works on the first tap with the keyboard up",
)

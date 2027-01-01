import { mkdirSync } from "node:fs"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { engine } from "./browser.ts"
import { answerFromStart } from "./demo-answers.ts"
import { KEPT_WORLD, PROMPT, REPLY, type World, slowHost } from "./session-start/world.ts"
import { matching, plan, done as stepDone } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const SHOTS = process.env.ROVE_START_SHOTS
const QUICK: World = { lag: 0, folder: 900, engine: 700 }
const SLOW: World = { lag: 500, folder: 3000, engine: 900 }
const MACHINES = {
  "machines.list": { machines: [{ alias: "deck", hostLabel: "Steam Deck", state: "online" }] },
  "machines.repos": {
    repos: [{ id: "github.com/acme/payments-api", primary: "/home/deck/payments-api", checkouts: ["/home/deck/payments-api"] }],
  },
  "machines.engines": { engines: [{ id: "claude", name: "Claude", installed: true }] },
}
const SETTLED_MS = 1800
const SETUP: World = { lag: 500, folder: 800, engine: 22_000 }
const FIRST_MS = 400
const MORE = ["And keep the old column order.", "Then open a pull request."]

interface Frame {
  readonly at: number
  readonly bubbles: readonly string[]
  readonly box: string | null
  readonly field: number
  readonly tabs: number
  readonly alone: boolean
  readonly line: string | null
  readonly sliding: boolean
}

function record(prompt: string): void {
  const frames: unknown[] = []
  Reflect.set(window, "__frames", frames)
  const seen = (el: Element) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  const place = (el: Element) => {
    const { left, top, width, height } = el.getBoundingClientRect()
    return [left, top, width, height].map((n) => Math.round(n * 2) / 2).join(" ")
  }
  const squash = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim()
  const fields: Element[] = []
  const look = () => {
    const pane = document.querySelector("main [data-tp-part=transcript]")
    const chats = [...document.querySelectorAll("[data-tp-part=transcript]")].filter(seen)
    const bubbles = chats.flatMap((chat) =>
      [...chat.querySelectorAll('[data-tp-part="unsent"], [data-tp-part="entry"], [data-tp-part="sent-follow-up"]')]
        .filter((one) => seen(one) && squash(one.textContent).startsWith(prompt))
        .map((one) => place(one.querySelector(":scope > div") ?? one)),
    )
    const box = [...document.querySelectorAll("[data-composer] textarea")].filter(seen)[0] ?? null
    const composing = [...document.querySelectorAll("textarea")].some((one) => seen(one) && one.value.startsWith(prompt))
    if (!composing) {
      const form = box?.closest("form")
      if (box && !fields.includes(box)) fields.push(box)
      frames.push({
        at: performance.now(),
        bubbles,
        box: form ? place(form) : null,
        field: box ? fields.indexOf(box) : -1,
        tabs: [...document.querySelectorAll("[data-block-tab]")].filter(seen).length,
        alone: !pane && squash(document.querySelector("main output")?.textContent).startsWith(prompt),
        line: squash([...document.querySelectorAll('[data-tp-part="live-status"]')].filter(seen)[0]?.textContent) || null,
        sliding: document.getAnimations().some((one) => one.playState === "running" && one instanceof CSSAnimation && one.animationName === "push-in"),
      })
    }
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

const site = await openWebSite(process.env.ROVE_SESSION_START_URL)
const browser = await engine.launch()
const failures: string[] = []

interface Opened {
  readonly page: Page
  readonly snap: (what: string) => Promise<void>
  readonly send: () => Promise<void>
}

async function opened(name: string, world: World, o: Opts): Promise<Opened & { close: () => Promise<void> }> {
  const viewport = o.phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }
  const context = await browser.newContext({ viewport, hasTouch: o.phone === true, locale: "en-US" })
  await context.addInitScript(
    (place) => {
      if (sessionStorage.getItem("walk.opened")) return
      sessionStorage.setItem("walk.opened", "1")
      localStorage.setItem("rove.web.newSession.worktree", place ? "0" : "1")
    },
    o.inPlace === true,
  )
  for (const [key, value] of Object.entries(o.stored ?? {}))
    await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [key, value] as const)
  if (o.machine) {
    await context.addInitScript(answerFromStart, MACHINES)
    await context.addInitScript((there) => {
      if (sessionStorage.getItem("walk.machine")) return
      sessionStorage.setItem("walk.machine", "1")
      const start = { machine: "deck", repo: "github.com/acme/payments-api", ...(there ? { engineThere: true } : {}) }
      sessionStorage.setItem("rove.web.newSession", JSON.stringify(start))
    }, o.machine.there)
  }
  await context.addInitScript(slowHost, { world, reply: REPLY, kept: KEPT_WORLD })
  await context.addInitScript(record, PROMPT)
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.on("pageerror", (err) => failures.push(`${name}: ${err.message}`))
  await page.goto(`${site.origin}/demo.html?bots${o.noFolder || o.machine ? "" : "&prompt=&repo=/work/payments-api"}`)
  if (o.noFolder) await page.getByRole("button", { name: "New session" }).filter({ visible: true }).first().click()
  const field = page.locator("textarea").filter({ visible: true }).first()
  await field.fill(PROMPT)
  await page.locator('[data-field="engine"]').filter({ visible: true, hasText: "Claude" }).first().waitFor()
  await page.waitForTimeout(700)
  let shot = 0
  return {
    page,
    close: () => context.close(),
    async send() {
      const start = page.getByRole("button", { name: "Start session" }).filter({ visible: true }).first()
      if (o.phone) await start.tap()
      else await field.press("Enter")
    },
    async snap(what) {
      if (!SHOTS) return
      mkdirSync(SHOTS, { recursive: true })
      await page.screenshot({ path: join(SHOTS, `${name}-${++shot}-${what}.png`) })
    },
  }
}

interface Opts {
  readonly phone?: boolean
  readonly inPlace?: boolean
  readonly noFolder?: boolean
  readonly swaps?: boolean
  readonly machine?: { readonly there: boolean }
  readonly stored?: Readonly<Record<string, string>>
}

const framesOf = (page: Page) => page.evaluate(() => Reflect.get(window, "__frames") as Frame[])
const clear = (page: Page) => page.evaluate(() => void (Reflect.get(window, "__frames") as unknown[]).splice(0))
const sent = (page: Page) =>
  page.evaluate(() => (Reflect.get(window, "__sent") as { prompt: string }[]).map((one) => one.prompt))

function still(name: string, frames: readonly Frame[], o: { grace?: number; tabs?: boolean; slides?: boolean; swaps?: boolean } = {}): void {
  const say = (what: string) => failures.push(`${name}: ${what}`)
  if (frames.length === 0) return say("New session never left")
  const start = frames[0]?.at ?? 0
  if (process.env.ROVE_WALK_FRAMES) {
    let last = ""
    for (const { at, ...frame } of frames) {
      const now = JSON.stringify(frame)
      if (now !== last) console.log(Math.round(at - start), now)
      last = now
    }
  }
  const alone = frames.filter((frame) => frame.alone).length
  if (alone) say(`a page of its own stood there for ${alone} frames`)
  const from = frames.findIndex((frame) => frame.bubbles.length > 0 && frame.box !== null)
  if (from < 0) return say("the sent message and the box were never there together")
  const waited = (frames[from]?.at ?? 0) - start
  if (waited > (o.grace ?? FIRST_MS)) say(`the chat came ${Math.round(waited)} ms after Send`)
  const rest = frames.slice(from)
  const gone = rest.filter((frame) => frame.bubbles.length === 0).length
  const twice = rest.filter((frame) => frame.bubbles.length > 1).length
  if (gone) say(`the message was gone for ${gone} of ${rest.length} frames`)
  if (twice) say(`the message was drawn twice in ${twice} of ${rest.length} frames`)
  const there = o.slides ? rest.filter((frame) => !frame.sliding) : rest
  if (there.length === 0) return say("the page never finished sliding in")
  const places = new Set(there.flatMap((frame) => frame.bubbles))
  if (places.size > 1) say(`the message moved: ${[...places].join(" | ")}`)
  const boxes = new Set(there.map((frame) => frame.box))
  if (boxes.size > 1) say(`the box moved: ${[...boxes].join(" | ")}`)
  if (!o.swaps && new Set(there.map((frame) => frame.field)).size > 1) say("the box was made again while the person could be typing in it")
  if (o.tabs && rest.some((frame) => frame.tabs === 0)) say("the tab row was missing")
  if (!rest.some((frame) => frame.line)) say("nothing said what was going on")
}

const replied = (page: Page) => page.getByText(REPLY).filter({ visible: true }).first().waitFor({ timeout: 40_000 })

async function starts(name: string, world: World, o: Opts = {}): Promise<void> {
  const { page, send, snap, close } = await opened(name, world, o)
  await clear(page)
  await send()
  await page.waitForTimeout(450)
  await snap("sent")
  await replied(page)
  await page.waitForTimeout(SETTLED_MS / 3)
  await snap("replied")
  still(name, await framesOf(page), { tabs: !o.phone, slides: o.phone === true, swaps: o.swaps === true })
  const early = await page.evaluate(() => Reflect.get(window, "__tooEarly") as string[] | undefined)
  if (early?.length && !o.swaps) failures.push(`${name}: asked about a session that did not exist yet: ${[...new Set(early)].join(", ")}`)
  await close()
}

async function typing(name: string, world: World): Promise<void> {
  const { page, send, snap, close } = await opened(name, world, {})
  await clear(page)
  await send()
  const box = page.locator("[data-composer] textarea").filter({ visible: true }).first()
  await box.waitFor()
  await box.pressSequentially(MORE[0] as string, { delay: 25 })
  await box.press("Enter")
  await box.pressSequentially(MORE[1] as string, { delay: 25 })
  await box.press("Enter")
  await box.pressSequentially("half a thou", { delay: 25 })
  await snap("typed")
  if ((await sent(page)).length) failures.push(`${name}: a message left before the first one had arrived`)
  await replied(page)
  await box.pressSequentially("ght", { delay: 25 })
  await page.waitForTimeout(1500)
  await snap("sent")
  still(name, await framesOf(page), { tabs: true })
  const order = await sent(page)
  if (order.join("|") !== MORE.join("|")) failures.push(`${name}: what was sent meanwhile went out as ${JSON.stringify(order)}`)
  const left = await box.inputValue()
  if (left !== "half a thought") failures.push(`${name}: the box holds ${JSON.stringify(left)}`)
  if (!(await box.evaluate((el) => document.activeElement === el))) failures.push(`${name}: the box lost the cursor`)
  for (const words of MORE) {
    const times = await page.locator("[data-tp-part=transcript] article").filter({ hasText: words, visible: true }).count()
    if (times !== 1) failures.push(`${name}: "${words}" stands in the chat ${times} times`)
  }
  await close()
}

async function reload(phone: boolean): Promise<void> {
  const name = phone ? "reload-phone" : "reload"
  const { page, send, snap, close } = await opened(name, SLOW, { phone })
  await send()
  await page.waitForTimeout(1700)
  await page.reload()
  await page.waitForFunction((words) => document.body.textContent?.includes(words), PROMPT)
  await snap("reloaded")
  await replied(page)
  await page.waitForTimeout(600)
  await snap("replied")
  still(name, await framesOf(page), { grace: 2500, slides: phone })
  const draft = await page.evaluate(() => sessionStorage.getItem("rove.web.drafts") ?? "")
  if (draft.includes(PROMPT)) failures.push(`${name}: the words are also back on New session`)
  await close()
}

const reason = (page: Page, text: string) =>
  page.locator("[data-tp-part=transcript]").getByText(text).filter({ visible: true }).first().waitFor({ timeout: 8000 })

async function refused(name: string, fail: "before" | "after", why: string, o: Opts): Promise<void> {
  const { page, send, snap, close } = await opened(name, { ...QUICK, fail }, o)
  await send()
  await reason(page, why).catch(() => failures.push(`${name}: the chat does not say why`))
  await snap("refused")
  const chat = page.locator("[data-tp-part=transcript]").filter({ visible: true }).first()
  if (!(await chat.textContent().catch(() => ""))?.includes(PROMPT)) failures.push(`${name}: the message is gone`)
  await page.evaluate(() => Reflect.set(window, "__mended", true))
  await clear(page)
  await chat.getByRole("button", { name: "Send again" }).click().catch(() => failures.push(`${name}: no way to try again`))
  await replied(page).catch(() => failures.push(`${name}: trying again did not start it`))
  await snap("again")
  still(name, (await framesOf(page)).slice(2), { grace: 200 })
  await close()
}

async function edited(): Promise<void> {
  const { page, send, snap, close } = await opened("edited", { ...QUICK, fail: "before" }, {})
  await send()
  await reason(page, "No space left")
  await page.getByRole("button", { name: "Edit", exact: true }).filter({ visible: true }).first().click()
  await page.waitForTimeout(500)
  await snap("back")
  const words = await page.locator("textarea").filter({ visible: true }).first().inputValue()
  if (words !== PROMPT) failures.push(`edited: New session holds ${JSON.stringify(words)}`)
  await close()
}

async function signedOut(): Promise<void> {
  const { page, send, snap, close } = await opened("signed-out", { ...QUICK, fail: "signIn" }, {})
  await send()
  await page.locator("[data-engine-failure]").filter({ visible: true }).first().waitFor().catch(() => failures.push("signed-out: no reason in the chat"))
  await page.waitForTimeout(500)
  await snap("reason")
  const kept = await page.evaluate((words) => {
    const boxes = [...document.querySelectorAll("textarea")].filter((one) => one.checkVisibility())
    return boxes.some((one) => one.value.includes(words)) || !!document.querySelector("main")?.textContent?.includes(words)
  }, PROMPT)
  if (!kept) failures.push("signed-out: the written text is gone")
  await close()
}

async function terminalFirst(): Promise<void> {
  const { page, send, snap, close } = await opened("terminal", QUICK, { phone: true, stored: { "rove.phoneChatFirst": "0" } })
  await send()
  await page.waitForTimeout(3500)
  await snap("terminal")
  const shown = await page.locator("[data-stream]").filter({ visible: true }).count()
  if (!shown) failures.push("terminal: a session set to open on its terminal opened elsewhere")
  await close()
}

async function dropped(): Promise<void> {
  const { page, send, snap, close } = await opened("dropped", { ...QUICK, folder: 2500 }, {})
  await clear(page)
  await send()
  await page.waitForTimeout(700)
  await page.evaluate(() => Reflect.get(window, "__roveDemo").drop())
  await snap("dropped")
  await replied(page).catch(() => failures.push("dropped: the line came back and the chat never went on"))
  await page.waitForTimeout(500)
  await snap("replied")
  still("dropped", await framesOf(page), { tabs: true })
  await close()
}

async function several(): Promise<void> {
  const { page, send, snap, close } = await opened("several", QUICK, {})
  await page.locator('[data-field="engine"]').filter({ visible: true }).first().click()
  await page.locator('[data-field="compare-engines"]').click()
  await page.locator('[data-engine-panel], [role="menu"], dialog').getByText("Codex").first().click()
  await page.keyboard.press("Escape")
  await page.waitForTimeout(300)
  await snap("picked")
  await clear(page)
  await send()
  await page.waitForTimeout(400)
  await snap("sent")
  const columns = () => page.locator("[data-attempt]").evaluateAll((all) => all.map((one) => `${one.getAttribute("data-attempt")} ${one.getBoundingClientRect().left}`))
  const first = await columns()
  if (first.length !== 2) failures.push(`several: ${first.length} sessions stood side by side after Send, not 2`)
  await page.waitForTimeout(3500)
  await snap("running")
  const last = await columns()
  if (first.join() !== last.join()) failures.push(`several: the sessions changed places: ${first} | ${last}`)
  if ((await framesOf(page)).some((frame) => frame.alone)) failures.push("several: a page of its own stood there")
  const early = await page.evaluate(() => Reflect.get(window, "__tooEarly") as string[] | undefined)
  if (early?.length) failures.push(`several: asked about sessions that did not exist yet: ${[...new Set(early)].join(", ")}`)
  await close()
}

async function asleep(name: string, o: Opts, fail?: "before"): Promise<void> {
  const { page, snap, close } = await opened(name, { ...QUICK, ...(fail ? { fail } : {}) }, { ...o, noFolder: true })
  if (o.phone) await page.goBack()
  await page.locator('[data-row="T-SETUP"]').filter({ visible: true }).first().click()
  const start = page.locator("main").getByRole("button", { name: /^Start/ }).filter({ visible: true }).first()
  const at = () =>
    start.boundingBox({ timeout: 800 }).then(
      (box) => box && JSON.stringify(box),
      () => null,
    )
  let before = await at()
  for (let was: string | null = null; before === null || before !== was; ) {
    was = before
    await page.waitForTimeout(150)
    before = await at()
    if (!before && !was) break
  }
  await snap("opened")
  if (!before) failures.push(`${name}: the session itself is not there while its folder is made`)
  await page.waitForTimeout(1800)
  await snap("made")
  const made = await at()
  if (fail) await page.locator("main").getByText("No space left").waitFor({ timeout: 2000 }).catch(() => failures.push(`${name}: the session does not say why`))
  else if (before !== made) failures.push(`${name}: the page moved when the folder was there: ${before} | ${made}`)
  if (!(await start.isVisible())) failures.push(`${name}: nothing to start it with`)
  await close()
}

const walks: Readonly<Record<string, () => Promise<void>>> = {
  worktree: () => starts("worktree", QUICK),
  "worktree-slow": () => starts("worktree-slow", SLOW),
  "in-place": () => starts("in-place", QUICK, { inPlace: true }),
  "in-place-slow": () => starts("in-place-slow", SLOW, { inPlace: true }),
  "no-folder": () => starts("no-folder", SLOW, { noFolder: true }),
  phone: () => starts("phone", SLOW, { phone: true }),
  "phone-in-place": () => starts("phone-in-place", QUICK, { phone: true, inPlace: true }),
  typing: () => typing("typing", SLOW),
  "long-setup": () => typing("long-setup", SETUP),
  reload: () => reload(false),
  "reload-phone": () => reload(true),
  refused: () => refused("refused", "before", "No space left", {}),
  "refused-in-place": () => refused("refused-in-place", "after", "Too many agents", { inPlace: true }),
  edited,
  "signed-out": signedOut,
  terminal: terminalFirst,
  several,
  "no-worktree": () => asleep("no-worktree", {}),
  "no-worktree-phone": () => asleep("no-worktree-phone", { phone: true }),
  "no-worktree-refused": () => asleep("no-worktree-refused", {}, "before"),
  "other-computer": () => starts("other-computer", SLOW, { machine: { there: false } }),
  "agent-there": () => starts("agent-there", QUICK, { machine: { there: true }, swaps: true }),
  "own-ids": () => starts("own-ids", { ...QUICK, ownIds: true }, { swaps: true }),
  dropped,
}

try {
  const picked = matching(Object.keys(walks), process.env.ROVE_WALK_ONLY, (name, asked) => name === asked)
  plan(picked.length)
  for (const name of picked) {
    await walks[name]?.().catch((err) => failures.push(`${name}: ${String(err).split("\n").slice(0, 3).join(" ")}`))
    stepDone()
  }
} finally {
  await browser.close()
  site.close()
}
if (failures.length) {
  console.error(failures.map((failure) => `FAILED: ${failure}`).join("\n"))
  process.exit(1)
}
console.log("session start: Send opens the session's own chat at once; the message and the box stay where they are until the agent answers")

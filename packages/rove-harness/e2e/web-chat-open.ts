import type { Page } from "@playwright/test"
import { tellCrashes } from "./crash/why-stuck.ts"
import { engine } from "./browser.ts"
import { FRESH_WARM_MS } from "../../rove-web/src/lib/transcript-cache.ts"
import { botClear } from "./web-bot-clear.ts"
import { botQuiet } from "./web-bot-quiet.ts"
import { chatEnd } from "./web-chat-end.ts"
import { chatFold, placeOnLeaving } from "./web-chat-fold.ts"
import { chatHold } from "./web-chat-hold.ts"
import { chatLines } from "./web-chat-lines.ts"
import { chatQuote } from "./web-chat-quote.ts"
import { earlierChat } from "./web-earlier-chat.ts"
import { groupFind } from "./web-group-find.ts"
import { groupFollow } from "./web-group-follow.ts"
import { groupOutbox } from "./web-group-outbox.ts"
import { groupPhone } from "./web-group-phone.ts"
import { groupPull } from "./web-group-pull.ts"
import { messageCopy } from "./web-message-copy.ts"
import { forkChat } from "./web-fork.ts"
import { rewindChat } from "./web-rewind.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const STEP_MS = 10_000
const MOST_REDRAWN = 10

const site = await openWebSite(process.env.ROVE_CHAT_OPEN_URL)
const origin = site.origin

const CHATS = [
  {
    kind: "single bot",
    row: "Alfred",
    away: "Release planning",
    rows: '[data-tp-part="transcript"] [data-tp-part="entry"]',
    oldest: "退款回调的测试",
    field: '[data-tp-part="transcript"] textarea',
  },
  {
    kind: "group",
    row: "Release planning",
    away: "Alfred",
    rows: "[data-group-chat] [data-msg]",
    oldest: "what’s still open?",
    field: "[data-group-chat] [data-bot] textarea",
  },
] as const

type Watch = { rows: string; has?: string; first: number | null; low: number }

function record(): void {
  if (!sessionStorage.getItem("rove.demo.load")) sessionStorage.setItem("rove.demo.load", "slow")
  const state: Watch = { rows: "", first: null, low: 0 }
  Reflect.set(window, "__chatOpen", state)
  const channel = new MessageChannel()
  channel.port1.onmessage = () => {
    if (!state.rows) return
    const all = [...document.querySelectorAll(state.rows)]
    const shown = !state.has || all.some((row) => row.textContent?.includes(state.has ?? "")) ? all.length : 0
    if (!shown) return
    state.first ??= shown
    state.low = Math.min(state.low || shown, shown)
  }
  const frame = () => {
    channel.port2.postMessage(0)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

type Chat = { readonly rows: string; readonly has?: string }
const watch = (page: Page, chat: Chat) =>
  page.evaluate(
    ({ rows, has }) => Object.assign(Reflect.get(window, "__chatOpen"), { rows, has, first: null, low: 0 }),
    { rows: chat.rows, has: chat.has },
  )
const first = (page: Page) =>
  page
    .waitForFunction(() => (Reflect.get(window, "__chatOpen") as Watch).first)
    .then((seen) => seen.jsonValue() as Promise<number>)
const replies = (page: Page, mode: "slow" | "hold" | "live") =>
  page.evaluate((to) => Reflect.get(window, "__roveDemo").load.set(to), mode)
const open = (page: Page, label: string) =>
  page.getByRole("button", { name: label }).filter({ visible: true }).first().click({ timeout: STEP_MS })

const failures: string[] = []

async function longChat(): Promise<void> {
  const chat = { rows: '[data-tp-part="transcript"] [data-tp-part="entry"]', has: "Turn 30 done" }
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(STEP_MS)
  await page.addInitScript(record)
  await page.goto(`${origin}/demo.html?bots&long`)
  await page.getByText("payments-api").first().waitFor()
  const rows = page.locator(chat.rows)
  const newest = () => rows.last().evaluate((el) => Math.round(el.getBoundingClientRect().bottom))
  const filled = () =>
    page.waitForFunction(() => {
      const thread = document.querySelector('[data-tp-part="transcript-thread"]')
      return !!thread && thread.scrollHeight >= thread.clientHeight * 2
    })
  const reads = () => page.evaluate(() => Reflect.get(window, "__roveDemo").reads.count as number)
  const painted = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  const fail = (text: string) => failures.push(`long single bot, ${text}`)

  await replies(page, "hold")
  await watch(page, chat)
  await open(page, "Yuzu")
  await first(page)
  const before = await newest()
  await replies(page, "live")
  await filled()
  const moved = Math.abs((await newest()) - before)
  if (moved > 1) fail(`first open: loading earlier messages moved the newest one by ${moved}px`)
  const loaded = await rows.count()

  await open(page, "Alfred")
  await page.getByText("退款回调的测试").first().waitFor()
  await replies(page, "hold")
  await page.waitForFunction(
    (fresh) => performance.now() - (Reflect.get(window, "__roveDemo").reads.at["B-MOMO"] ?? 0) > fresh,
    FRESH_WARM_MS,
  )
  const asked = await reads()
  await watch(page, chat)
  await open(page, "Yuzu")
  await first(page)
  await page.waitForFunction((n) => Reflect.get(window, "__roveDemo").reads.count > n, asked)
  await painted()
  const low = await page.evaluate(() => (Reflect.get(window, "__chatOpen") as Watch).low)
  if (low < loaded) fail(`opened again: went back from ${loaded} messages to ${low}`)

  await page.reload()
  await page.getByText("payments-api").first().waitFor()
  await watch(page, chat)
  const again = await first(page)
  if (again < loaded) fail(`reloaded: showed ${again} of the ${loaded} messages it had`)

  await replies(page, "live")
  const thread = page.locator('[data-tp-part="transcript-thread"]')
  const more = page.getByRole("button", { name: "Load earlier" })
  for (let n = await rows.count(), slid = 0; await more.count(); n = await rows.count()) {
    const held = await rows
      .filter({ hasText: /Turn \d+/ })
      .first()
      .elementHandle()
    await thread.evaluate((el) => el.scrollTo(0, 0))
    const top = await held?.evaluate((el) => el.getBoundingClientRect().top)
    const grew = await page
      .waitForFunction(([sel, had]) => document.querySelectorAll(sel as string).length > (had as number), [
        chat.rows,
        n,
      ] as const)
      .then(
        () => true,
        () => false,
      )
    if (!grew) break
    await painted()
    const now = await held?.evaluate((el) => el.getBoundingClientRect().top)
    const last = !(await more.count())
    if (!last && !slid && Math.abs((now ?? 0) - (top ?? 0)) > 2) {
      slid = Math.abs((now ?? 0) - (top ?? 0))
      fail(`scrolling back: the message being read moved ${Math.round(slid)}px when earlier ones loaded`)
    }
  }
  const turns = await page
    .locator('[data-tp-part="transcript"]')
    .evaluate((el) => [...(el.textContent ?? "").matchAll(/Turn (\d+) done/g)].map((m) => Number(m[1])))
  if (turns.length !== 30 || turns.some((turn, i) => turn !== i + 1))
    fail(`scrolled to the start: turns shown were ${turns.join(",")}`)
  await page.close()
}
type Fiber = {
  child: Fiber | null
  sibling: Fiber | null
  alternate: Fiber | null
  flags: number
  tag: number
  memoizedProps: Record<string, unknown> | null
}
function countDraws(): void {
  const drawn: number[] = []
  const walk = (fiber: Fiber): number => {
    let n = 0
    for (let c = fiber.child; c; c = c.sibling) {
      const animatedFace = c.tag === 5 && c.memoizedProps?.["data-bot-pose"] !== undefined
      if (animatedFace) continue
      if (c.alternate && c.flags & 1 && (c.tag === 0 || c.tag === 15)) n++
      if (!c.alternate || c.child !== c.alternate.child) n += walk(c)
    }
    return n
  }
  Reflect.set(window, "__drawn", drawn)
  const every = window.setInterval
  Reflect.set(window, "setInterval", (run: () => void, ms?: number) =>
    every(() => Reflect.get(window, "__counting") || run(), ms),
  )
  Reflect.set(window, "__REACT_DEVTOOLS_GLOBAL_HOOK__", {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
    onCommitFiberRoot: (_: unknown, root: { current: Fiber }) => drawn.push(walk(root.current)),
  })
}
async function readingPlace(width: number): Promise<void> {
  const phone = width < 560
  const context = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone })
  await context.addInitScript(countDraws)
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  await page.goto(`${origin}/demo.html?bots&long`)
  await page.getByText("payments-api").first().waitFor()
  const fail = (text: string) => failures.push(`reading earlier in a single bot at ${width}, ${text}`)
  const thread = page.locator('[data-tp-part="transcript-thread"]').filter({ visible: true })
  const field = page.locator('[data-tp-part="transcript"] textarea').filter({ visible: true })
  const jump = (name: string) => page.locator('[data-tp-part="transcript"]').getByRole("button", { name, exact: true })
  const painted = () =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  const list = () =>
    page.getByRole("button", { name: "Sessions", exact: true }).filter({ visible: true }).first().click()
  const at = (index: string) =>
    thread.evaluate((el, i) => {
      const row = el.querySelector(`[data-index="${i}"]`)
      return row ? Math.round(row.getBoundingClientRect().top - el.getBoundingClientRect().top) : null
    }, index)
  const below = () => thread.evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight))
  const say = async (text: string) => {
    await page.evaluate((said) => Reflect.get(window, "__roveDemo").say("assistant", said), text)
    await thread.getByText(text).waitFor({ state: "attached" })
    await painted()
  }
  const away = async (meanwhile?: () => Promise<unknown>) => {
    if (phone) await list()
    await open(page, "Alfred")
    await page.getByText("退款回调的测试").first().waitFor()
    await meanwhile?.()
    if (phone) await list()
    await open(page, "Yuzu")
    await thread.locator('[data-tp-part="entry"]').first().waitFor()
    await painted()
  }
  const held = async (step: string, row: { index: string; at: number }, moved = 0) => {
    const now = await at(row.index)
    if (now === null || Math.abs(now - row.at - moved) > 2)
      fail(`${step}: the message being read ${now === null ? "was gone" : `moved ${now - row.at - moved}px`}`)
  }

  await open(page, "Yuzu")
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-tp-part="transcript-thread"]')
    return !!el && el.scrollHeight >= el.clientHeight * 2
  })
  await field.fill("half-written to Yuzu")
  await thread.evaluate((el) => el.scrollTo(0, el.scrollHeight - el.clientHeight - 500))
  await painted()
  const folds = thread.locator('details[data-tp-part="tools-fold"][open]')
  await thread.evaluate((el) => {
    const top = el.getBoundingClientRect().top
    const fold = [...el.querySelectorAll<HTMLElement>('[data-tp-part="tools-summary"]')]
    fold.find((summary) => summary.getBoundingClientRect().top > top)?.click()
  })
  await folds.first().waitFor()
  await thread.evaluate((el) => el.scrollBy(0, 120))
  await painted()
  await page.waitForTimeout(200)
  await placeOnLeaving(thread)
  await away()
  const row = (await page.evaluate(() => Reflect.get(window, "__left"))) as { index: string; at: number }
  await held("opened again", row)
  if ((await folds.count()) !== 1) fail("opened again: the tool calls that were unfolded are folded again")
  if ((await field.inputValue()) !== "half-written to Yuzu") fail("opened again: the draft was lost")

  await page.waitForFunction(() => localStorage.getItem("rove.web.reply.v1.builtinMods.list") !== null)
  await painted()
  const shown = await thread.locator('[data-tp-part="entry"]').count()
  await page.evaluate(() => Reflect.set(window, "__counting", true) && Reflect.get(window, "__drawn").splice(0))
  await say("A reply that arrives while earlier messages are read.")
  await held("a reply arrived", row)
  const drew = await page.evaluate(() => {
    Reflect.set(window, "__counting", false)
    return Math.max(0, ...(Reflect.get(window, "__drawn") as number[]))
  })
  console.log(`reading earlier at ${width}: one new reply among ${shown} messages drew ${drew} components again`)
  if (drew > MOST_REDRAWN)
    fail(
      `a reply arrived: ${drew} components were drawn again for one new message among ${shown}, limit ${MOST_REDRAWN}`,
    )
  if (!(await jump("New messages").count())) fail("a reply arrived: nothing said there were new messages below")

  await away(() =>
    page.evaluate(() => Reflect.get(window, "__roveDemo").say("assistant", "A reply that arrives while away.")),
  )
  await held("a reply arrived while away", row)
  if (!(await jump("New messages").count()))
    fail("a reply arrived while away: nothing said there were new messages below")

  await thread.evaluate((el) => el.scrollBy(0, -150))
  await say("A reply that arrives right after scrolling.")
  await held("scrolled right after opening again", row, 150)

  await jump("New messages").click()
  await page.waitForFunction(
    (el) => !!el && el.scrollHeight - el.scrollTop - el.clientHeight < 2,
    await thread.elementHandle(),
  )
  await painted()
  if (await jump("New messages").count()) fail("went to the latest: still said there were new messages")
  await away()
  if ((await below()) > 1) fail(`opened again from the newest message: ${await below()}px above it`)

  await field.fill("sent from the newest message")
  await field.press("Enter")
  await thread.getByText("sent from the newest message").waitFor()
  await say("A reply after sending.")
  if ((await below()) > 1) fail(`a reply after sending: stopped following, ${await below()}px above it`)

  if (phone) await list()
  await open(page, "Alfred")
  await page.getByText("退款回调的测试").first().waitFor()
  await painted()
  if ((await below()) > 1) fail(`another bot opened ${await below()}px above its newest message`)
  await context.close()
}
const browser = tellCrashes(await engine.launch())
try {
  for (const chat of CHATS) {
    const other = CHATS.find((c) => c !== chat) as (typeof CHATS)[number]
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(STEP_MS)
    await page.addInitScript(record)
    await page.goto(`${origin}/demo.html?bots`)
    await page.getByText("payments-api").first().waitFor()
    const oldest = page.locator(chat.rows).filter({ hasText: chat.oldest })
    const shows = async (step: string) => {
      const ok = await oldest
        .first()
        .waitFor()
        .then(
          () => true,
          () => false,
        )
      if (!ok) failures.push(`${chat.kind}, ${step}: its messages never showed`)
      else if ((await first(page)) < (await page.locator(chat.rows).count()))
        failures.push(`${chat.kind}, ${step}: showed its newest messages first and the rest later`)
    }

    await watch(page, chat)
    await open(page, chat.row)
    await shows("first open on slow replies")

    await open(page, chat.away)
    await page.locator(other.rows).first().waitFor()
    await replies(page, "hold")
    await watch(page, chat)
    await open(page, chat.row)
    await shows("opened again while no reply arrives")

    await page.reload()
    await page.getByText("payments-api").first().waitFor()
    await watch(page, chat)
    await shows("reloaded while no reply arrives")

    const field = page.locator(chat.field)
    const taken = () =>
      field
        .elementHandle()
        .then((el) => page.waitForFunction((box) => (box as HTMLTextAreaElement).value === "", el))
        .then(
          () => true,
          () => false,
        )
    const type = async (text: string) => {
      const typed = await field.fill(text).then(
        () => field.press("Enter").then(() => true),
        () => false,
      )
      await replies(page, "live")
      return typed
    }
    if (!(await type(`ping from the ${chat.kind}`)) || !(await taken()))
      failures.push(`${chat.kind}: Enter pressed before the first reply left the draft unsent`)

    if (chat.kind === "group") {
      const sent = page.locator(`${chat.rows}:not([aria-busy])`).filter({ hasText: "ping from the group" })
      await sent.waitFor().catch(() => failures.push("group: the first message was never shown as sent"))
      await replies(page, "hold")
      await page.reload()
      await oldest
        .first()
        .waitFor()
        .catch(() => {})
      await page.evaluate(() =>
        Reflect.get(window, "__roveDemo").answer("bots.groupSave", {
          id: "brief",
          name: "Release planning",
          members: ["B-ALFRED", "B-MOMO", "B-IRIS"].map((taskId) => ({ taskId, id: taskId })),
        }),
      )
      await type("for the two bots I can see")
      const told = await page
        .locator("[data-group-chat] [role=alert]")
        .filter({ hasText: "members of this group changed" })
        .waitFor()
        .then(
          () => true,
          () => false,
        )
      const kept = await field.inputValue().catch(() => "")
      const leaked = await page.locator(chat.rows).filter({ hasText: "for the two bots I can see" }).count()
      if (!told || !kept || leaked)
        failures.push("group: a bot joined unseen and the draft was sent, or dropped without a notice")
    }
    await page.close()
    step()
  }
  const part = async (failed: Promise<string[]>) => {
    failures.push(...(await failed))
    step()
  }
  await longChat()
  step()
  await part(groupPhone(browser, origin))
  await part(chatLines(browser, origin))
  for (const width of [1440, 390])
    await readingPlace(width).then(step).catch((err) =>
      failures.push(`reading earlier in a single bot at ${width}: stopped at ${String(err).split("\n")[0]}`),
    )
  await part(chatFold(browser, origin))
  await part(chatEnd(browser, origin, process.env.ROVE_END_SHOTS))
  await part(groupFind(browser, origin, process.env.ROVE_FIND_SHOTS))
  await part(groupFollow(browser, origin, process.env.ROVE_FOLLOW_SHOTS))
  await part(groupOutbox(browser, origin, process.env.ROVE_OUTBOX_SHOTS))
  await part(groupPull(browser, origin))
  await part(messageCopy(browser, origin, process.env.ROVE_COPY_SHOTS))
  await part(chatHold(browser, origin, process.env.ROVE_QUOTE_SHOTS))
  await part(chatQuote(browser, origin, process.env.ROVE_QUOTE_SHOTS))
  await part(rewindChat(browser, origin, process.env.ROVE_REWIND_SHOTS))
  await part(forkChat(browser, origin, process.env.ROVE_REWIND_SHOTS))
  await part(botClear(browser, origin))
  await part(earlierChat(browser, origin, process.env.ROVE_EARLIER_SHOTS))
  for (const width of [1440, 390]) await part(botQuiet(browser, origin, width))
} finally {
  await browser.close()
  site.close()
}
if (failures.length) {
  console.error(failures.map((failure) => `FAILED: ${failure}`).join("\n"))
  process.exit(1)
}
console.log(
  "chat open: a single bot and a group each show all their messages at once on first open, on return and after a reload, and send what is typed before the first reply; a group whose members changed unseen sends nothing and says so; a long single chat keeps its newest message still while earlier ones load, keeps what it loaded on return and after a reload, and shows every turn in order when scrolled to the start; on a phone a hand-off from a board item, a thread message and a group message opens on top, says it sends the text that was picked, can be tapped through, and comes back to where it started; a single bot opened again at 1440 and 390 is where it was being read with its draft, says when replies arrived below, leaves a new scroll alone, and follows again from the newest message; a chat left right after unfolding its tool calls and scrolling comes back to the message being read; on a desktop and a phone a group's old message opens on screen from a board item and from a search hit, going back returns to the newest message, a repeated word lists every message newest first, an absent phrase is reported as absent, and the draft is kept throughout; a bot's quiet turns nobody asked for are read through on the way up without moving the message being read, and one collapsing as it ends leaves the chat where it was; an earlier conversation opened from search gives way to the current one on Back, on another tab, from the Inbox and when a message is sent",
)

import type { Page } from "@playwright/test"
import { say } from "./fixture.ts"
import {
  type Run,
  SLEPT_MS,
  type World,
  bridgeCall,
  chat,
  chatShows,
  comeBack,
  composer,
  leave,
  must,
  row,
  typedCount,
  until,
} from "./harness.ts"
import { A, type Scenario, openChat, toList } from "./steps.ts"

const GROUP_FIELD = "[data-group-chat] textarea"
const GROUP_MSG = "[data-group-chat] [data-msg]"

async function post(w: World, text: string): Promise<void> {
  const thread = await bridgeCall<{ group: { updated: number } }>(w, "bots.groupRead", { id: w.group.id })
  await bridgeCall(w, "bots.groupSend", { id: w.group.id, updated: thread.group.updated, text })
}

async function onComputer(w: World, text: string): Promise<number> {
  type Turns = { seq: number; author?: unknown; text: string }[]
  const now = await bridgeCall<{ turn?: Turns[number] | null }>(w, "bots.groupRead", { id: w.group.id })
  const past = await bridgeCall<{ turns: Turns }>(w, "bots.groupHistory", {
    id: w.group.id,
    before: Number.MAX_SAFE_INTEGER,
  })
  const mine = [...past.turns, ...(now.turn ? [now.turn] : [])].filter((turn) => !turn.author && turn.text === text)
  return new Set(mine.map((turn) => turn.seq)).size
}

async function onceEverywhere(run: Run, text: string): Promise<void> {
  const { page, w } = run
  await page.reload()
  await groupShows(page, text, 25_000)
  await Bun.sleep(1000)
  let n = 0
  await until(async () => (n = await page.locator(GROUP_MSG).filter({ hasText: text }).count()) > 0, 5000)
  must(n === 1, `the group has it ${n} times`)
  const kept = await onComputer(w, text)
  must(kept === 1, `the computer has it ${kept} times`)
}

async function sendWhileOffline(run: Run, text: string): Promise<void> {
  const { page, w } = run
  await openGroup(run)
  await run.step("hidden; the network drops", async () => {
    await leave(page, false)
    w.hop.cut()
    w.hop.offline(true)
  })
  await run.step("back before the network is", () => comeBack(page, false))
  await run.step("send to the group while still offline", async () => {
    await page.locator(GROUP_FIELD).first().fill(text)
    await page.locator(GROUP_FIELD).first().press("Enter")
  })
  await Bun.sleep(3000)
  w.hop.offline(false)
}

async function openGroup(run: Run): Promise<void> {
  await run.step(`open the group ${run.w.group.name}`, async () => {
    await row(run.page, run.w.group.name).click()
    await run.page.locator(GROUP_FIELD).filter({ visible: true }).first().waitFor()
  })
}

const groupShows = (page: Page, text: string, ms?: number) =>
  page.locator(GROUP_MSG).filter({ hasText: text }).filter({ visible: true }).first().waitFor({ timeout: ms })

async function botReplyWhileAway(run: Run, freeze: boolean): Promise<void> {
  const { page, w } = run
  const bot = chat(w, "Yuzu")
  await openChat(run, "Yuzu")
  await run.step("the connection goes while the page is away", async () => {
    await leave(page, freeze)
    if (freeze) w.hop.zombify()
    else {
      w.hop.cut()
      w.hop.offline(true)
    }
  })
  await say(bot, "assistant", `bot ${freeze ? "sleep" : "background"}: reply while away`)
  await Bun.sleep(4000)
  w.hop.offline(false)
  await run.step("back", () => comeBack(page, freeze))
  await run.step(
    "the bot's reply that came meanwhile is in its chat",
    () => chatShows(page, `bot ${freeze ? "sleep" : "background"}: reply while away`, 25_000),
    25_000,
  )
}

export const BOT_SCENARIOS: readonly Scenario[] = [
  {
    id: "desktop-bot-asleep",
    viewport: "desktop",
    engine: "chromium",
    ci: true,
    body: (run) => botReplyWhileAway(run, true),
  },
  {
    id: "phone-bot-background",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    body: (run) => botReplyWhileAway(run, false),
  },
  {
    id: "phone-group-return",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      const { page, w } = run
      const draft = "half-written to the group"
      await openGroup(run)
      await run.step("start a draft", () => page.locator(GROUP_FIELD).first().fill(draft))
      await run.step("the phone sleeps; its connection stays open but dead", async () => {
        await leave(page, false)
        w.hop.zombify()
        await page.evaluate(() => {
          for (let i = 0; i < 6; i++) fetch(`/?away=${i}`).catch(() => {})
        })
      })
      await post(w, "group: posted while away")
      await run.step("back", () => comeBack(page, false, SLEPT_MS))
      await run.step("the message box and its draft stay on screen while the page reconnects", async () => {
        const end = Date.now() + 15_000
        while (Date.now() < end) {
          const field = page.locator(GROUP_FIELD).filter({ visible: true })
          must((await field.count()) > 0, "the message box went away")
          must((await field.first().inputValue()) === draft, "the draft is gone")
          await Bun.sleep(200)
        }
      }, 20_000)
      await run.step("the message posted while away shows", () => groupShows(page, "group: posted while away", 20_000), 20_000)
    },
  },
  {
    id: "phone-group-open-on-dead-connection",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      const { page, w } = run
      await openGroup(run)
      await toList(run)
      await run.step("the connection dies without closing, and nothing new gets through", async () => {
        await Bun.sleep(6000)
        w.hop.zombify()
        w.hop.offline(true)
      })
      await run.step("open the group again: the message box stays while the page reconnects", async () => {
        await row(page, w.group.name).click()
        const end = Date.now() + 15_000
        while (Date.now() < end) {
          must((await page.locator(GROUP_FIELD).filter({ visible: true }).count()) > 0, "the message box went away")
          await Bun.sleep(200)
        }
      }, 20_000)
      w.hop.offline(false)
      await post(w, "group: posted while it was offline")
      await run.step("back online, what was posted shows", () => groupShows(page, "group: posted while it was offline", 25_000), 25_000)
    },
  },
  {
    id: "phone-group-send-reconnecting",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      const text = "group: sent while reconnecting"
      await sendWhileOffline(run, text)
      await run.step("the message lands in the group", () => groupShows(run.page, text, 25_000), 25_000)
      await run.step("exactly once, read fresh after a reload", () => onceEverywhere(run, text), 40_000)
    },
  },
  {
    id: "phone-group-send-then-reload",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      const text = "group: sent, then the page reloads"
      await sendWhileOffline(run, text)
      await run.page.reload()
      await run.step("the message lands in the group", () => groupShows(run.page, text, 25_000), 25_000)
      await run.step("exactly once, read fresh after a reload", () => onceEverywhere(run, text), 40_000)
    },
  },
  {
    id: "phone-upload-then-background",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      const { page, w } = run
      const caption = "a picture sent while leaving"
      await openChat(run, A)
      await run.step("attach a picture, send, and leave at once: connection cut, offline", async () => {
        const png = Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
          "base64",
        )
        await page
          .locator('input[type="file"]')
          .first()
          .setInputFiles({ name: "shot.png", mimeType: "image/png", buffer: Buffer.concat([png, Buffer.alloc(400_000)]) })
        await composer(page).fill(caption)
        await composer(page).press("Enter")
        await Bun.sleep(100)
        await leave(page, false)
        w.hop.cut()
        w.hop.offline(true)
      })
      await Bun.sleep(5000)
      w.hop.offline(false)
      await run.step("back", () => comeBack(page, false))
      await run.step("the message with its picture reached the engine exactly once", async () => {
        must(await until(async () => (await typedCount(chat(w, A), caption, true)) >= 1, 25_000), "never reached the engine")
        await Bun.sleep(3000)
        const n = await typedCount(chat(w, A), caption, true)
        must(n === 1, `reached the engine ${n} times`)
      }, 30_000)
    },
  },
]

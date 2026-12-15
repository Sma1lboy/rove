import { resolve } from "node:path"
import { type Page, chromium } from "@playwright/test"

const WEB = resolve(import.meta.dirname, "../../rove-web")
const STEP_MS = 10_000

const server = process.env.ROVE_CHAT_OPEN_URL
  ? null
  : Bun.spawn(["bunx", "vite", "dev"], { cwd: WEB, stdout: "pipe", stderr: "ignore" })
let origin = process.env.ROVE_CHAT_OPEN_URL ?? ""
if (server) {
  const decoder = new TextDecoder()
  let seen = ""
  for await (const chunk of server.stdout) {
    seen += decoder.decode(chunk).replace(/\x1b\[[0-9;]*m/g, "")
    origin = /Local:\s+(http:\/\/\S+?)\/?\s/.exec(seen)?.[1] ?? ""
    if (origin) break
  }
  if (!origin) throw new Error(`vite did not start:\n${seen}`)
}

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

type Watch = { rows: string; first: number | null }

function record(): void {
  if (!sessionStorage.getItem("rove.demo.load")) sessionStorage.setItem("rove.demo.load", "slow")
  const state: Watch = { rows: "", first: null }
  Reflect.set(window, "__chatOpen", state)
  const channel = new MessageChannel()
  channel.port1.onmessage = () => {
    if (!state.rows || state.first !== null) return
    const shown = document.querySelectorAll(state.rows).length
    if (shown) state.first = shown
  }
  const frame = () => {
    channel.port2.postMessage(0)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

type Chat = (typeof CHATS)[number]
const watch = (page: Page, chat: Chat) =>
  page.evaluate((rows) => Object.assign(Reflect.get(window, "__chatOpen"), { rows, first: null }), chat.rows)
const first = (page: Page) =>
  page
    .waitForFunction(() => (Reflect.get(window, "__chatOpen") as Watch).first)
    .then((seen) => seen.jsonValue() as Promise<number>)
const replies = (page: Page, mode: "slow" | "hold" | "live") =>
  page.evaluate((to) => Reflect.get(window, "__roveDemo").load.set(to), mode)
const open = (page: Page, label: string) =>
  page.getByRole("button", { name: label }).filter({ visible: true }).first().click({ timeout: STEP_MS })

const failures: string[] = []
const browser = await chromium.launch()
try {
  for (const chat of CHATS) {
    const other = CHATS.find((c) => c !== chat) as Chat
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(STEP_MS)
    await page.addInitScript(record)
    await page.goto(`${origin}/demo.html?bots`)
    await page.getByText("payments-api").first().waitFor()
    const oldest = page.locator(chat.rows).filter({ hasText: chat.oldest })
    const shows = async (step: string) => {
      const ok = await oldest.first().waitFor().then(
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
    if (!(await type(`ping from the ${chat.kind}`)) || !(await taken())) failures.push(`${chat.kind}: Enter pressed before the first reply left the draft unsent`)

    if (chat.kind === "group") {
      await replies(page, "hold")
      await page.reload()
      await oldest.first().waitFor().catch(() => {})
      await page.evaluate(() =>
        Reflect.get(window, "__roveDemo").answer("bots.groupSave", {
          id: "brief",
          name: "Release planning",
          members: ["B-ALFRED", "B-MOMO", "B-IRIS"].map((taskId) => ({ taskId, id: taskId })),
        }),
      )
      await type("for the two bots I can see")
      const told = await page.locator("[data-group-chat] [role=alert]").waitFor().then(
        () => true,
        () => false,
      )
      const kept = await field.inputValue().catch(() => "")
      const leaked = await page.locator(chat.rows).filter({ hasText: "for the two bots I can see" }).count()
      if (!told || !kept || leaked) failures.push("group: a bot joined unseen and the draft was sent, or dropped without a notice")
    }
    await page.close()
  }
} finally {
  await browser.close()
  server?.kill()
}
if (failures.length) {
  console.error(failures.join("\n"))
  process.exit(1)
}
console.log("chat open: a single bot and a group each show all their messages at once on first open, on return and after a reload, and send what is typed before the first reply; a group whose members changed unseen sends nothing and says so")

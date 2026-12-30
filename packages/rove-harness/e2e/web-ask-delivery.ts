import { readFile, readdir } from "node:fs/promises"
import { join } from "node:path"
import { deliveryLockPath, withDeliveryLock } from "@sma1lboy/rove-core/engine/session/delivery-lock.ts"
import { defaultDeliveryLockDir } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import type { BrowserContext, Page } from "@playwright/test"
import { ENGINE } from "./cross/page.ts"
import { PHONE, READER, WIDE, address, check, home, pick, shoot, until, walk } from "./docs/stand.ts"
import { api } from "./tour/seed.ts"

process.env.ROVE_STAND_IN_BOX = "1"
process.env.ROVE_STAND_IN_TITLE = READER

const SLOW_MS = 5_000
const AT_ONCE_MS = 1_500

const card = (page: Page) => page.locator('[data-tp-part="gate-ask"]:not([aria-hidden] *)').filter({ visible: true })
const owed = (page: Page) => page.locator("[data-owed-answer]").filter({ visible: true })

async function written(): Promise<string> {
  const projects = join(home.home, ".claude/projects")
  const all = await readdir(projects, { recursive: true }).catch(() => [] as string[])
  return (await Promise.all(all.filter((name) => name.endsWith(".jsonl")).map((name) => readFile(join(projects, name), "utf8")))).join("\n")
}
const reached = async (gate: string) => (await written()).split(`[ROVE GATE ${gate} answered]`).length - 1

function raise(task: string, question: string): string {
  const { gate } = api(home, [
    ...["gate-raise", "--task-id", task, "--tab", "tab-1", "--question", question],
    ...["--option", "check=It is unlocked, check again", "--option", "quiet=It is on, but nothing popped up", "--option", "away=I am not at my phone"],
  ]) as { gate: { id: string } }
  return gate.id
}

async function openChat(context: BrowserContext, task: string, phone: boolean): Promise<Page> {
  await context.addInitScript((id) => {
    localStorage.setItem("rove.web.chatModeTasks", JSON.stringify([id]))
    localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "chat" }))
  }, task)
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.goto(address())
  await pick(page, task, phone)
  return page
}

const slow = (phone: boolean) => async (context: BrowserContext, A: string) => {
  const at = `${ENGINE}-${phone ? 390 : 1440}`
  const gate = raise(A, "Is the phone unlocked now?")
  const page = await openChat(context, A, phone)
  await card(page).waitFor()
  await shoot(page, `${at}-asked`)

  const key = `${A}::tab-1`
  const lockDir = defaultDeliveryLockDir(home.home)
  const held = withDeliveryLock(key, () => Bun.sleep(SLOW_MS), { lockDir })
  await until(async () => Bun.file(deliveryLockPath(key, lockDir)).exists(), 2000)
  await page.evaluate(() => {
    const seen = { from: 0, to: 0 }
    Reflect.set(window, "__selected", seen)
    const look = () => {
      const chip = [...document.querySelectorAll('[data-tp-part="gate-ask"]:not([aria-hidden] *) button')].some(
        (el) => el.getClientRects().length > 0 && el.textContent?.includes("Selected"),
      )
      if (chip && !seen.from) seen.from = performance.now()
      if (!chip && seen.from && !seen.to) seen.to = performance.now()
    }
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true })
  })
  const began = Date.now()
  const option = card(page).getByRole("button", { name: "It is on, but nothing popped up", exact: true })
  await (phone ? option.tap() : option.click())
  await shoot(page, `${at}-picked`)
  const gone = await until(async () => (await card(page).count()) === 0, AT_ONCE_MS)
  check(`${at}: the card is put away while the answer is still on its way`, gone && (await reached(gate)) === 0, {
    gone,
    ms: Date.now() - began,
    reached: await reached(gate),
  })
  const shown = await page.evaluate(() => {
    const { from, to } = Reflect.get(window, "__selected") as { from: number; to: number }
    return Math.round(to - from)
  })
  check(`${at}: the pressed option says Selected long enough to see`, shown >= 200, shown)
  await shoot(page, `${at}-put-away`)
  await held
  check(`${at}: the session gets the answer`, await until(async () => (await reached(gate)) > 0, 20_000))
  check(`${at}: it took ${SLOW_MS / 1000}s to get there`, Date.now() - began >= SLOW_MS - 500, Date.now() - began)
  await page.waitForTimeout(1500)
  check(`${at}: it gets it once`, (await reached(gate)) === 1, await reached(gate))
  check(`${at}: nothing says it was not delivered`, (await owed(page).count()) === 0)
}

const stopped = (phone: boolean) => async (context: BrowserContext, A: string) => {
  const at = `${ENGINE}-${phone ? 390 : 1440}`
  const gate = raise(A, "Which region goes first?")
  try {
    await answerStopped(context, A, phone, at, gate)
  } finally {
    if (heldGates(A).includes(gate)) api(home, ["gate-withdraw", "--gate", gate])
  }
}

const heldGates = (task: string) =>
  (api(home, ["gates", "--task-id", task, "--status", "all"]) as { gates: { id: string; status: string }[] }).gates
    .filter((gate) => gate.status !== "withdrawn")
    .map((gate) => gate.id)

async function answerStopped(context: BrowserContext, A: string, phone: boolean, at: string, gate: string) {
  const page = await openChat(context, A, phone)
  const box = phone ? page : page.locator("dialog[open]")
  const line = box.locator("[data-owed-answer]").filter({ visible: true })
  const row = page.locator("[data-inbox-main]").filter({ hasText: "Which region goes first?" })
  if (phone) await card(page).waitFor()
  else {
    await page.getByRole("button", { name: /^Inbox/ }).filter({ visible: true }).first().click()
    await row.click()
  }
  const option = box.getByRole("button", { name: "I am not at my phone", exact: true }).filter({ visible: true })
  await (phone ? option.tap() : option.click())
  const said = await until(async () => (await line.allTextContents()).join().includes("I am not at my phone"), 10_000)
  check(`${at}: with no engine running, the answer says it was not delivered`, said, await line.allTextContents())
  if (!phone) {
    const label = (await row.textContent()) ?? ""
    check(`${at}: the Inbox does not ask for a decision already made`, label.includes("Session closed"), label)
    check(`${at}: the line is above the message box too`, (await owed(page).count()) === 2, await owed(page).count())
  }
  check(`${at}: the session stays closed and the next step is shown`, await until(async () => (await line.innerText()).includes("Reopen it"), 2000), await line.innerText())
  await page.locator('[data-tp-part="gate-ask"]').filter({ visible: true }).first().waitFor({ state: "hidden" })
  await line.evaluate(async (el) => {
    const moving = el.closest("dialog") ?? el.parentElement?.parentElement
    await Promise.allSettled((moving?.getAnimations({ subtree: true }) ?? [])
      .filter((a) => a.effect?.getTiming().iterations === 1).map((a) => a.finished))
  })
  await shoot(page, `${at}-not-delivered`)
  const again = line.getByRole("button", { name: "Send again" })
  const size = await again.boundingBox()
  check(`${at}: Send again can be pressed`, !!size && (!phone || size.height >= 43.5), size)
  await (phone ? again.tap() : again.click())
  check(`${at}: Send again responds immediately`, await until(async () => (await line.getAttribute("data-owed-state")) === "sending", 1000))
  check(`${at}: it explains why the answer still waits`, await until(async () => (await line.allTextContents()).join().includes("You closed this session"), 10_000))
  check(`${at}: and nothing was sent`, (await reached(gate)) === 0)
  api(home, ["gate-withdraw", "--gate", gate])
  check(`${at}: withdrawing the answer takes the line away`, await until(async () => (await owed(page).count()) === 0, 5000))
}

async function quitEngine(task: string, crash = false): Promise<void> {
  const token = (await readFile(join(home.home, ".rove", "web-token"), "utf8")).trim()
  const ws = new WebSocket(`ws://${new URL(address()).host}/ws`, ["rove.v1", `rove.bearer.${token}`])
  const attached = Promise.withResolvers<void>()
  ws.onerror = () => attached.reject(new Error("the bridge refused the socket"))
  ws.onmessage = ({ data }) => {
    if (/"id":2\b/.test(String(data).slice(0, 60))) attached.resolve()
  }
  ws.onopen = () => {
    ws.send(JSON.stringify({ id: 1, op: "hello", args: {} }))
    ws.send(JSON.stringify({ id: 2, op: "term.attach", args: { taskId: task, tabId: "tab-1" } }))
  }
  try {
    await attached.promise
    ws.send(JSON.stringify({ id: 3, op: "term.input", args: { stream: `${task}::tab-1`, data: crash ? "\x1c" : "\x03" } }))
    const exited = await until(async () => {
      const tab = (api(home, ["get-task", "--task-id", task]) as { tabs: { alive?: boolean; engineAlive?: boolean }[] }).tabs[0]
      return tab?.alive === false || tab?.engineAlive === false
    })
    check(crash ? "the engine crashed" : "the engine quit", exited)
  } finally {
    ws.close()
  }
}

const crash = async (context: BrowserContext, task: string) => {
  const page = await openChat(context, task, true)
  const gate = raise(task, "Resume this conversation?")
  await card(page).waitFor()
  const original = (api(home, ["get-task", "--task-id", task]) as { tabs: { sessionId?: string }[] }).tabs[0]?.sessionId
  check("the original conversation has history", !!original && (await written()).includes("Check the phone"))
  await quitEngine(task, true)
  await card(page).getByRole("button", { name: "It is unlocked, check again", exact: true }).tap()
  check("a phone answer resumes the exited engine", await until(async () => (await reached(gate)) > 0, 25_000), await owed(page).allTextContents())
  const accepted = (await written()).split("\n").filter((row) => row.includes(`[ROVE GATE ${gate} answered]`))
  check("one answer went to the original conversation", accepted.length === 1 && JSON.parse(accepted[0]!).sessionId === original)
  check("the answer no longer needs retrying", await until(async () => (await owed(page).count()) === 0))
  await shoot(page, `${ENGINE}-390-resumed`)
}

const leave = async (_: BrowserContext, A: string) => {
  await quitEngine(A)
}

await walk(
  [
    ["slow", WIDE, slow(false)],
    ["slow-phone", PHONE, slow(true)],
    ["crash", PHONE, crash],
    ["leave", WIDE, leave],
    ["stopped", WIDE, stopped(false)],
    ["stopped-phone", PHONE, stopped(true)],
  ],
  {
    ready: async (A) => {
      api(home, ["send", "--task-id", A, "--tab", "tab-1", "--prompt", "Check the phone"])
      await until(async () => (await written()).includes("Check the phone"), 15_000)
    },
  },
)

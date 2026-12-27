import { execFileSync } from "node:child_process"
import { readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Locator, Page } from "@playwright/test"
import { PHONE, WIDE, address, check, home, shoot, until, walk } from "./docs/stand.ts"
import { ask } from "./far/ask.ts"
import { standInClaude, standInClaudeHere } from "./far/claude.ts"
import { phoneBack } from "./phone-back.ts"
import { api, worktree } from "./tour/seed.ts"

const SLOW_MS = 15_000
const SHELL = "bash --norc --noprofile -i"

interface Far {
  readonly id: string
  readonly title: string
  readonly repo: string
  readonly archived?: boolean
}

const sh = (cmd: string) => {
  try {
    return execFileSync("bash", ["-c", cmd], { encoding: "utf8" }).trim()
  } catch {
    return ""
  }
}
const pid = () => sh(`tr -dc '0-9 \\n' < ${home.home}/.rove/daemon.pid | head -1`)
const freeze = () => sh(`kill -STOP ${pid()}`)
const thaw = () => sh(`kill -CONT ${pid()}`)
const there = (id: string) => (api(home, ["get-task", "--task-id", id]) as { task: Far }).task
const isArchived = (id: string) => there(id).archived === true
const alive = (id: string) =>
  (api(home, ["pty-list"]) as { sessions: { key: string; alive: boolean }[] }).sessions.some(
    (one) => one.key.startsWith(id) && one.alive,
  )
let repo = ""
const add = async (title: string, command = "claude") => {
  const { taskId } = api(home, ["add", "--repo", repo, "--no-parent", "--title", title, "--command", command, "--start"]) as { taskId: string }
  check(`${title}: its terminal runs`, await until(async () => alive(taskId), 30_000))
  return taskId
}

const row = (page: Page, id: string) => page.locator(`[data-row='${id}']`).filter({ visible: true }).first()
const idle = (page: Page, id: string) => row(page, id).evaluate((el) => !el.querySelector(".text-info, .text-warning"))
const listed = (page: Page, id: string) => row(page, id).isVisible()
const words = async (page: Page) => (await page.locator("body").innerText()).slice(-700)

const holds = new WeakMap<Page, (on: boolean) => void>()

async function open(context: BrowserContext, ids: readonly string[]): Promise<Page> {
  const page = await context.newPage()
  let held: (() => void)[] | null = null
  holds.set(page, (on) => {
    const late = held
    held = on ? [] : null
    for (const send of late ?? []) send()
  })
  await page.routeWebSocket(/\/ws(\?|$)/, (ws) => {
    const server = ws.connectToServer()
    server.onMessage((message) => (held ? held.push(() => ws.send(message)) : ws.send(message)))
  })
  page.setDefaultTimeout(15_000)
  page.on("pageerror", (err) => check(`no page error (${err.message.split("\n")[0]})`, false, err.stack))
  await page.goto(address())
  for (const id of ids) await row(page, id).waitFor({ timeout: 60_000 })
  return page
}

async function choose(page: Page, id: string, phone: boolean, label: string): Promise<Locator> {
  await row(page, id).click({ button: "right" })
  const item = page.getByText(label, { exact: true }).filter({ visible: true }).last()
  if (!(await until(() => item.isVisible(), 1_000)))
    await page.getByText("More", { exact: true }).filter({ visible: true }).last().click()
  await item.waitFor()
  await page.waitForTimeout(phone ? 500 : 200)
  return item
}

async function click(page: Page, id: string, phone: boolean, gone = `[data-row='${id}']`, shown = false): Promise<number> {
  return timed(page, await choose(page, id, phone, "Archive"), gone, shown)
}

async function timed(page: Page, item: Locator, gone: string, shown = false): Promise<number> {
  await page.evaluate(
    ([gone, shown]) => {
      const w = window as unknown as { took?: number; back?: number; round?: number; busy?: string[] }
      const round = (w.round ?? 0) + 1
      w.round = round
      w.busy = []
      if (PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame"))
        new PerformanceObserver((list, own) => {
          if (w.round !== round) return own.disconnect()
          for (const entry of list.getEntries() as (PerformanceEntry & { scripts?: { duration: number; invoker: string; sourceURL: string; sourceFunctionName: string }[]; styleAndLayoutStart?: number; renderStart?: number })[])
            w.busy?.push(
              `${Math.round(entry.startTime)}+${Math.round(entry.duration)} render@${Math.round(entry.renderStart ?? 0)} layout@${Math.round(entry.styleAndLayoutStart ?? 0)} ${(entry.scripts ?? []).map((one) => `${one.invoker} ${one.sourceFunctionName} ${one.sourceURL.split("/").pop()} ${Math.round(one.duration)}`).join("; ")}`,
            )
        }).observe({ type: "long-animation-frame" })
      w.took = undefined
      w.back = 0
      const there = () =>
        [...document.querySelectorAll<HTMLElement>(gone as string)].some((el) => el.checkVisibility() && !el.closest("[data-leaving]"))
      document.addEventListener(
        "click",
        () => {
          const from = performance.now()
          w.busy?.push(`click@${Math.round(from)}`)
          const look = () => {
            if (w.round !== round) return
            const now = there()
            if (w.took === undefined && now === shown) w.took = performance.now() - from
            else if (w.took !== undefined && now !== shown) w.back = (w.back ?? 0) + 1
            requestAnimationFrame(look)
          }
          look()
        },
        { capture: true, once: true },
      )
    },
    [gone, shown] as const,
  )
  holds.get(page)?.(true)
  await item.click()
  const took = () => page.evaluate(() => (window as unknown as { took?: number }).took)
  await until(async () => (await took()) !== undefined, 5_000)
  const ms = (await took()) ?? 99_999
  holds.get(page)?.(false)
  if (ms > 100) {
    await page.waitForTimeout(400)
    console.log(`· slow fold, ${Math.round(ms)} ms: ${JSON.stringify(await page.evaluate(() => (window as unknown as { busy?: string[] }).busy))}`)
  }
  return ms
}

const flickers = (page: Page) => page.evaluate(() => (window as unknown as { back?: number }).back ?? 0)
const fast = (what: string, ms: number) => {
  console.log(`· ${what}: ${Math.round(ms)} ms after the click, with every answer from Rove held back`)
  check(`${what} without waiting for an answer`, ms < 5_000, `${Math.round(ms)} ms`)
}
const undoButton = (page: Page) => page.getByRole("button", { name: "Undo", exact: true }).filter({ visible: true }).last()

const arrived = async (said: string) =>
  (await readFile(`/srv/hub${join(home.home, "claude-got.jsonl")}`, "utf8").catch(() => "")).includes(said)

async function say(page: Page, said: string, phone: boolean, ms: number): Promise<number | null> {
  if (phone) {
    const box = page.locator("textarea").filter({ visible: true }).last()
    await box.waitFor()
    await box.fill(said)
    await box.press("Enter")
  } else {
    await page.locator("[data-stream]").filter({ visible: true }).first().click()
    await page.keyboard.type(said)
    await page.keyboard.press("Enter")
  }
  const from = Date.now()
  const came = await until(() => arrived(said), ms)
  console.log(`· "${said}" ${came ? "reached" : "did not reach"} the agent in ${Date.now() - from} ms`)
  return came ? Date.now() - from : null
}

async function slow(context: BrowserContext, phone: boolean): Promise<void> {
  const name = phone ? "phone" : "desktop"
  const id = await add(`Slow ${name}`)
  const other = await add(`Beside ${name}`)
  const said = `Said meanwhile ${name}`
  const local = await ask("task.spawn", { repo, prompt: `Local ${name}`, engine: "claude" })
  const here = /"taskIds":\["([^"]+)"/.exec(local.said)?.[1] ?? ""
  check(`${name}: a session on this computer starts`, here !== "", local.said)
  const page = await open(context, [id, other, here])
  await row(page, here).click()
  check(`${name}: it takes a message while both computers are well`, (await say(page, `Said before ${name}`, phone, 30_000)) !== null, await words(page))
  if (phone) {
    await phoneBack(page)
    await row(page, id).waitFor()
  }
  let late: Promise<void> | undefined
  check(`${name}: the session that will be archived has gone idle`, await until(() => idle(page, id), 30_000))
  freeze()
  const from = Date.now()
  try {
    fast(`${name}: the row of a computer that hangs folds`, await click(page, id, phone))
    await page.waitForTimeout(700)
    await shoot(page, `folded-${name}`)
    await row(page, here).click()
    const took = await say(page, said, phone, SLOW_MS - (Date.now() - from))
    check(`${name}: another session opens and takes a message while that computer hangs`, took !== null, await words(page))
    if (took === null) late = until(() => arrived(said), 60_000).then((came) => console.log(`· ${name}: that message ${came ? "came" : "still missing"} ${Date.now() - from} ms after the freeze`))
    let worst = 0
    for (let i = 0; i < 5; i++) worst = Math.max(worst, (await ask("task.rename", { taskId: here, title: `Local ${name} ${i}` })).ms)
    check(`${name}: this computer answers at once all the while`, worst < 1_500, `${worst} ms`)
    await shoot(page, `meanwhile-${name}`)
    const again = await open(context, [here])
    await again.waitForTimeout(1_000)
    check(`${name}: a page opened meanwhile does not list it either`, !(await listed(again, id)))
    await again.close()
    check(`${name}: all that happened while the computer hung`, Date.now() - from < 60_000 && sh(`ps -o stat= -p ${pid()}`).startsWith("T"))
    await Bun.sleep(Math.max(0, SLOW_MS - (Date.now() - from)))
  } finally {
    thaw()
  }
  await late
  check(`${name}: it is archived there once that computer goes on`, await until(async () => isArchived(id), 60_000))
  await page.waitForTimeout(4_000)
  check(`${name}: the row never came back in between`, (await flickers(page)) === 0, await flickers(page))
  check(`${name}: the session beside it stays`, !isArchived(other))
}

async function undone(context: BrowserContext): Promise<void> {
  const id = await add("Undone")
  const page = await open(context, [id])
  await page.waitForTimeout(1_000)
  await until(() => idle(page, id), 30_000)
  freeze()
  try {
    fast("undo: the row folds", await click(page, id, false))
    await undoButton(page).click()
    check("undo: the row is back at once", await until(() => listed(page, id), 1_000))
    await page.waitForTimeout(5_000)
  } finally {
    thaw()
  }
  await page.waitForTimeout(8_000)
  check("undo: it is not archived there", !isArchived(id))
  check("undo: and still listed", await listed(page, id))

  await click(page, id, false)
  check("undo later: archived there", await until(async () => isArchived(id), 30_000))
  await undoButton(page).click()
  check("undo later: restored there", await until(async () => !isArchived(id), 30_000))
  check("undo later: and listed", await until(() => listed(page, id), 5_000))
}

async function busy(context: BrowserContext): Promise<void> {
  const id = await add("Working one", SHELL)
  api(home, ["engine-report", "--task-id", id, "--tab", "tab-1", "--kind", "turn-start"])
  const page = await open(context, [id])
  await page.waitForTimeout(3_000)
  const dialog = page.getByRole("dialog").filter({ hasText: "still working" })
  freeze()
  try {
    fast("busy: the confirm shows", await click(page, id, false, "dialog[open] button", true))
    await page.waitForTimeout(700)
    await shoot(page, "busy-confirm")
    await page.keyboard.press("Escape")
    const sent = await ask("task.archiveFar", { once: "walk-busy", machine: "deck", taskIds: [id] })
    check("busy: a request from a page that did not know is taken at once", sent.ok && sent.ms < 1_500, sent)
    check("busy: the row folds meanwhile", await until(async () => !(await listed(page, id)), 2_000))
  } finally {
    thaw()
  }
  check("busy: the row comes back", await until(() => listed(page, id), 60_000), await words(page))
  check("busy: with the same confirm", await until(() => dialog.isVisible(), 5_000), await words(page))
  await page.waitForTimeout(700)
  await shoot(page, "busy-came-back")
  check("busy: the working session was not stopped", alive(id) && !isArchived(id))
  await dialog.getByRole("button", { name: /archive/i }).last().click()
  check("busy: only that answer archives it", await until(async () => isArchived(id), 30_000))
}

async function away(context: BrowserContext): Promise<void> {
  const [id, cut] = [await add("Offline one"), await add("Cut one")]
  const page = await open(context, [id, cut])
  await page.waitForTimeout(1_000)
  await writeFile("/srv/ctl/down", "")
  sh("pkill -f 'daemon relay'")
  const retry = page.getByRole("button", { name: "Try again", exact: true }).filter({ visible: true }).last()
  try {
    fast("offline: the row folds", await click(page, id, false))
    check("offline: the row comes back", await until(() => listed(page, id), 60_000), await words(page))
    check("offline: a message offers to try again", await until(() => retry.isVisible(), 3_000), await words(page))
    const text = await page.locator("body").innerText()
    check("offline: and names the computer and the session", /Not archived on deck: Offline one/.test(text), text.slice(-500))
    await page.waitForTimeout(700)
    await shoot(page, "offline")
  } finally {
    await rm("/srv/ctl/down", { force: true })
  }
  await until(async () => (await ask("files.list", { taskId: id })).ok, 60_000)
  if (await retry.isVisible()) await retry.click()
  else await click(page, id, false)
  check("offline: trying again archives it", await until(async () => isArchived(id), 60_000))

  freeze()
  const sent = await ask("task.archiveFar", { once: "walk-cut", machine: "deck", taskIds: [cut], sure: true })
  check("cut: taken", sent.ok, sent.said)
  await Bun.sleep(2_000)
  await writeFile("/srv/ctl/down", "")
  sh("pkill -f 'daemon relay'")
  thaw()
  await Bun.sleep(3_000)
  await rm("/srv/ctl/down", { force: true })
  const agrees = async () => (await listed(page, cut)) !== isArchived(cut)
  await Bun.sleep(45_000)
  check("cut: the list shows what is true on that computer", await until(agrees, 60_000), { there: there(cut), page: await words(page) })
}

const listedThere = (id: string) => (api(home, ["list", "--archived"]) as { tasks: { id: string }[] }).tasks.concat((api(home, ["list"]) as { tasks: { id: string }[] }).tasks).some((task) => task.id === id)

async function removed(context: BrowserContext, phone: boolean): Promise<void> {
  const name = phone ? "remove on a phone" : "remove"
  const clean = await add(`Clean ${phone ? "phone" : "desktop"}`)
  const dirty = await add(`Dirty ${phone ? "phone" : "desktop"}`)
  const note = join(await worktree(home, dirty), "unsaved.txt")
  await writeFile(note, "not committed")
  const page = await open(context, [clean, dirty])
  await page.waitForTimeout(1_000)
  for (const id of [clean, dirty]) await until(() => idle(page, id), 30_000)
  const box = page.locator("dialog[open]").filter({ visible: true }).last()
  const remove = async (id: string) => {
    await (await choose(page, id, phone, "Remove session")).click()
    await box.waitFor()
    await page.waitForTimeout(400)
    return timed(page, box.getByRole("button", { name: /^remove$/i }), `[data-row='${id}']`)
  }
  freeze()
  try {
    fast(`${name}: the row of a computer that hangs folds`, await remove(clean))
    check(`${name}: the dialog is gone too`, await until(async () => (await box.count()) === 0, 1_000))
    fast(`${name}: a second one folds meanwhile`, await remove(dirty))
    await page.waitForTimeout(8_000)
    check(`${name}: neither is back while that computer hangs`, !(await listed(page, clean)) && !(await listed(page, dirty)))
  } finally {
    thaw()
  }
  check(`${name}: the clean one is removed there`, await until(async () => !listedThere(clean), 60_000))
  check(`${name}: the one with uncommitted changes comes back`, await until(() => listed(page, dirty), 60_000), await words(page))
  const force = box.getByRole("button", { name: /^force remove$/i })
  check(`${name}: and is asked about`, await until(() => force.isVisible(), 5_000), await words(page))
  await page.waitForTimeout(700)
  await shoot(page, `dirty-${phone ? "phone" : "desktop"}`)
  check(`${name}: its changes are still there`, (await readFile(note, "utf8").catch(() => "")) === "not committed" && listedThere(dirty))
  await page.waitForTimeout(3_000)
  check(`${name}: the clean one stays away`, !(await listed(page, clean)))
  await force.click()
  check(`${name}: only that answer removes it`, await until(async () => !listedThere(dirty), 60_000))
  await page.waitForTimeout(2_000)
  check(`${name}: and the list agrees`, !(await listed(page, dirty)))
}

await walk(
  [
    ["slow", WIDE, (context) => slow(context, false)],
    ["slow on a phone", PHONE, (context) => slow(context, true)],
    ["undo", WIDE, undone],
    ["busy", WIDE, busy],
    ["away", WIDE, away],
    ["remove", WIDE, (context) => removed(context, false)],
    ["remove on a phone", PHONE, (context) => removed(context, true)],
  ],
  {
    prepare: standInClaude,
    ready: async (A) => {
      await standInClaudeHere()
      repo = there(A).repo
    },
  },
)

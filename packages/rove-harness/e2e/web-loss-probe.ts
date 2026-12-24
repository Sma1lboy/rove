import { readdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { PHONE, WIDE, check, dir, editor, list, mode, offline, onDisk, open, pick, rich, toFiles, until, visit, walk } from "./docs/stand.ts"

const PLAN = "# Plan\n\nFirst words.\n\nLast line.\n"
const conflict = (page: Page) => page.locator("[data-text-conflict]").filter({ visible: true })
const stored = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith("rove.web.textDraft "))
      .map((key) => {
        const { text, base, held } = JSON.parse(localStorage.getItem(key) ?? "{}")
        return { file: key.split("|").at(-1), text: String(text).slice(-90), based: Boolean(base), held }
      }),
  )
const say = (what: string, detail: unknown) => console.log(`PROBE ${what} ${JSON.stringify(detail)}`)

const lost = (formatted: boolean, phone: boolean) => async (context: BrowserContext, A: string) => {
  const on = `${phone ? "phone" : "desktop"} ${formatted ? "formatted" : "markdown"}`
  const field = (page: Page) => (formatted ? rich(page) : editor(page))
  const end = async (page: Page) => {
    await field(page).getByText("First words.").click()
    await page.keyboard.press("End")
  }
  const start = async (name: string) => {
    const page = await visit(context, A, phone, !formatted)
    await page.evaluate((on) => localStorage.setItem("rove.web.docMarkdown", JSON.stringify({ on })), !formatted)
    await list(page).getByRole("button", { name }).waitFor()
    await open(page, name)
    await page.waitForTimeout(800)
    if (!(await field(page).isVisible())) await mode(page, "Edit")
    await field(page).getByText("First words.").waitFor()
    return page
  }
  for (const round of [1, 2, 3]) {
    const tag = `${on} ${round}`
    const file = (kind: string) => `${kind}-${on.replace(" ", "-")}-${round}.md`

    const a = file("back")
    await writeFile(join(dir, a), PLAN)
    let page = await start(a)
    await offline(async () => {
      await end(page)
      await page.keyboard.type(" Typed offline.")
      await page.waitForTimeout(1500)
      const kept = await stored(page)
      say(`${tag} offline: storage`, kept)
      check(`${tag}: offline words are in the browser's storage`, kept.some(({ text }) => text.includes("Typed offline.")), kept)
      check(`${tag}: and on screen`, (await field(page).innerText()).includes("Typed offline."))
    })
    check(`${tag}: after reconnecting they are on disk`, await until(async () => (await onDisk(a))?.includes("Typed offline.") === true, 30_000), await onDisk(a))

    if (phone && !(await field(page).isVisible())) {
      say(`${tag} after reconnecting the phone shows`, { url: page.url().replace(/^.*?\/\/[^/]*/, "").slice(0, 80), body: (await page.locator("body").innerText()).slice(0, 300), view: await page.evaluate(() => localStorage.getItem("rove.web.phoneView")) })
      await page.close()
      page = await start(a)
    }
    await offline(async () => {
      await end(page)
      await page.keyboard.type(" Again.")
      await writeFile(join(dir, a), `${PLAN}\nThe agent went on.\n`)
      await page.waitForTimeout(1500)
    })
    check(`${tag}: a file changed meanwhile asks`, await until(async () => (await conflict(page).count()) === 1, 30_000))
    check(`${tag}: the agent's text is untouched on disk`, (await onDisk(a)) === `${PLAN}\nThe agent went on.\n`, await onDisk(a))
    check(`${tag}: mine is on screen`, (await field(page).innerText()).includes("Again."))
    check(`${tag}: and in storage`, (await stored(page)).some(({ text }) => text.includes("Again.")), await stored(page))
    await page.close()

    const b = file("closed")
    await writeFile(join(dir, b), PLAN)
    page = await start(b)
    await offline(async () => {
      await end(page)
      await page.keyboard.type(" Closed offline.")
      await page.waitForTimeout(100)
      await page.close({ runBeforeUnload: false })
    })
    page = await start(b)
    const back = await until(async () => (await field(page).innerText()).includes("Closed offline."), 10_000)
    say(`${tag} closed 100 ms after typing`, { back, disk: (await onDisk(b))?.slice(0, 60), stored: await stored(page) })
    await page.close()
  }
}

const copies = async (context: BrowserContext, A: string) => {
  const seen: string[] = []
  await context.routeWebSocket(/\/ws/, (ws) => {
    const server = ws.connectToServer()
    const ops = new Map<unknown, string>()
    ws.onMessage((raw) => {
      const sent = typeof raw === "string" ? JSON.parse(raw) : null
      if (/^doc\.(write|read)$/.test(sent?.op ?? "")) ops.set(sent.id, sent.op)
      else if (typeof raw !== "string") seen.push("binary out")
      server.send(raw)
    })
    server.onMessage((raw) => {
      const got = typeof raw === "string" ? JSON.parse(raw) : null
      if (!got) seen.push("binary in")
      const op = got && ops.get(got.id)
      if (op) seen.push(`${op}:${got.result?.conflict ? "conflict" : got.result === "unchanged" ? "same" : got.error ? "error" : "ok"}`)
      ws.send(raw)
    })
  })
  for (const round of [1, 2, 3]) {
    const name = `copy-${round}.md`
    await writeFile(join(dir, name), PLAN)
    const page = await visit(context, A, false, false)
    await open(page, name)
    await mode(page, "Edit")
    await rich(page).getByText("First words.").click()
    await page.keyboard.press("End")
    seen.length = 0
    await page.keyboard.type(" Mine.")
    await writeFile(join(dir, name), PLAN.replace("First words.", "First words. Theirs."))
    await conflict(page).waitFor()
    await page.waitForTimeout(3000)
    say(`copy ${round}`, { seen: seen.filter((one, i) => one !== seen[i - 1]), bar: (await conflict(page).innerText()).split("\n")[0], disk: (await onDisk(name))?.slice(0, 50), stored: await stored(page), folder: (await readdir(dir)).filter((one) => one.startsWith(`copy-${round}`)) })
    await page.close()
  }
  await writeFile(join(dir, "copy-1.rove-1a2b3c4d.md"), "kept copy\n")
  const page = await visit(context, A, false, false)
  check("a kept copy beside a document is in the document list", await list(page).getByRole("button", { name: "copy-1.rove-1a2b3c4d.md" }).waitFor().then(() => true, () => false))
  await page.close()
}

void pick
void toFiles
await walk([
  ["copies", WIDE, copies],
  ["desktop-markdown", WIDE, lost(false, false)],
  ["desktop-formatted", WIDE, lost(true, false)],
  ["phone-formatted", PHONE, lost(true, true)],
])

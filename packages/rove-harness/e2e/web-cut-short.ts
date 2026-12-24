import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext } from "@playwright/test"
import { hand } from "./cross/page.ts"
import { PHONE, WIDE, WRITER, check, editor, home, pick, shoot, until, visit, walk } from "./docs/stand.ts"
import { worktree } from "./tour/seed.ts"
import { zeroNext, zeroed } from "./zero-next.ts"

const BEFORE = process.env.CUT_BEFORE !== undefined
const LINE = "a line of the file that is long enough to count\n"
let work = ""

const cut = (phone: boolean) => async (context: BrowserContext, A: string, B: string) => {
  const at = phone ? "phone" : "desktop"
  await writeFile(join(work, "long.txt"), LINE.repeat(100_000))
  await writeFile(join(work, "short.txt"), "short text")
  const { quick, mode } = hand(phone)
  const page = await visit(context, A, phone)
  let sockets = 0
  const note = (what: string) => console.log(`  ${at} ${Date.now()} ${what}`)
  page.on("console", (m) => /socket|disconnect/i.test(m.text()) && note(m.text().slice(0, 200)))
  page.on("websocket", (ws) => {
    const n = ++sockets
    let got = 0
    const waits = new Map<string, string>()
    note(`socket ${n} opens`)
    ws.on("framesent", ({ payload }) => {
      const [, id, op] = /"id":(\d+),"op":"([^"]+)"/.exec(String(payload).slice(0, 120)) ?? []
      if (id && op) waits.set(id, op)
      if (op === "diff.file") note(`socket ${n} asks ${id}`)
    })
    ws.on("framereceived", ({ payload }) => {
      got++
      const text = String(payload)
      if (text.startsWith("~")) note(`socket ${n} gets ${text.slice(0, 30)}`)
      else waits.delete(/"id":(\d+)/.exec(text.slice(0, 40))?.[1] ?? "")
    })
    ws.on("close", () => note(`socket ${n} closes after ${got} messages, waiting ${JSON.stringify([...waits])}`))
  })
  zeroNext("op diff.file", 50)
  await quick(page, "long.txt")
  const says = page.getByText(/cut off 3 times/).filter({ visible: true }).first()
  if (BEFORE) {
    await page.waitForTimeout(15_000)
    return shoot(page, `cut-short-before-${at}`)
  }
  check(`${at}: after three it stops and says so`, await until(() => says.isVisible(), 30_000))
  const [was, tries] = [sockets, zeroed()]
  await shoot(page, `cut-short-${at}`)
  await page.waitForTimeout(10_000)
  check(`${at}: and does not go on`, sockets === was && zeroed() === tries && was === 3, { sockets, was, tries, now: zeroed() })
  zeroNext("op nothing", 1)
  await quick(page, "short.txt")
  await mode(page, "Edit")
  await editor(page).first().click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type(" typed")
  check(`${at}: another file opens and saves on the same connection`, await until(async () => (await Bun.file(join(work, "short.txt")).text()) === "short text typed"))
  if (!phone) {
    await pick(page, B)
    check(`${at}: another session opens`, await until(() => page.locator(".gespenst, .xterm").filter({ visible: true }).first().isVisible()))
    check(`${at}: named ${WRITER}`, (await page.locator("body").innerText()).includes(WRITER))
  }
  if (phone) console.log(await Bun.file("/tmp/walk-drops").text())
  check(`${at}: on the connection it had`, sockets === was, { sockets, was })
}

const tooLarge = (phone: boolean) => async (context: BrowserContext, A: string) => {
  const at = phone ? "phone" : "desktop"
  await writeFile(join(work, "quotes.txt"), `${'"'.repeat(79)}\n`.repeat(Math.floor((49.9 * 1024 * 1024) / 80)))
  const page = await visit(context, A, phone)
  await hand(phone).quick(page, "quotes.txt")
  const says = page.getByText("Too large to send to this page").filter({ visible: true }).first()
  check(`${at}: a file over the limit says so`, await until(() => says.isVisible(), 40_000))
  await page.waitForTimeout(1000)
  await shoot(page, `too-large-${at}`)
}

await walk(
  [
    ["cut-desktop", WIDE, cut(false)],
    ["cut-phone", PHONE, cut(true)],
  ],
  {
    prepare: async (_, A) => {
      work = await worktree(home, A)
    },
  },
)

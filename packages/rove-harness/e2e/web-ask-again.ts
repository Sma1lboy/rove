import { appendFile, mkdir, readdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { type Chat, seedChat } from "./cross/chat.ts"
import { button, end, field, hand, has, panel, shown } from "./cross/page.ts"
import { PHONE, WIDE, address, check, editor, home, pick, shoot, until, visit, walk } from "./docs/stand.ts"
import { phoneBack } from "./phone-back.ts"
import { worktree } from "./tour/seed.ts"

const WAITS = "Too much is still loading"
const CUT = "it was cut off 3 times"
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
const PICTURE = "attach-20261223-ab12-one.png"
let chat: Chat

interface Line {
  refuse: string | null
  cut: string | null
  readonly asked: string[]
}

async function through(context: BrowserContext): Promise<Line> {
  const line: Line = { refuse: null, cut: null, asked: [] }
  await context.routeWebSocket(/\/ws(\?|$)/, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((message) => {
      const { id, op, args } = JSON.parse(String(message)) as { id: number; op: string; args?: { path?: string; length?: number } }
      if (op === "file.part" && args?.length === 1) return server.send(message)
      const ask = `${op} ${String(args?.path).split("/").at(-1)}`
      line.asked.push(ask)
      if (ask === line.refuse) return ws.send(JSON.stringify({ id, ok: false, error: { code: "ANSWER_WAITS", message: "waits" } }))
      if (ask !== line.cut) return server.send(message)
      ws.send(`~${id} 0 ${50 * 1024 * 1024} {"id":`)
      void ws.close()
      void server.close()
    })
  })
  return line
}

const times = (line: Line, ask: string) => line.asked.filter((one) => one === ask).length
const says = (page: Page, text: string, ms?: number) => until(async () => (await shown(page)).includes(text), ms)
const asksAtOnce = async (line: Line, ask: string, press: () => Promise<void>) => {
  const before = times(line, ask)
  await press()
  return until(async () => times(line, ask) > before, 300)
}
const drawn = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))

const still = async (page: Page) => {
  await until(async () => !(await page.getByText("Can't read queued").filter({ visible: true }).count()), 30_000)
  await page.mouse.move(0, 0)
  let last = ""
  await until(async () => {
    const now = (await page.screenshot({ caret: "initial" })).toString("base64")
    await page.waitForTimeout(500)
    return now === last || !(last = now)
  }, 20_000)
}

const files = (phone: boolean) => [
  { name: "again.ts", ask: phone ? "diff.file again.ts" : "files.text again.ts", ready: (page: Page) => says(page, "export const here = 1") },
  { name: "again.md", ask: "file.read again.md", ready: (page: Page) => says(page, "Words of the page") },
  { name: "again.csv", ask: "file.part again.csv", ready: (page: Page) => says(page, "pears") },
  { name: "again.wav", ask: "media.open again.wav", ready: (page: Page) => until(async () => (await panel(page).locator("audio").count()) > 0) },
]

const steps = (phone: boolean) => {
  const { menu, mode } = hand(phone)
  const at = phone ? "390" : "1440"
  const click = async (page: Page, name: string) => {
    if (phone && !(await field(page).count())) await phoneBack(page)
    await page.locator("section[data-kind='files'] button[data-row]").filter({ visible: true, hasText: name }).click()
  }

  const opened = async (context: BrowserContext, task: string) => {
    const line = await through(context)
    const page = await visit(context, task, phone)
    for (const { name, ask, ready } of files(phone)) {
      line.refuse = ask
      await click(page, name)
      check(`${at} ${name}: says it did not open`, await says(page, WAITS), await shown(page))
      line.refuse = null
      check(`${at} ${name}: a click asks for it at once`, await asksAtOnce(line, ask, () => click(page, name)))
      check(`${at} ${name}: and it opens`, await ready(page), await shown(page))
      await page.waitForTimeout(1000)
      const before = times(line, ask)
      await click(page, name)
      await drawn(page)
      check(`${at} ${name}: is not read again once it is open`, times(line, ask) === before && (await ready(page)), { before, now: times(line, ask), asked: line.asked.slice(-12), shown: await shown(page) })
    }
    await click(page, "again.ts")
    line.refuse = phone ? "files.text again.ts" : null
    await mode(page, "Edit")
    if (phone) check(`${at} the editor says it did not open`, await says(page, WAITS), await shown(page))
    line.refuse = null
    if (phone) check(`${at} the editor asks at once when the file is clicked again`, await asksAtOnce(line, "files.text again.ts", () => click(page, "again.ts")))
    check(`${at} and it opens`, await until(async () => (await editor(page).count()) > 0), await shown(page))
    line.refuse = "files.save again.ts"
    await end(page)
    await page.keyboard.type(" // mine")
    await until(async () => times(line, "files.save again.ts") > 0)
    await click(page, "again.ts")
    await drawn(page)
    check(`${at} text that is not saved stays when the file is clicked again`, await has(page, "// mine"))
  }

  const cut = async (context: BrowserContext, task: string) => {
    const line = await through(context)
    const page = await visit(context, task, phone)
    const ask = "file.part again.csv"
    line.cut = ask
    await click(page, "again.csv")
    check(`${at} a file that is cut off says so`, await says(page, CUT, 30_000), await shown(page))
    check(`${at} the page itself asked three times`, times(line, ask) === 3, times(line, ask))
    await shoot(page, `cut-file-${at}`)
    await button(page, "Retry").click()
    check(`${at} a press of Retry asks for it again, three times at most`, (await until(async () => times(line, ask) === 6, 30_000)) && (await says(page, CUT, 30_000)), times(line, ask))
    line.cut = null
    await button(page, "Retry").click()
    check(`${at} Retry brings the file`, await says(page, "pears"), await shown(page))
    check(`${at} with one more ask`, times(line, ask) === 7, times(line, ask))

    const text = phone ? "diff.file again.ts" : "files.text again.ts"
    line.cut = text
    await click(page, "again.ts")
    check(`${at} a text file that is cut off says so`, await says(page, CUT, 30_000), await shown(page))
    line.cut = null
    await click(page, "again.md")
    check(`${at} another file opens`, await says(page, "Words of the page"), await shown(page))
    await click(page, "again.ts")
    check(`${at} the first one opens when it is clicked after another`, await says(page, "export const here = 1"), await shown(page))

    const doc = "file.read again.html"
    line.cut = doc
    await click(page, "again.html")
    await (phone ? menu(page, "Preview") : button(page, "Preview").click())
    check(`${at} a page that is cut off says so`, await says(page, CUT, 30_000), await shown(page))
    line.cut = null
    const before = times(line, doc)
    await (phone ? menu(page, "Reload") : button(page, "Reload").click())
    check(`${at} Reload asks for it again`, await until(async () => times(line, doc) > before), times(line, doc))
    check(`${at} and it is no longer cut off`, await until(async () => !(await shown(page)).includes(CUT)), await shown(page))
  }

  const picture = async (context: BrowserContext) => {
    const line = await through(context)
    const page = await context.newPage()
    page.setDefaultTimeout(15_000)
    await context.addInitScript((task) => {
      if (window !== window.top) return
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${task}::tab-1`]: "chat" }))
      localStorage.setItem("rove.web.chatSidebar", "1")
      localStorage.setItem("rove.web.panels", JSON.stringify({ [task]: { columns: [{ kind: "chat" }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
    }, chat.task)
    const ask = `attachment.get ${PICTURE}`
    line.cut = ask
    await page.goto(address())
    await pick(page, chat.task, phone)
    const image = (state: string) => page.locator(`[data-image-state="${state}"]`).filter({ visible: true }).first()
    const refused = await until(async () => times(line, ask) === 3 && (await image("failed").isVisible()), 30_000)
    check(`${at} a picture that is cut off three times has a Retry`, refused, times(line, ask))
    await shoot(page, `cut-picture-${at}`)
    line.cut = null
    await image("failed").getByRole("button", { name: "Retry" }).click()
    check(`${at} Retry brings the picture`, await until(() => image("ready").isVisible()), times(line, ask))
    if (process.env.ROVE_DOCS_SHOTS) await still(page)
    await shoot(page, `picture-${at}`)
  }
  return { opened, cut, picture }
}

const [wide, phone] = [steps(false), steps(true)]

await walk(
  [
    ["opened", WIDE, wide.opened],
    ["opened-phone", PHONE, phone.opened],
    ["cut", WIDE, wide.cut],
    ["cut-phone", PHONE, phone.cut],
    ["picture", WIDE, wide.picture],
    ["picture-phone", PHONE, phone.picture],
  ],
  {
    prepare: async (_, A) => {
      const work = await worktree(home, A)
      await writeFile(join(work, "again.ts"), "export const here = 1\n")
      await writeFile(join(work, "again.md"), "# Page\n\nWords of the page.\n")
      await writeFile(join(work, "again.html"), "<p>Words of the site</p>\n")
      await writeFile(join(work, "again.csv"), "fruit,count\npears,3\n")
      const wav = Buffer.alloc(44 + 8000)
      wav.write("RIFF")
      wav.writeUInt32LE(36 + 8000, 4)
      wav.write("WAVEfmt ", 8)
      wav.writeUInt32LE(16, 16)
      wav.writeUInt16LE(1, 20)
      wav.writeUInt16LE(1, 22)
      wav.writeUInt32LE(8000, 24)
      wav.writeUInt32LE(8000, 28)
      wav.writeUInt16LE(1, 32)
      wav.writeUInt16LE(8, 34)
      wav.write("data", 36)
      wav.writeUInt32LE(8000, 40)
      await writeFile(join(work, "again.wav"), wav.fill(128, 44))

      const image = join(home.home, ".rove/attachments", PICTURE)
      await mkdir(join(home.home, ".rove/attachments"), { recursive: true })
      await writeFile(image, Buffer.from(PIXEL, "base64"))
      chat = await seedChat("Look at the picture", () => "It is here.")
      const projects = join(home.home, ".claude/projects")
      const folder = (await readdir(projects)).find((name) => name.endsWith("dunlin")) as string
      const log = (await readdir(join(projects, folder))).find((name) => name.endsWith(".jsonl")) as string
      const sessionId = log.replace(".jsonl", "")
      const message = { role: "user", content: `And this one\n\nimages[0]: ${image}` }
      const said = { type: "user", uuid: `${sessionId}-picture`, sessionId, cwd: chat.dir, timestamp: new Date().toISOString(), message }
      await appendFile(join(projects, folder, log), `${JSON.stringify(said)}\n`)
    },
  },
)

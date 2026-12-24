import { mkdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { type Chat, seedChat } from "./cross/chat.ts"
import { PHONE, WIDE, address, check, home, list, pick, shoot, text, until, visit, walk } from "./docs/stand.ts"
import { api } from "./tour/seed.ts"

let chat: Chat
let docs = ""
const panel = (page: Page) => page.locator("section[data-kind='browser']").filter({ visible: true })
const doc = (page: Page, name: string) => page.locator(`[data-doc='${name}']`).filter({ visible: true })
const link = (page: Page, words: string) => page.getByRole("link", { name: words, exact: true }).filter({ visible: true })
const shows = (page: Page, words: string) => until(async () => (await panel(page).first().innerText().catch(() => "")).includes(words), 6000)

const inDocument = (phone: boolean) => async (context: BrowserContext) => {
  const at = phone ? 390 : 1440
  const say = (what: string, ok: boolean, detail: unknown = "") => check(`${at}: ${what}`, ok, detail)
  const fresh = async () => {
    const page = await visit(context, chat.task, phone)
    await list(page).getByRole("button", { name: "plan.md" }).click()
    await text(page).getByText("Rollout plan").waitFor()
    return page
  }
  await rm(join(docs, "later.md"), { force: true })
  const page = await fresh()
  await until(async () => (await link(page, "the checklist").count()) === 1, 4000)
  if (!phone) await Bun.sleep(2500)
  await shoot(page, `doc-links-${at}`)
  say("the document and the full path are links", (await link(page, "the checklist").count()) === 1 && (await link(page, "the limiter").count()) === 1)
  say("a relative path that leads nowhere, an anchor and a script are not", (await text(page).getByRole("link").allInnerTexts()).join() === "the checklist,the limiter,the website", await text(page).getByRole("link").allInnerTexts())
  await writeFile(join(docs, "later.md"), "# Later\n")
  say("a document added meanwhile becomes a link by itself", await until(async () => (await link(page, "what comes later").count()) === 1))
  await link(page, "the checklist").click({ timeout: 4000 })
  await doc(page, "checklist.md").getByText("Watch the error rate").waitFor()
  say("a relative link opens the other document, with its History", (await page.getByRole("radio", { name: "History" }).filter({ visible: true }).count()) === 1)
  await page.close()
  const other = await fresh()
  await other.keyboard.press("Tab")
  await link(other, "the limiter").focus()
  await other.keyboard.press("Enter")
  say("a full path opens that file, from the keyboard too", await shows(other, "LIMIT = 20"))
  await shoot(other, `doc-links-file-${at}`)
  await other.close()
}

const inChat = (phone: boolean) => async (context: BrowserContext) => {
  const at = phone ? 390 : 1440
  await context.addInitScript(
    ([id, narrow]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.chatSidebar", "1")
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns: [{ kind: "chat" }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: narrow ? "chat" : "files" }))
    },
    [chat.task, phone] as const,
  )
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  await page.goto(address())
  await pick(page, chat.task, phone)
  const badge = (name: string, nth = 0) => page.locator("[data-mention='file']").filter({ hasText: name }).filter({ visible: true }).nth(nth)
  await badge("plan.md").click()
  await shows(page, "Rollout plan")
  await Bun.sleep(phone ? 600 : 2500)
  await shoot(page, `chat-doc-${at}`)
  check(`${at}: a project document linked from the chat opens as the shared document`, (await doc(page, "plan.md").count()) === 1)
  if (phone) await page.locator("[data-tp-region='workspace'] button").filter({ visible: true }).first().click()
  await badge("plan.md", 1).click()
  check(`${at}: a line in the link scrolls the document to it`, await until(async () => (await text(page).evaluate((el) => el.scrollTop)) > 300, 5000))
  if (phone) await page.locator("[data-tp-region='workspace'] button").filter({ visible: true }).first().click()
  await badge("guide.md").click()
  check(`${at}: a file of the session still opens as a file`, await until(async () => (await page.getByText("words nobody wrote").count()) > 0, 2000))
  const next = link(page, "the next page")
  check(`${at}: the preview of a file links to the file next to it`, await until(async () => (await next.count()) === 1, 4000))
  await Bun.sleep(600)
  await shoot(page, `preview-links-${at}`)
  await next.click({ timeout: 4000 })
  check(`${at}: and opens it`, await shows(page, "Second page"))
}

await walk(
  [
    ["wide", WIDE, inDocument(false)],
    ["phone", PHONE, inDocument(true)],
    ["chat-wide", WIDE, inChat(false)],
    ["chat-phone", PHONE, inChat(true)],
  ],
  {
    prepare: async () => {
      const web = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks.find((task) => task.title === "Dark mode for settings page")
      docs = (api(home, ["doc-list", "--task-id", web?.id as string]) as { dir: string }).dir
      chat = await seedChat("Plan the rollout", (dir) => `The plan is in [plan.md](${docs}/plan.md), and [guide.md](${dir}/docs/guide.md) explains the app. See [its end](${docs}/plan.md:130).`)
      await mkdir(docs, { recursive: true })
      await mkdir(join(chat.dir, "docs"), { recursive: true })
      await writeFile(join(chat.dir, "limiter.ts"), "export const LIMIT = 20\n")
      await writeFile(join(chat.dir, "docs/guide.md"), "# Guide of the app\n\nThen read [the next page](./next.md).\n")
      await writeFile(join(chat.dir, "docs/next.md"), "# Second page\n")
      await writeFile(join(docs, "checklist.md"), "# Checklist\n\n1. Watch the error rate for an hour.\n")
      await writeFile(
        join(docs, "plan.md"),
        `# Rollout plan\n\nWork through [the checklist](checklist.md) first, then raise the limit in [the limiter](${chat.dir}/limiter.ts).\n\nThe reasons are on [the website](https://example.com/limits), and [what comes later](later.md) is not written yet.\n\nNot links: [a source file](src/math.ts), [a section](#plan), [a script](javascript:alert(1)).\n${"\nMore.\n".repeat(60)}\nThe last word.\n`,
      )
    },
  },
)

import { mkdir, realpath } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { type Chat, say } from "./away/fixture.ts"
import { PHONE, WIDE, address, browser, check, home, pick, shoot, visit, walk } from "./docs/stand.ts"
import { standInClaude } from "./far/claude.ts"
import { FLOW, LINKED, block, draws, put } from "./previews/samples.ts"
import { api, worktree } from "./tour/seed.ts"

if (!process.env.ROVE_WALK_BRIDGE) {
  console.error("This walk needs two computers: on a throwaway Linux, run e2e/far/setup.sh and set ROVE_WALK_BRIDGE to e2e/far/bridge.sh")
  process.exit(1)
}
const WRONG = "HUB COPY of the wrong computer"
let chatId = ""

const shown = (page: Page, selector: string) => page.locator(selector).filter({ visible: true }).first()
const seen = (page: Page, selector: string, ms = 20_000) =>
  shown(page, selector)
    .waitFor({ timeout: ms })
    .then(
      () => true,
      () => false,
    )
const opens = (page: Page, ready: string) => draws(page.locator("section[data-kind='browser']").filter({ visible: true }).first(), ready).then(() => true, () => false)
const said = async (page: Page) => (await page.locator("body").innerText()).slice(-500)

async function plays(page: Page): Promise<unknown> {
  return shown(page, "video")
    .evaluate(async (el: HTMLVideoElement) => {
      el.muted = true
      await el.play()
      for (let i = 0; i < 100 && el.currentTime < 0.3; i++) await new Promise((next) => setTimeout(next, 100))
      el.currentTime = 8
      for (let i = 0; i < 100 && (el.seeking || el.currentTime < 8.1); i++) await new Promise((next) => setTimeout(next, 100))
      el.pause()
      return el.seeking ? 0 : el.currentTime
    })
    .catch((err) => {
      if (/crashed/.test(String(err))) throw err
      return String(err)
    })
}

const fresh = (phone: boolean): Promise<BrowserContext> => browser.newContext(phone ? PHONE : WIDE)

async function onceMoreIfItCrashed(run: () => Promise<void>): Promise<void> {
  try {
    await run()
  } catch (err) {
    if (!/crashed|has been closed/.test(String(err))) throw err
    console.log(`· the browser itself crashed; this step runs once more: ${String(err).split("\n")[0]}`)
    await run()
  }
}

async function files(A: string, phone: boolean): Promise<void> {
  const name = phone ? "phone" : "desktop"
  for (const [file, ready] of [...LINKED, ["plan.md", '[data-md-diagram="drawn"]'], ["clip.webm", "video"]] as const)
    await onceMoreIfItCrashed(async () => {
      const page = await visit(await fresh(phone), A, phone)
      const row = (words: string) => page.locator("section[data-kind='files']").getByText(words, { exact: true }).filter({ visible: true }).first()
      await row("out").waitFor()
      await page.waitForTimeout(1000)
      if (!(await row(file).count())) await row("out").click()
      await row(file).click()
      check(`${name}: ${file} of a session on another computer opens`, await opens(page, ready), await said(page))
      check(`${name}: ${file} is not this computer's file`, !(await page.locator("body").innerText()).includes(WRONG))
      if (file === "clip.webm") {
        const at = await plays(page)
        check(`${name}: its recording plays and seeks`, typeof at === "number" && at > 8, at)
      }
      await shoot(page, `far-${file}-${name}`)
      await page.context().close()
    })
}

async function openChat(phone: boolean): Promise<Page> {
  const page = await (await fresh(phone)).newPage()
  page.setDefaultTimeout(20_000)
  page.on("pageerror", (err) => check(`no page error (${err.message})`, false))
  await page.addInitScript((id) => {
    if (window !== window.top) return
    localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "chat" }))
  }, chatId)
  await page.goto(address())
  await pick(page, chatId, phone)
  if (!(await seen(page, '[data-tp-part="transcript"]', 5000))) await shown(page, "button:has(svg.tabler-icon-message-circle), [data-block-tab^='chat:']:has(svg.tabler-icon-message-circle)").click()
  return page
}

async function chat(phone: boolean): Promise<void> {
  const name = `${phone ? "phone" : "desktop"}, chat`
  const first = await openChat(phone)
  check(`${name}: a diagram is drawn`, await seen(first, '[data-tp-part="transcript"] [data-md-diagram="drawn"]'), await said(first))
  const at = await plays(first)
  check(`${name}: a recording on the other computer plays and seeks`, typeof at === "number" && at > 8, at)
  await shoot(first, `far-chat-${phone ? "phone" : "desktop"}`)
  await first.context().close()
  for (const [file, ready] of LINKED)
    await onceMoreIfItCrashed(async () => {
      const page = await openChat(phone)
      await page.locator('[data-tp-part="transcript"] [data-mention="file"]', { hasText: file }).filter({ visible: true }).first().click()
      check(`${name}: a link to ${file} opens it`, await opens(page, ready), await said(page))
      await page.context().close()
    })
}

await walk(
  [
    ["files", WIDE, (_, A) => files(A, false)],
    ["files-phone", PHONE, (_, A) => files(A, true)],
    ["chat", WIDE, () => chat(false)],
    ["chat-phone", PHONE, () => chat(true)],
  ],
  {
    prepare: async (root, A) => {
      await put(join(await worktree(home, A), "out"))
      await standInClaude()
      const made = api(home, ["add", "--repo", join(root, "acme-api"), "--no-parent", "--title", "Report the numbers", "--command", "claude", "--prompt", "Show me the files"]) as { taskId: string }
      chatId = made.taskId
      const cwd = await realpath(await worktree(home, chatId))
      await put(join(cwd, "out"))
      const { tabs } = api(home, ["get-task", "--task-id", chatId]) as { tabs?: { sessionId?: string }[] }
      const sessionId = tabs?.[0]?.sessionId ?? ""
      const file = join(home.home, ".claude/projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${sessionId}.jsonl`)
      await mkdir(dirname(file), { recursive: true })
      const talk: Chat = { taskId: chatId, title: "Report the numbers", file, cwd, sessionId, n: 0 }
      await say(talk, "user", "Show me the files")
      const links = LINKED.map(([name]) => `[${name}](${join(cwd, "out", name)})`).join(" ")
      await say(talk, "assistant", `${links}\n\n${block(FLOW)}\n\n[clip.webm](${join(cwd, "out/clip.webm")})`)
    },
  },
)

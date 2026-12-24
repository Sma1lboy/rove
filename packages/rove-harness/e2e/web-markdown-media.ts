import { copyFile, mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { quick } from "./combined/open.ts"
import { tone } from "./combined/samples.ts"
import { type Chat, seedChat } from "./cross/chat.ts"
import { PHONE, WIDE, address, check, home, pick, shoot, until, walk } from "./docs/stand.ts"

let chat: Chat
const PICTURES = join(import.meta.dirname, "../../../docs/assets/clients")
const NOTES = `# What changed

The page before:

![Before](img/before.png)

The whole flow:

![](./demo.webm)

What it sounds like: ![](../sound/tone.wav)

The new page is in [the full picture](img/full.png).

Not here: ![a lost picture](img/gone.png)

![from another site](https://example.com/a.png)

[![to the next page](img/before.png)](next.md)
`
const panel = (page: Page) => page.locator("section[data-kind='browser']").filter({ visible: true })

const opened = (phone: boolean) => async (context: BrowserContext) => {
  const at = phone ? 390 : 1440
  const say = (what: string, ok: boolean, detail: unknown = "") => check(`${at}: ${what}`, ok, detail)
  const outside: string[] = []
  await context.route("https://example.com/**", (route) => {
    outside.push(route.request().url())
    return route.abort()
  })
  await context.addInitScript(
    ([id]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns: [{ kind: "files" }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "files" }))
    },
    [chat.task],
  )
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  await page.goto(address())
  await pick(page, chat.task, phone)
  if (phone) await page.getByLabel("Search text in files").filter({ visible: true }).first().waitFor()
  await quick(page, phone, "docs/notes.md")
  const body = panel(page).first()
  await body.getByText("What changed").first().waitFor()
  const pictures = body.locator("[data-image-state='ready'] img")
  const drawn = () => pictures.evaluateAll((all) => all.filter((one) => (one as HTMLImageElement).naturalWidth > 0).length)
  say("a linked picture and an embedded one are both drawn", await until(async () => (await drawn()) >= 2, 6000), await drawn())
  say("the words of a link to a picture stay", (await body.getByRole("link", { name: "the full picture" }).count()) === 1)
  await until(async () => (await body.locator("video, audio").count()) === 2, 4000)
  await Bun.sleep(1200)
  await shoot(page, `markdown-media-${at}`)
  const plays = (tag: "video" | "audio") =>
    body.locator(tag).first().evaluate(async (el: HTMLMediaElement) => {
      el.scrollIntoView({ block: "center" })
      el.muted = true
      await el.play()
      for (let i = 0; i < 60 && el.currentTime < 0.3; i++) await new Promise((r) => setTimeout(r, 100))
      return el.currentTime >= 0.3
    }).catch(() => false)
  for (const tag of ["video", "audio"] as const) say(`the ${tag} plays in the text`, (await until(async () => (await body.locator(tag).count()) > 0, 4000)) && (await plays(tag)))
  await shoot(page, `markdown-media-${at}-played`)
  say("a picture that is not there stays a link", (await body.getByRole("link", { name: "a lost picture" }).count()) === 1)
  say("a picture on another site is not fetched by itself", outside.length === 0 && (await body.locator("[data-image-state='external']").count()) === 1, outside)
  if ((await pictures.count()) > 0) {
    const src = await pictures.first().getAttribute("src")
    await copyFile(join(PICTURES, "web-workspace.png"), join(chat.dir, "docs/img/before.png"))
    await writeFile(join(chat.dir, "docs/notes.md"), `${NOTES}\nOne more line.\n`)
    await body.getByText("One more line.").waitFor()
    say("a picture that changed is read again with the text", await until(async () => (await pictures.first().getAttribute("src")) !== src, 5000))
    await copyFile(join(PICTURES, "web-usage-stats.png"), join(chat.dir, "docs/img/before.png"))
    await writeFile(join(chat.dir, "docs/notes.md"), NOTES)
    await pictures.first().click()
    say("a press enlarges a picture", await until(async () => (await page.getByRole("dialog").count()) === 1, 4000))
    await shoot(page, `markdown-media-${at}-large`)
    await page.keyboard.press("Escape")
    await until(async () => (await page.getByRole("dialog").count()) === 0, 4000)
  }
  const next = pictures.last()
  if ((await pictures.count()) > 0) await next.click()
  else await body.getByRole("link", { name: "to the next page" }).click()
  await body.getByText("Second page").waitFor()
  say("a picture that is a link opens what it leads to, and nothing else", (await page.getByRole("dialog").count()) === 0)
}

await walk([["wide", WIDE, opened(false)], ["phone", PHONE, opened(true)]], {
  prepare: async () => {
    chat = await seedChat("Show what changed", (dir) => `See [notes.md](${dir}/docs/notes.md).`)
    await mkdir(join(chat.dir, "docs/img"), { recursive: true })
    await mkdir(join(chat.dir, "sound"), { recursive: true })
    await copyFile(join(PICTURES, "web-usage-stats.png"), join(chat.dir, "docs/img/before.png"))
    await copyFile(join(PICTURES, "web-workspace.png"), join(chat.dir, "docs/img/full.png"))
    await copyFile(join(import.meta.dirname, "fixtures/clip.webm"), join(chat.dir, "docs/demo.webm"))
    await writeFile(join(chat.dir, "sound/tone.wav"), tone(12))
    await writeFile(join(chat.dir, "docs/notes.md"), NOTES)
    await writeFile(join(chat.dir, "docs/next.md"), "# Second page\n")
  },
})

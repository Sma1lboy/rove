import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Locator, Page } from "@playwright/test"
import { PHONE, WIDE, browser, check, dir, editor, grab, home, late, list, mode, open, rich, shoot, until, visit, walk } from "./docs/stand.ts"
import { worktree } from "./tour/seed.ts"

const PLAN = "# Release plan\n\nShip the login fix first.\n\n- [ ] Tell support\n\n![Chart](./chart.png)\n\n<script>document.title = 'ran'</script>\n"
const NEXT = PLAN.replace("Ship the login fix first.", "Ship the rate limiter first.")

const pages = new Map<string, string>()
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    const url = new URL(req.url)
    if (req.method === "POST") {
      pages.set(url.searchParams.get("series") ?? "", await req.text())
      return Response.json({ ok: true })
    }
    const html = pages.get(url.pathname.split("/").pop() ?? "")
    return new Response(html ?? "none", { status: html ? 200 : 404, headers: { "content-type": "text/html" } })
  },
})

let work = ""
const read = (path: string) => readFile(path, "utf8").catch(() => null)
const dialogOf = (page: Page) => page.getByRole("dialog")
const button = (page: Page, name: string) => dialogOf(page).getByRole("button", { name, exact: true })
const settled = async (page: Page) => {
  const place = async () => JSON.stringify(await button(page, "Overwrite").boundingBox())
  let last = await place()
  await until(async () => {
    await page.waitForTimeout(300)
    const now = await place()
    return now === last || !(last = now)
  })
}
const choose = async (page: Page, item: string) => {
  await list(page).getByRole("button", { name: "plan.md" }).click({ button: "right" })
  await page.getByRole("menuitem", { name: item }).click()
}

async function importing(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A)
  await list(page).getByRole("button", { name: "Import a file" }).click()
  const files = dialogOf(page).locator("[data-doc-files]")
  await files.getByRole("button", { name: "docs/plan.md" }).waitFor()
  check("the repository's Markdown files are offered", (await files.innerText()).includes("README.md"))
  await dialogOf(page).getByLabel("File", { exact: true }).fill("plan")
  await files.getByRole("button", { name: "docs/plan.md" }).click()
  await page.waitForTimeout(300)
  const picked = files.getByRole("button", { name: "docs/plan.md", pressed: true })
  check("the file picked stays in the list, marked", (await picked.count()) === 1)
  await shoot(page, "import-desktop")
  await button(page, "Import").click()
  await page.locator("[data-doc='plan.md']").waitFor()
  check("Import copies the text and opens it", (await read(join(dir, "plan.md"))) === PLAN)
  await mode(page, "History")
  await page.locator("[data-doc-history]").getByText("imported it from").waitFor()
  check("the history says where it came from", true)

  await list(page).getByRole("button", { name: "Import a file" }).click()
  await dialogOf(page).getByLabel("File", { exact: true }).fill("docs/plan.md")
  await button(page, "Import").click()
  await dialogOf(page).getByText("already exists").waitFor()
  await dialogOf(page).getByLabel("Save as").fill("copy.md")
  await button(page, "Import").click()
  check("a taken name asks for another", await until(async () => (await read(join(dir, "copy.md"))) === PLAN))
}

async function hurried(context: BrowserContext, A: string): Promise<void> {
  await late(context, ["files.list", "doc.exportPreview"], 2500)
  const page = await visit(context, A)
  const steady = async (what: string, name: string, arrived: Locator) => {
    const pressed = button(page, name)
    await pressed.waitFor()
    await dialogOf(page).evaluate((el) => Promise.all(el.getAnimations().map((one) => one.finished)))
    const { y } = await grab(page, pressed)
    const waiting = await dialogOf(page).locator("[data-pending]").count()
    await arrived.waitFor()
    const moved = ((await pressed.boundingBox())?.y ?? -1) - y
    check(`${what}: ${name} stays under the pointer while the rest loads`, waiting === 1 && Math.abs(moved) < 0.5, { waiting, moved })
    await page.mouse.up()
    await dialogOf(page).waitFor({ state: "detached" })
  }
  await list(page).getByRole("button", { name: "Import a file" }).click()
  await steady("importing", "Cancel", dialogOf(page).locator("[data-doc-files] button").first())
  await writeFile(join(dir, "late.md"), "Late.\n")
  await list(page).getByRole("button", { name: "late.md" }).click({ button: "right" })
  await page.getByRole("menuitem", { name: "Save a copy to…" }).click()
  await steady("exporting", "Cancel", dialogOf(page).locator("[data-export-preview]"))
}

async function exporting(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A)
  await writeFile(join(dir, "plan.md"), NEXT)
  await choose(page, "Save a copy to…")
  const preview = dialogOf(page).locator("[data-export-preview]")
  await preview.getByText("Ship the rate limiter first.").waitFor()
  const target = await dialogOf(page).locator("input").inputValue()
  check("the copy goes back to where it came from", target === join(work, "docs/plan.md"), target)
  await page.waitForTimeout(300)
  await shoot(page, "export-desktop")
  await dialogOf(page).locator("input").fill("")
  await page.waitForTimeout(800)
  check("an empty path writes nowhere", await button(page, "Overwrite").isDisabled())
  await dialogOf(page).locator("input").fill(target)
  await until(() => button(page, "Overwrite").isEnabled())
  await writeFile(join(work, "docs/plan.md"), "someone else's text\n")
  await button(page, "Overwrite").click()
  await dialogOf(page).getByText("changed just now").waitFor()
  check("a file that changed meanwhile is not overwritten", (await read(join(work, "docs/plan.md"))) === "someone else's text\n")
  await preview.getByText("someone else's text").waitFor()
  await settled(page)
  await button(page, "Overwrite").click()
  check("after seeing the new difference, it is", await until(async () => (await read(join(work, "docs/plan.md"))) === NEXT))

  await choose(page, "Save a copy to…")
  await dialogOf(page).getByText("already has this text").waitFor()
  await dialogOf(page).locator("input").fill("notes/new.md")
  await dialogOf(page).getByText("does not exist").or(dialogOf(page).getByText("no file there yet")).first().waitFor()
  await button(page, "Save copy").click()
  check("a folder that is not there yet works too", await until(async () => (await read(join(work, "notes/new.md"))) === NEXT))

  const saved = page.waitForEvent("download")
  await choose(page, "Download")
  const path = await (await saved).path()
  check("Download gives the same file", (await read(path)) === NEXT)

  let downloads = 0
  page.on("download", () => downloads++)
  await writeFile(join(dir, "plan.md"), new Uint8Array([1, 0, 2]))
  await choose(page, "Download")
  const refused = await until(() => page.getByText("not UTF-8 text").isVisible(), 3000)
  check("a file that is not text says so instead of saving an empty one", refused && downloads === 0, downloads)
  await writeFile(join(dir, "plan.md"), NEXT)
}

async function servePages(): Promise<void> {
  const state = join(home.home, ".config/rove/state.json")
  const kept = JSON.parse((await read(state)) ?? "{}") as object
  await writeFile(state, JSON.stringify({ ...kept, "pages.server": server.url.origin }))
}

const together = (phone: boolean) => async (context: BrowserContext, A: string, B: string) => {
  const on = phone ? "phone" : "desktop"
  const name = `both-${on}.md`
  const held = async (words: string) => (await read(join(dir, name)))?.includes(words) === true
  await servePages()
  await writeFile(join(dir, name), `# Both ${on}\n\nFirst text.\n`)
  const other = await visit(await browser.newContext(phone ? PHONE : WIDE), B, phone)
  await open(other, name)
  await mode(other, "Edit")
  const type = async (words: string) => {
    await editor(other).click()
    await other.keyboard.press("ControlOrMeta+End")
    await other.keyboard.type(words)
  }
  const page = await visit(context, A)
  const share = async () => {
    await list(page).getByRole("button", { name }).click({ button: "right" })
    await page.getByRole("menuitem", { name: "Share…" }).click()
  }
  const frame = dialogOf(page).frameLocator("iframe")
  const send = dialogOf(page).getByRole("button", { name: /^(Publish|Update page)$/ })
  const online = (words: string) => [...pages.values()].join().includes(words)
  await share()
  await frame.getByText("First text.").waitFor()
  await type(`Unseen on ${on}.`)
  await until(() => held(`Unseen on ${on}.`))
  await send.click()
  await dialogOf(page).getByText("changed since you opened this").waitFor()
  check(`${on}: words another session just typed are not published unseen`, !online(`Unseen on ${on}`))
  await frame.getByText(`Unseen on ${on}.`).waitFor()
  await Promise.all([type(` Typed meanwhile on ${on}.`), send.click()])
  const all = `Unseen on ${on}. Typed meanwhile on ${on}.`
  check(`${on}: typing during a publish loses nothing`, (await until(() => held(all))) && (await editor(other).innerText()).includes(all), await read(join(dir, name)))
  await until(async () => (await button(page, "Done").count()) > 0 || (await send.isEnabled()))
  check(`${on}: nor is it published before it was shown`, !online(`meanwhile on ${on}`))
  await page.keyboard.press("Escape")
  await dialogOf(page).waitFor({ state: "hidden" })
  await share()
  await frame.getByText(all).waitFor()
  await send.click()
  check(`${on}: opened again, the page carries all of it`, await until(() => online(all)))
  await shoot(page, `share-together-${on}`)
}

async function lapseShown(page: Page): Promise<boolean> {
  const line = dialogOf(page).getByText("share it again to bring the same link back")
  if ((await line.count()) === 0) return false
  return line.evaluate((el) => {
    const box = el.getBoundingClientRect()
    return [box.top + 2, box.bottom - 2].every((y) => document.elementFromPoint(box.left + 4, y) === el)
  })
}

async function sharing(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A)
  await choose(page, "Share…")
  await dialogOf(page).locator("[data-share-setup]").waitFor()
  const setup = await dialogOf(page).innerText()
  check("without a page server it says how to set one up", setup.includes("pages.server"))
  check("and on which computer", setup.includes("the computer this session runs on"), setup)
  await page.waitForTimeout(400)
  await shoot(page, "share-setup-desktop")
  await servePages()
  await button(page, "Check again").click()
  const frame = dialogOf(page).frameLocator("iframe")
  await frame.getByText("Ship the rate limiter first.").waitFor()
  check("the preview runs nothing from the document", (await frame.locator("script").count()) === 0)
  check("pictures that stay behind are counted", (await dialogOf(page).innerText()).includes("left out: 1"))
  check("the page's name is shown first", (await dialogOf(page).innerText()).includes("named “Release plan”"))
  check("nothing is published by looking", pages.size === 0)
  await page.waitForTimeout(300)
  await shoot(page, "share-desktop")
  await button(page, "Publish").click()
  const link = dialogOf(page).getByLabel("Link", { exact: true })
  await link.waitFor()
  const url = await link.inputValue()
  const out = await context.newPage()
  await out.goto(url)
  await out.getByText("Ship the rate limiter first.").waitFor()
  check("the link opens the page, and its script stays text", (await out.title()) === "Release plan", await out.title())
  await shoot(out, "share-page-desktop")
  await out.close()
  await shoot(page, "share-published-desktop")
  check("after publishing it shows, without scrolling, that the page can lapse", await lapseShown(page))
  await page.setViewportSize(PHONE.viewport)
  await page.waitForTimeout(300)
  await shoot(page, "share-published-phone")
  check("phone: the same line shows without scrolling", await lapseShown(page))
  await page.setViewportSize(WIDE.viewport)
  await button(page, "Done").click()

  await writeFile(join(dir, "plan.md"), PLAN)
  await choose(page, "Share…")
  await frame.getByText("Ship the login fix first.").waitFor()
  await writeFile(join(dir, "plan.md"), `${PLAN}\nA secret line.\n`)
  await button(page, "Update page").click()
  await dialogOf(page).getByText("changed since you opened this").waitFor()
  check("text you have not seen is not published", ![...pages.values()].join().includes("secret"))
  await frame.getByText("A secret line.").waitFor()
  await button(page, "Update page").click()
  await dialogOf(page).getByText("Version 2").waitFor()
  check("the next version keeps the link", (await link.inputValue()) === url && pages.size === 1)
}

async function typed(context: BrowserContext, A: string, markdown: boolean): Promise<void> {
  const where = markdown ? "" : "formatted: "
  await writeFile(join(dir, "plan.md"), PLAN)
  const page = await visit(context, A, false, markdown)
  await open(page, "plan.md")
  await mode(page, "Edit")
  const type = async (words: string) => {
    if (markdown) await editor(page).click()
    else await rich(page).getByText("Ship the login fix first.").click()
    await page.keyboard.press(markdown ? "ControlOrMeta+End" : "End")
    await page.keyboard.type(markdown ? `\n${words}\n` : ` ${words}`)
  }
  await type("Typed before saving a copy.")
  await choose(page, "Save a copy to…")
  const preview = dialogOf(page).locator("[data-export-preview]")
  await preview.waitFor()
  check(`${where}words typed a moment ago are in the copy`, await until(async () => (await preview.innerText()).includes("Typed before saving a copy."), 4000), await preview.innerText())
  await page.waitForTimeout(300)
  await shoot(page, `typed-export-${markdown ? "desktop" : "formatted"}`)
  await page.keyboard.press("Escape")
  await dialogOf(page).waitFor({ state: "detached" })

  await type("Typed before sharing.")
  await choose(page, "Share…")
  const shared = dialogOf(page).frameLocator("iframe").locator("body")
  await shared.waitFor()
  check(`${where}and on the page to share`, await until(async () => (await shared.innerText()).includes("Typed before sharing."), 4000), await shared.innerText())
  await page.keyboard.press("Escape")
  await dialogOf(page).waitFor({ state: "detached" })

  await type("Typed before downloading.")
  const saved = page.waitForEvent("download")
  await choose(page, "Download")
  const file = await read(await (await saved).path())
  check(`${where}and in the download`, file?.includes("Typed before downloading.") === true, file)

  await type("Not saved yet.")
  await Bun.sleep(300)
  await writeFile(join(dir, "plan.md"), NEXT)
  await choose(page, "Share…")
  const said = await until(() => page.getByText("First choose what to do about the change on disk.").isVisible(), 4000)
  check(`${where}text that cannot be saved opens nothing and says why`, said && (await dialogOf(page).count()) === 0)
  await page.waitForTimeout(500)
  await shoot(page, `typed-unsaved-${markdown ? "desktop" : "formatted"}`)
  check("and the text on disk stays", (await read(join(dir, "plan.md"))) === NEXT)
}

async function phone(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A, true)
  for (const [item, name] of [
    ["Share…", "share-phone"],
    ["Save a copy to…", "export-phone"],
  ] as const) {
    await list(page).getByRole("button", { name: "plan.md" }).dispatchEvent("contextmenu", { bubbles: true })
    await page.getByRole("menuitem", { name: item }).click()
    await dialogOf(page).locator("iframe, [data-export-preview]").first().waitFor()
    await page.waitForTimeout(800)
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    check(`phone: ${name} is not wider than the screen`, wide <= 0, wide)
    await shoot(page, name)
    await dialogOf(page).getByRole("button", { name: "Close" }).click()
    await dialogOf(page).waitFor({ state: "detached" })
  }
  await list(page).getByRole("button", { name: "Import a file" }).click()
  await dialogOf(page).locator("[data-doc-files] button").first().waitFor()
  await page.waitForTimeout(500)
  await shoot(page, "import-phone")
  await page.keyboard.press("Escape")
  await dialogOf(page).waitFor({ state: "detached" })
  await open(page, "plan.md")
  await mode(page, "Edit")
  await editor(page).tap()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type("\nTyped on the phone.\n")
  await page.getByRole("button", { name: "More", exact: true }).filter({ visible: true }).click()
  await page.getByText("Save a copy to…").filter({ visible: true }).click()
  const preview = dialogOf(page).locator("[data-export-preview]")
  await preview.waitFor()
  check("phone: words typed a moment ago are in the copy", await until(async () => (await preview.innerText()).includes("Typed on the phone."), 4000), await preview.innerText())
  await page.waitForTimeout(500)
  await shoot(page, "typed-export-phone")
}

await walk(
  [
    ["import", WIDE, importing],
    ["export", WIDE, exporting],
    ["share", WIDE, sharing],
    ["typed", WIDE, (context, A) => typed(context, A, true)],
    ["typed-formatted", WIDE, (context, A) => typed(context, A, false)],
    ["together-desktop", WIDE, together(false)],
    ["together-phone", WIDE, together(true)],
    ["phone", PHONE, phone],
    ["hurried", WIDE, hurried],
  ],
  {
    prepare: async (_root, A) => {
      work = await worktree(home, A)
      await mkdir(join(work, "docs"), { recursive: true })
      await writeFile(join(work, "docs/plan.md"), PLAN)
    },
  },
)

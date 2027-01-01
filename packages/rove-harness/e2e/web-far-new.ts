import { readFile, readdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { standInClaude } from "./far/claude.ts"
import { PHONE, WIDE, address, check, home, pick, shoot, until, walk } from "./docs/stand.ts"
import { api, rove } from "./tour/seed.ts"

const PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAKAAAABaCAIAAACwpMoFAAAAoklEQVR42u3RAQ0AAAjDsLtEClpxgw9oMgVrpkuHiwWABViABViABViAAQuwAAuwAAuwAAMWYAEWYAEWYAEWYMACLMACLMACLMCABViABViABViAAQuwAAuwAAuwAAswYAEWYAEWYAEWYMACLMACLMACLMCAXQAswAIswAIswAIMWIAFWIAFWIAFGLAAC7AAC7AAC7AAAxZgARZgARZgAf7VAvK99yXPjyelAAAAAElFTkSuQmCC",
  "base64",
)

const shots = () => join(home.home, ".rove/attachments")
const tasks = () => (api(home, ["list"]) as { tasks: { id: string }[] }).tasks.map((task) => task.id)
const thumb = (page: Page) => page.getByRole("button", { name: /shot\.png/ }).filter({ visible: true })
const place = (page: Page) => page.locator('[data-field="agent-place"]').filter({ visible: true })
const blank = (page: Page) =>
  page.locator("form button").filter({ visible: true }).evaluateAll((buttons) => {
    const seen = (el: Element) => el.getBoundingClientRect().width > 4 && el.getBoundingClientRect().height > 4
    const words = (el: Element) => [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim())
    return buttons
      .filter((button) => ![button, ...button.querySelectorAll("*")].some((el) => seen(el) && (el.tagName === "svg" || el.tagName === "IMG" || words(el))))
      .map((button) => button.getAttribute("data-field") ?? button.textContent)
  })

async function places(page: Page, name: string): Promise<void> {
  for (const [at, words] of [["here", "Agent here, files there"], ["there", "Everything there"]] as const) {
    await choose(page, "agent-place", words)
    await page.waitForTimeout(400)
    await shoot(page, `agent-${at}-${name}`)
    const box = await place(page).boundingBox()
    const word = await place(page).getByText(words, { exact: true }).evaluate((el) => ({ has: el.getBoundingClientRect().width, needs: el.scrollWidth }))
    check(`${name}: the button says "${words}" in full`, word.has > 40 && word.has + 1 >= word.needs, word)
    check(`${name}: and is found by that name`, (await page.getByRole("button", { name: words }).filter({ visible: true }).count()) === 1)
    if (name === "phone") check(`${name}: and is large enough to tap`, box !== null && box.height >= 44 && box.width >= 44, box)
    const empty = await blank(page)
    check(`${name}: no button in the form is blank`, empty.length === 0, empty)
  }
}

const choose = async (page: Page, field: string, name: string | RegExp) => {
  await page.locator(`[data-field="${field}"]`).filter({ visible: true }).click()
  await page.getByRole("option", { name }).filter({ visible: true }).click()
  await page.getByRole("option").filter({ visible: true }).first().waitFor({ state: "hidden" })
}

async function started(context: BrowserContext, A: string, phone: boolean): Promise<void> {
  const name = phone ? "phone" : "desktop"
  const before = new Set(tasks())
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.goto(address())
  await page.locator(`[data-row='${A}']`).filter({ visible: true }).first().waitFor()
  await page.getByText("New session", { exact: true }).or(page.getByRole("button", { name: "New session" })).filter({ visible: true }).first().click()
  await page.locator("textarea").filter({ visible: true }).first().fill(`Match this picture (${name})`)
  if (!(await page.locator('[data-field="machine"]').filter({ visible: true }).count())) await page.getByRole("button", { name: "Advanced" }).click()
  await choose(page, "machine", "This machine")
  if (phone) {
    const chosen = page.waitForEvent("filechooser")
    await page.locator('[data-tp-part="composer-attach"]').filter({ visible: true }).click()
    await page.getByRole("dialog").getByText(/photo|file/i).first().click()
    await (await chosen).setFiles({ name: "shot.png", mimeType: "image/png", buffer: PICTURE })
  } else await page.locator('input[type="file"]').first().setInputFiles({ name: "shot.png", mimeType: "image/png", buffer: PICTURE })
  await thumb(page).first().waitFor()
  await choose(page, "machine", /deck/)
  await places(page, name)
  check(`${name}: a picture added before picking the other computer is still there`, await until(async () => (await thumb(page).count()) > 0, 3_000))
  await choose(page, "repo", /acme-api/)
  await page.waitForTimeout(600)
  await shoot(page, `new-far-${name}`)
  const button = (words: string) => page.getByRole("button", { name: words, exact: true }).filter({ visible: true }).first()
  const failed = page.locator('[data-tp-part="unsent"]').filter({ visible: true }).getByRole("alert")
  await writeFile("/srv/ctl/down", "")
  Bun.spawnSync(["pkill", "-f", "daemon relay"])
  try {
    await button("Start session").click()
    check(`${name}: a picture that cannot be copied is an error, not a message without it`, await until(async () => /copy the file to deck/i.test(await failed.innerText().catch(() => "")), 60_000), await page.locator("body").innerText())
    check(`${name}: nothing was started without it`, tasks().every((id) => before.has(id)))
    await shoot(page, `new-far-failed-${name}`)
  } finally {
    await rm("/srv/ctl/down", { force: true })
  }
  if (phone) {
    await button("Edit").click()
    check(`${name}: Edit brings the message back to the form, with its picture`, await until(async () => (await thumb(page).count()) > 0, 10_000))
  }
  await until(async () => {
    await button(phone ? "Start session" : "Send again").click({ timeout: 1000 }).catch(() => {})
    if (phone && (await failed.count())) await button("Edit").click({ timeout: 1000 }).catch(() => {})
    await page.waitForTimeout(3000)
    return tasks().some((id) => !before.has(id))
  }, 90_000)
  const made = tasks().filter((id) => !before.has(id))
  check(`${name}: one session starts on the other computer`, made.length === 1, made)
  const id = made[0] as string
  const sent = async () => (await readFile(join(home.home, "claude-got.jsonl"), "utf8").catch(() => "")).split("\n").find((line) => line.includes(`(${name})`)) ?? ""
  await until(async () => (await sent()) !== "", 30_000)
  const got = JSON.parse((await sent()) || '{"images":[]}') as { images: string[] }
  const there = await readFile(got.images[0] ?? "").catch(() => Buffer.alloc(0))
  check(`${name}: the agent there is given a picture that computer has`, there.equals(PICTURE), { got, has: await readdir(shots()).catch(() => []) })
  await context.addInitScript((tab) => localStorage.setItem("rove.web.phoneView", JSON.stringify({ [tab]: "chat" })), `${id}::tab-1`)
  const chat = await context.newPage()
  await chat.goto(address())
  await pick(chat, id, phone)
  if (!phone) await chat.locator("[data-block-tab^='chat:']").filter({ visible: true }).first().click()
  const shown = chat.locator('[data-image-state="ready"] img').filter({ visible: true }).first()
  check(`${name}: the chat shows the picture`, await until(async () => (await shown.evaluate((img: HTMLImageElement) => img.naturalWidth).catch(() => 0)) === 160, 30_000), (await chat.locator("body").innerText()).slice(-600))
  await shoot(chat, `new-far-chat-${name}`)
}

async function closed(context: BrowserContext, A: string, phone: boolean): Promise<void> {
  const name = phone ? "phone" : "desktop"
  const elsewhere = "/srv/not-a-project"
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.goto(address())
  await page.locator(`[data-row='${A}']`).filter({ visible: true }).first().waitFor()
  await page.getByText("New session", { exact: true }).or(page.getByRole("button", { name: "New session" })).filter({ visible: true }).first().click()
  await page.locator("textarea").filter({ visible: true }).first().fill(`Read this folder (${name})`)
  if (!(await page.locator('[data-field="machine"]').filter({ visible: true }).count())) await page.getByRole("button", { name: "Advanced" }).click()
  await choose(page, "machine", /deck/)
  const hint = page.locator('[data-field="folder-denied"]').filter({ visible: true })
  const repos = async (words: string) => {
    await until(async () => (await page.getByRole("option").count()) === 0)
    await page.locator('[data-field="repo"]').filter({ visible: true }).click()
    await page.getByPlaceholder(/owner\/repo/).filter({ visible: true }).fill(words)
  }
  const folder = async (path: string) => {
    await repos(path)
    await page.getByRole("option", { name: path }).filter({ visible: true }).click()
    await page.getByRole("option").filter({ visible: true }).first().waitFor({ state: "hidden" })
  }
  rove(home, ["machine", "inbound", "deny", "terminals"])
  try {
    await folder(elsewhere)
    const told = await until(async () => (await hint.count()) === 1, 15_000)
    await page.mouse.move(2, 2)
    await page.waitForTimeout(400)
    await shoot(page, `folder-denied-${name}`)
    check(`${name}: a folder the other computer keeps to itself is named as that, with the command that allows it`, told && /deck.*rove machine inbound allow terminals/.test(await hint.innerText()), told)
    const fits = await hint.evaluate((el) => {
      const { left, right, bottom } = el.getBoundingClientRect()
      return right <= innerWidth && el.contains(document.elementFromPoint(left + 4, bottom - 6))
    })
    check(`${name}: and all of it can be read`, fits)
    await repos("")
    await page.getByRole("option", { name: /acme-api/ }).filter({ visible: true }).click()
    check(`${name}: a project of that computer has no such words`, await until(async () => (await hint.count()) === 0, 5_000))
  } finally {
    rove(home, ["machine", "inbound", "allow", "terminals"])
  }
  await folder(`${elsewhere}-two`)
  await page.waitForTimeout(3000)
  check(`${name}: nor has any folder once that computer allows it`, (await hint.count()) === 0)
}

await walk(
  [
    ["desktop, a folder kept closed", WIDE, (context, A) => closed(context, A, false)],
    ["phone, a folder kept closed", PHONE, (context, A) => closed(context, A, true)],
    ["desktop", WIDE, (context, A) => started(context, A, false)],
    ["phone", PHONE, (context, A) => started(context, A, true)],
  ],
  { prepare: standInClaude },
)

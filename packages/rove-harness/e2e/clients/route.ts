import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { REAL, REPO, api, check, shot, sleep, until } from "./lib.ts"

export interface Look {
  readonly name: string
  readonly phone?: boolean
  readonly mouse?: boolean
  readonly reopen: () => Promise<Page>
}
const seen = (page: Page, css: string) => page.locator(css).filter({ visible: true })
const text = async (page: Page) => (await page.locator("body").innerText()).replace(/\s+/g, " ")
const tasks = () => (api("list").tasks ?? []) as { id: string; title: string; worktreePath?: string }[]

export function firstSession(): string {
  const id = api("add", "--repo", REPO, "--no-parent", "--title", "Already-here", "--command", "claude", "--start").taskId
  check("a session made before is there", id)
  return id
}

export async function route(first: Page, look: Look): Promise<void> {
  let page = first
  const { name, phone } = look
  const press = (l: ReturnType<Page["locator"]>) => (phone && !look.mouse ? l.tap() : l.click())
  const errors: string[] = []
  const watch = (p: Page) => p.on("pageerror", (e) => errors.push(e.message.slice(0, 200)))
  watch(page)
  page.setDefaultTimeout(Number(process.env.CLIENTS_WAIT ?? 20_000))
  check("the session list shows", await until(async () => (await text(page)).match(/already-here/i) !== null, 40_000), (await text(page)).slice(0, 400))
  await shot(page, `${name}-1-list`)

  const word = `route-${name}-${Date.now() % 100000}`
  const words = REAL ? `Answer with exactly this one word and nothing else: ${word}` : word
  const before = new Set(tasks().map((t) => t.id))
  await press(page.getByRole("button", { name: /^New session/ }).filter({ visible: true }).first())
  const field = seen(page, "textarea").first()
  await field.waitFor()
  await sleep(800)
  if (!(await text(page)).includes("acme-api") || (await page.getByText("Choose folder").filter({ visible: true }).count())) {
    await press(page.getByText("Choose folder").filter({ visible: true }).first())
    await sleep(600)
    await shot(page, `${name}-2-folder`)
    await press(page.locator("[role=menu], [role=listbox], dialog, [role=dialog]").getByText("acme-api").filter({ visible: true }).first())
    await sleep(500)
  }
  await field.fill(words)
  await shot(page, `${name}-3-new`)
  await press(page.getByRole("button", { name: "Start session" }).filter({ visible: true }).first())
  check("New session makes a session", await until(() => tasks().some((t) => !before.has(t.id) && t.worktreePath && existsSync(t.worktreePath)), 60_000), tasks())
  const made = tasks().find((t) => !before.has(t.id)) as { id: string; worktreePath: string }
  const answered = async () => (REAL ? (await text(page)).split(word).length > 2 : (await text(page)).includes(`Stand-in heard: ${word}`))
  const replied = await until(answered, REAL ? 120_000 : 40_000)
  check("the agent's reply shows", replied, (await text(page)).slice(-500))
  await shot(page, `${name}-4-reply`)

  const input = page.locator('input[aria-label="Open a file"]')
  if (phone) {
    const back = page.getByLabel("Search text in files").filter({ visible: true })
    await press(seen(page, "[data-nav='view']").first())
    await press(page.locator("dialog[open]").getByText("Files", { exact: true }).filter({ visible: true }))
    await back.first().waitFor()
    await press(page.getByRole("button", { name: "Open a file", exact: true }).filter({ visible: true }).first())
  } else {
    for (let i = 0; i < 4 && !(await input.count()); i++) {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await sleep(400)
      await page.keyboard.press("Control+a")
      await page.keyboard.press("g")
      await sleep(800)
    }
  }
  await input.fill("math.ts")
  await sleep(500)
  await input.press("Enter")
  const code = seen(page, "[data-text-editor] .cm-content").first()
  await code.waitFor()
  check("a code file opens", (await code.innerText()).includes("export function add"), await code.innerText())
  await sleep(600)
  if (phone) await press(page.getByRole("button", { name: "Edit", exact: true }).filter({ visible: true }).last())
  await code.click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type(`// ${word}`)
  const file = join(made.worktreePath, "src/math.ts")
  check("what is typed is on disk", await until(() => readFileSync(file, "utf8").includes(`// ${word}`)), readFileSync(file, "utf8"))
  await shot(page, `${name}-5-code`)

  page = await look.reopen()
  watch(page)
  page.setDefaultTimeout(Number(process.env.CLIENTS_WAIT ?? 20_000))
  const row = seen(page, `[data-row='${made.id}']`).first()
  check("after closing and opening again the session is in the list", await until(() => row.isVisible(), 40_000), (await text(page)).slice(0, 400))
  await press(row).catch(() => {})
  for (let i = 0; phone && i < 3 && !(await until(answered, 5_000)); i++) {
    const back = seen(page, "[data-nav='back']").last()
    if (await back.count()) await press(back).catch(() => {})
    if (await row.isVisible().catch(() => false)) await press(row).catch(() => {})
  }
  check("and its talk is there", await until(answered), (await text(page)).slice(-400))
  await shot(page, `${name}-6-again`)
  check("no page errors", errors.length === 0, errors.slice(0, 4))
}

import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { ENGINE, conflict, field, hand, has, long, panel, shown, words } from "./cross/page.ts"
import { PHONE, WIDE, check, home, pick, shoot, until, visit, walk } from "./docs/stand.ts"
import { worktree } from "./tour/seed.ts"

const FAR = process.env.ROVE_WALK_BRIDGE !== undefined
const OPEN_MS = FAR ? 30_000 : 8_000
const RETURN_MS = FAR ? 15_000 : 4_000
let work = ""
const disk = (name: string) => readFile(join(work, name), "utf8").catch(() => null)
const put = async (name: string, text: string) => {
  await mkdir(dirname(join(work, name)), { recursive: true })
  await writeFile(join(work, name), text)
}
const row = (page: Page, path: string) =>
  page.locator(`section[data-kind='files'] :is([title="${path}"], [data-tip="${path}"])[data-row]`).filter({ visible: true })
const notice = (page: Page, name: string) => page.locator("[data-pill-toast]").filter({ hasText: `${name} isn't saved` })

const listOn = (phone: boolean) => async (context: BrowserContext, A: string, B: string) => {
  const on = `${ENGINE} ${phone ? 390 : 1440}${FAR ? " other computer" : ""}`
  const tag = `${ENGINE}-${phone ? 390 : 1440}`
  const say = (what: string, ok: boolean, detail: unknown = "") => check(`${on}: ${what}`, ok, detail)
  const { files, menu, mode, quick, typeEnd } = hand(phone)
  const at = phone ? "phone" : "wide"
  const [a, b] = [`${at}-a.ts`, `${at}-b.ts`]
  const kept = (name: string) => `MINE in ${name}`
  let turn = 0
  const swap = async (page: Page, folder: string, ms: number, when: string, open?: () => Promise<void>) => {
    const [old, made] = [`${folder}${at}${turn}.txt`, `${folder}${at}${++turn}.txt`]
    await rm(join(work, old))
    await put(made, "x\n")
    const from = Date.now()
    await open?.()
    const right = async () => (await row(page, made).count()) === 1 && (await row(page, old).count()) === 0
    const ok = await until(right, ms)
    say(`one file made, one deleted, ${when}: the list is right`, ok, { made: await row(page, made).count(), deleted: await row(page, old).count() })
    console.log(`  ${Date.now() - from} ms`)
    await shoot(page, `${tag}-list-${when.replace(/\W+/g, "-")}`)
  }
  const goTo = async (page: Page, id: string) => {
    const there = page.locator(phone ? `[data-row='${id}']` : `[data-rail-body] [data-row='${id}']`).filter({ visible: true })
    for (let i = 0; phone && i < 3 && !(await there.count()); i++) {
      await page.locator("[data-tp-region='workspace'] button").filter({ visible: true }).first().click()
      await until(async () => (await there.count()) > 0, 1500)
    }
    await pick(page, id, phone)
  }

  await put(a, long("alpha"))
  await put(b, long("bravo"))
  await put(`${at}0.txt`, "x\n")
  const page = await visit(context, A, phone)
  say("a file made before the page opened is listed", await until(async () => (await row(page, `${at}0.txt`).count()) === 1, OPEN_MS))

  for (const name of [a, b]) {
    await quick(page, name)
    await panel(page).getByText("v1 = 1").first().waitFor()
    await mode(page, "Edit")
    await has(page, "v1 = 1")
    await typeEnd(page, `\n${kept(name)}`)
    await until(async () => (await disk(name))?.endsWith(kept(name)) === true)
    await typeEnd(page, " and more")
    await put(name, `// agent\n${long("agent")}`)
    say(`${name}: the agent's write and the unsaved text are asked about`, await until(async () => (await conflict(page).count()) === 1, 30_000), await shown(page))
  }
  const go = async (way: "Back" | "Forward", to: string) => {
    if (phone) await (way === "Back" ? menu(page, way) : quick(page, to))
    else await panel(page).getByRole("button", { name: way, exact: true }).click()
  }
  const back = async (way: "Back" | "Forward", here: string, there: string) => {
    await go(way, here)
    say(`${way}: ${here} has its unsaved text`, await has(page, `${kept(here)} and more`), (await words(page)).slice(-60))
    const right = async () => (await notice(page, here).count()) === 0 && (await notice(page, there).count()) === 1
    say(`${way}: only the other file's notice is left`, await until(right, 1500), { here: await notice(page, here).count(), there: await notice(page, there).count() })
    say(`${way}: the question about the conflict is on screen`, await until(async () => (await conflict(page).count()) === 1, 3000))
    await shoot(page, `${tag}-notice-${way}`)
  }
  await back("Back", a, b)
  await back("Forward", b, a)
  await back("Back", a, b)

  await files(page)
  await swap(page, "", OPEN_MS, "list open")
  await goTo(page, B)
  await until(async () => (await row(page, `${at}${turn}.txt`).count()) === 0)
  await swap(page, "", RETURN_MS, "in another session meanwhile", async () => {
    await goTo(page, A)
    if (phone && !(await until(async () => (await field(page).count()) === 1, 2000))) await files(page)
  })
  for (const name of [a, b]) {
    await quick(page, name)
    if (!(await has(page, kept(name), 3000))) await mode(page, "Edit")
    say(`${name}: after all that its unsaved text is there`, await has(page, `${kept(name)} and more`), (await words(page)).slice(-60))
    await conflict(page).getByRole("button", { name: "Overwrite", exact: true }).click()
    say(`${name}: Overwrite saves it`, await until(async () => (await disk(name))?.endsWith(`${kept(name)} and more`) === true, 20_000), (await disk(name))?.slice(-60))
  }

  await files(page)
  await put(`deep/in/${at}${turn}.txt`, "x\n")
  for (const folder of ["deep/", "deep/in/"]) {
    say(`a new folder ${folder} is listed`, await until(async () => (await row(page, folder).count()) === 1, OPEN_MS))
    await row(page, folder).click()
  }
  await row(page, `deep/in/${at}${turn}.txt`).waitFor()
  await swap(page, "deep/in/", OPEN_MS, "in a folder just made")
}

await walk(
  [
    ["wide", WIDE, listOn(false)],
    ["phone", PHONE, listOn(true)],
  ],
  {
    prepare: async (_, A) => {
      work = await worktree(home, A)
    },
  },
)

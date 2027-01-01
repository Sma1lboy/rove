import { appendFileSync, chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { BrowserContext } from "@playwright/test"
import { JOB, jobManifest, jobPage, promptOf } from "./spaces/jobs.ts"
import { type Look, type Person, context, noteOf, openAsGuest, openAsOwner, openShare, share, shot, until } from "./spaces/people.ts"
import { type Stage, check, engine, out, step, walk } from "./spaces/stage.ts"
import { type Home, api } from "./tour/seed.ts"

const logOf = (home: Home) => join(home.root, "prompts.log")
const started = (home: Home) => (existsSync(logOf(home)) ? readFileSync(logOf(home), "utf8") : "")
const timesStarted = (home: Home, version: string) => started(home).split(promptOf(version)).length - 1

function useRecordingEngine(home: Home) {
  const engine = join(home.home, "stand-in-claude")
  writeFileSync(engine, `#!/bin/bash\nprintf '%s\\n' "$@" >> "${logOf(home)}"\nexec tee -a "${logOf(home)}"\n`)
  chmodSync(engine, 0o755)
  const state = join(home.home, ".config", "rove", "state.json")
  writeFileSync(state, JSON.stringify({ ...JSON.parse(readFileSync(state, "utf8")), "engineCommand.claude": engine }))
}

const runsOf = ({ board }: Person) => board.locator("#runs li").allInnerTexts()

async function press(guest: Person, version: string) {
  await guest.board.locator("#version").fill(version)
  await guest.board.locator("#cut").click()
}

async function decide(owner: Person, phone: boolean, question: string, choice: string, name: string, before = () => {}): Promise<string> {
  const { page } = owner
  const inbox = phone ? page.locator('[data-phone-tabs] [data-tab="inbox"]') : page.locator(".inbox-chip")
  await inbox.filter({ visible: true }).first().click()
  await page.getByText(question).and(page.locator(":not([data-pill-toast] *)")).filter({ visible: true }).first().click()
  const button = page.getByRole("button", { name: choice, exact: true }).filter({ visible: true })
  await button.waitFor()
  const asked = page.getByText(question).filter({ visible: true }).last()
  let last = ""
  await until(async () => {
    const [text, line] = [await asked.boundingBox(), await button.boundingBox()]
    const now = JSON.stringify([text, line])
    const still = now === last && text !== null && line !== null && line.y > text.y + text.height
    last = now
    await page.waitForTimeout(250)
    return still
  })
  const covered = await asked.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
    return !(top && (el.contains(top) || top.contains(el)))
  })
  const card = `${covered ? "covered: " : ""}${await asked.evaluate((el, label) => {
    let card: HTMLElement | null = el as HTMLElement
    while (card && !card.innerText.includes(label)) card = card.parentElement
    return card?.innerText ?? ""
  }, choice)}`
  await shot(owner, out, name)
  before()
  await button.click()
  await button.waitFor({ state: "hidden" })
  const box = page.getByRole("dialog").filter({ visible: true })
  for (let i = 0; !phone && i < 5 && (await box.count()); i++) {
    await page.keyboard.press("Escape")
    await page.waitForTimeout(400)
  }
  return card
}

async function round(name: string, { home, via }: Stage, url: string, title: string, looks: { owner: Look; guest: Look }, opened: BrowserContext[]) {
  const made = api(home, ["space-create", "--title", title]) as { space: string; page: string; dir: string }
  appendFileSync(join(made.dir, "rove-mod.toml"), jobManifest(join(home.root, "acme-api")))
  writeFileSync(made.page, jobPage)
  const known = async () => (api(home, ["space-get", "--space", made.space]) as { jobs?: unknown[] }).jobs?.length === 1
  if (!(await until(known, 30_000))) throw new Error("Rove never read the button from the manifest")
  const into = async (look: Look) => {
    const one = await context(look)
    opened.push(one)
    return one
  }
  const owner = await openAsOwner(looks.owner, url, title, made.space, await into(looks.owner))
  await owner.board.locator("#cut").waitFor()
  await openShare(owner)
  const link = via(await share(owner, "operate"))
  await owner.page.keyboard.press("Escape")
  const guest = await openAsGuest(looks.guest, link, "Mina", await into(looks.guest))
  await guest.board.locator("#cut").waitFor()
  const question = `A guest calling themselves "Mina" came in through a link to the space "${title}" and pressed "${JOB}"`
  const [no, yes] = looks.owner.phone ? ["2.0.1", "2.0.2"] : ["1.0.1", "1.0.2"]

  await press(guest, no)
  await check(`${name}: a guest's press waits for the owner`, await until(async () => (await noteOf(guest)) === "waiting" && (await runsOf(guest)).includes("Mina: waiting")), [await noteOf(guest), await runsOf(guest)])
  const declined = await decide(owner, looks.owner.phone, question, "Decline", `${name} decline`)
  await check(`${name}: the inbox shows who pressed, which button, and what would run`, !declined.startsWith("covered") && declined.includes(question) && declined.includes(`version: "${no}"`) && declined.includes(promptOf("{version}")), declined)
  await check(`${name}: the guest sees that the owner declined`, await until(async () => (await runsOf(guest)).includes("Mina: declined")), await runsOf(guest))
  await shot(guest, out, `${name} guest declined`)

  await press(guest, yes)
  await until(async () => (await runsOf(guest)).includes("Mina: waiting"))
  let early = -1
  await decide(owner, looks.owner.phone, question, "Run it", `${name} agree`, () => void (early = timesStarted(home, yes)))
  await check(`${name}: nothing runs before the owner agrees`, early === 0, early)
  await check(`${name}: the session starts once the owner agrees, with exactly that version`, await until(async () => timesStarted(home, yes) === 1, 60_000), started(home))
  await check(`${name}: the guest sees that it started`, await until(async () => (await runsOf(guest)).some((one) => /^Mina: (started|done)$/.test(one))), await runsOf(guest))
  await check(`${name}: what the owner declined never ran`, timesStarted(home, no) === 0, started(home))
  await shot(guest, out, `${name} guest started`)
}

await walk(async (at, url) => {
  const { browser } = at
  const [desktop, phone] = [{ browser, phone: false }, { browser, phone: true }]
  await step(`${engine}, owner on a desktop`, (opened) =>
    round(`${engine}, owner on a desktop`, at, url, "Release board", { owner: desktop, guest: phone }, opened),
  )
  await step(`${engine}, owner on a phone`, (opened) =>
    round(`${engine}, owner on a phone`, at, url, "Second board", { owner: phone, guest: desktop }, opened),
  )
}, useRecordingEngine)

import { writeFile } from "node:fs/promises"
import { hostname } from "node:os"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { CARDS, COLUMNS, type Card, boardPage } from "./spaces/board.ts"
import { type Look, type Person, arrivedWith, byOf, columnOf, columnsOf, context, drag, enter, keepWhatArrives, linkRow, noteOf, onTopOf, openAsGuest, openAsOwner, openShare, pickUp, say, share, shot, until } from "./spaces/people.ts"
import { type Stage, check, engine, out, step, walk } from "./spaces/stage.ts"
import { type Home, api } from "./tour/seed.ts"

interface Row {
  readonly rev: number
  readonly value: { readonly column?: string }
  readonly by: { readonly kind: string; readonly name: string }
}
const ENDS_WITHIN_MS = 5_000
const MORE = [...COLUMNS, "Blocked"]

async function board(home: Home, title: string) {
  const { space, page } = api(home, ["space-create", "--title", title]) as { space: string; page: string }
  await writeFile(page, boardPage(COLUMNS))
  for (const [card, name] of Object.entries(CARDS))
    api(home, ["space-set", "--space", space, "--key", `card/${card}`, "--value", JSON.stringify({ title: name })])
  const versions = () => (api(home, ["space-versions", "--space", space]) as { versions: { version: number }[] }).versions.map((one) => one.version)
  await until(async () => versions().length === 2)
  return {
    space,
    page,
    newest: () => Math.max(...versions()),
    restore: (version: number) => api(home, ["space-restore", "--space", space, "--version", String(version)]),
    restoreData: (version: number) => api(home, ["space-restore", "--space", space, "--version", String(version), "--data"]),
    set: (key: string, value: unknown) => api(home, ["space-set", "--space", space, "--key", key, "--value", JSON.stringify(value)]),
    row: (card: Card) => (api(home, ["space-get", "--space", space, "--key", `card/${card}`]) as { row: Row }).row,
  }
}

const agree = async (people: readonly Person[], card: Card, want: string) => {
  const seen = () => Promise.all(people.map(async (one) => `${await columnOf(one, card)} by ${await byOf(one, card)}`))
  const same = await until(async () => (await seen()).every((one) => one === want))
  return { same, seen: await seen() }
}

const NO_WAY_IN = ["guest.ended", "guest.unreachable", "spaces.guest.awayBody"].map(say)
const turnedAway = (page: Page) =>
  until(async () => {
    const words = await page.locator("body").innerText()
    return NO_WAY_IN.some((one) => words.includes(one)) && (await page.locator("[data-space-seen], form").count()) === 0
  }, 45_000)

async function round(name: string, { home, line, via }: Stage, url: string, title: string, looks: Record<"owner" | "operate" | "view", Look>, opened: BrowserContext[]) {
  const at = await board(home, title)
  const into = async (look: Look) => {
    const made = await context(look)
    opened.push(made)
    return made
  }
  const owner = await openAsOwner(looks.owner, url, title, at.space, await into(looks.owner))
  await owner.board.getByText(CARDS.a).waitFor()
  await check(`${name}: the owner opens the space from Rove`, true)
  await openShare(owner)
  const [viewLink, operateLink] = [via(await share(owner, "view")), via(await share(owner, "operate"))]
  await shot(owner, out, `${name} share`)
  await owner.page.keyboard.press("Escape")
  await linkRow(owner, "view").waitFor({ state: "hidden" })
  const [viewing, operating] = [await into(looks.view), await into(looks.operate)]
  await keepWhatArrives(viewing)
  await keepWhatArrives(operating)
  const viewer = await openAsGuest(looks.view, viewLink, "Vera", viewing)
  const guest = await openAsGuest(looks.operate, operateLink, "Mina", operating)
  await guest.board.getByText(CARDS.b).waitFor()
  const above = await onTopOf(guest, "b")
  await drag(guest, "b", "Testing")
  const first = await until(async () => at.row("b").by.name === "Mina" && at.row("b").value.column === "Testing")
  await check(`${name}: the first card a guest drags right after coming in moves`, first, { above, row: at.row("b") })
  const people = [owner, guest, viewer]
  for (const one of people) await one.board.getByText(CARDS.a).waitFor()
  await at.row("c")
  const roles = await Promise.all(people.map((one) => one.board.locator("#me").innerText()))
  await check(`${name}: both guests get in with a link and a name, each with their own rights`, roles.join() === "owner,operate,view", roles)
  for (const { page } of people) await page.evaluate(() => Object.assign(window, { neverReloaded: true }))

  for (let turn = 1; turn <= 20; turn++) {
    const [mine, theirs] = turn % 2 ? ["Testing", "Done"] : ["Done", "Testing"]
    const trails = () => Promise.all([owner, guest].map(({ board }) => board.locator("#trail").innerText()))
    const from = (await trails()).map((one) => one.length)
    await Promise.all([drag(owner, "c", mine as string), drag(guest, "c", theirs as string)])
    await Bun.sleep(2_500)
    const row = at.row("c")
    const seen = await Promise.all(people.map((one) => columnOf(one, "c")))
    const [ownerTrail, guestTrail] = (await trails()).map((one, i) => one.slice(from[i]))
    const [ownerUp, guestUp] = [ownerTrail, guestTrail].map((one) => /pointerup/.test(one ?? ""))
    const arrived = [ownerTrail, guestTrail].map((one) => (one ?? "").includes(`heard-rev${row.rev}`))
    console.log(`turn ${turn}: row ${row.rev} ${row.value.column} ${row.by.kind}, seen ${seen}, up ${ownerUp},${guestUp}, newest rev arrived ${arrived}`)
    if (!ownerUp || !guestUp || new Set(seen).size > 1) {
      console.log(`  owner: ${ownerTrail}\n  guest: ${guestTrail}`)
      await check(`${name}: turn ${turn}: the newest change reached both pages`, arrived.every(Boolean), arrived)
      for (const { page } of [owner, guest]) await page.reload()
      return
    }
  }
}

async function tooOld(name: string, url: string, title: string, space: string, look: Look, opened: BrowserContext[]) {
  const made = await context(look)
  opened.push(made)
  await made.addInitScript(() => Object.defineProperty(window, "trustedTypes", { value: undefined }))
  const page = await made.newPage()
  await page.goto(url)
  await enter(page, look.phone, title, space)
  const said = page.getByText(say("spaces.tooOld"), { exact: true })
  const told = await until(() => said.isVisible())
  await check(`${name}: a browser without the needed protection says which iOS and Safari to update to`, told)
  if (!told && look.phone) {
    await enter(page, true, title, space)
    console.log(`info   ${name}: pressing the row again ${(await until(() => said.isVisible())) ? "works" : "does nothing either"}`)
  }
  await page.screenshot({ path: join(out, `${name.replace(/\W+/g, "-")}-too-old.png`) })
}

await walk(async (at, url) => {
  const [desktop, phone] = [{ browser: at.browser, phone: false }, { browser: at.browser, phone: true }]
  await step(`${engine}, owner on a desktop`, (opened) =>
    round(`${engine}, owner on a desktop`, at, url, "Release board", { owner: desktop, operate: phone, view: desktop }, opened),
  )
  await step(`${engine}, owner on a phone`, (opened) =>
    round(`${engine}, owner on a phone`, at, url, "Second board", { owner: phone, operate: desktop, view: phone }, opened),
  )
})

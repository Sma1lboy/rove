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
    return NO_WAY_IN.some((one) => words.includes(one)) && (await page.locator("[data-space-seen]:visible, form:visible").count()) === 0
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
  const roles = await Promise.all(people.map((one) => one.board.locator("#me").innerText()))
  await check(`${name}: both guests get in with a link and a name, each with their own rights`, roles.join() === "owner,operate,view", roles)
  for (const { page } of people) await page.evaluate(() => Object.assign(window, { neverReloaded: true }))

  const twoCards = [await pickUp(owner, "a", "Testing"), await pickUp(guest, "b", "Done")]
  await Promise.all(twoCards.map((drop) => drop()))
  const [a, b] = [await agree(people, "a", "Testing by owner"), await agree(people, "b", "Done by Mina")]
  await check(`${name}: two people drag two cards at once, and everybody sees both moves`, a.same && b.same, { a: a.seen, b: b.seen })
  if (!b.same) {
    await drag(guest, "b", "Done")
    console.log(`info   ${name}: the same drag by itself afterwards ${(await agree(people, "b", "Done by Mina")).same ? "works" : "does nothing either"}`)
  }
  const ownerDevice = at.row("a").by.name
  const kinds = [at.row("a").by.kind, at.row("b").by.kind, at.row("b").by.name].join()
  await check(`${name}: each move is kept under whoever made it`, kinds === "owner,guest,Mina", kinds)

  const was = Math.max(...(Object.keys(CARDS) as Card[]).map((card) => at.row(card).rev))
  const drops = [await pickUp(owner, "c", "Testing"), await pickUp(guest, "c", "Done")]
  await Promise.all(drops.map((drop) => drop()))
  const both = await until(async () => at.row("c").rev >= was + 2)
  const kept = at.row("c")
  const right = kept.by.kind === "owner" ? "Testing" : "Done"
  const c = await agree(people, "c", `${right} by ${kept.by.kind === "guest" ? kept.by.name : kept.by.kind}`)
  const settled = both && c.same && kept.value.column === right
  await check(`${name}: two people move the same card at once, and all screens end the same, with who did it`, settled, { both, seen: c.seen, was, kept })
  console.log(`info   ${name}: what the owner's page saw: ${await owner.board.locator("#trail").innerText()}`)
  for (const one of people) await shot(one, out, `${name} ${one.who} moved`)

  const letGo = await pickUp(owner, "a", "Testing")
  await drag(guest, "b", "Testing")
  await until(async () => at.row("b").value.column === "Testing")
  const sent = at.row("b").rev
  const heard = await until(async () => (await owner.board.locator("#trail").innerText()).includes(`heard-rev${sent}-while-held`))
  await letGo()
  const caughtUp = await agree(people, "b", "Testing by Mina")
  await check(`${name}: somebody else's move arrives while a card is held, and shows once it is let go`, heard && caughtUp.same, { sent, heard, seen: caughtUp.seen, trail: await owner.board.locator("#trail").innerText() })

  const before = at.row("a").rev
  await drag(viewer, "a", "Done")
  await until(async () => (await noteOf(viewer)).startsWith("refused"))
  const still = await agree(people, "a", "Testing by owner")
  await check(`${name}: a guest who may only look cannot move a card`, (await noteOf(viewer)).startsWith("refused") && still.same && at.row("a").rev === before, { note: await noteOf(viewer), seen: still.seen })

  await check(`${name}: and the page is told that it may not`, (await noteOf(viewer)) === "refused SPACE_FORBIDDEN", await noteOf(viewer))

  const places = async (one: Person) => (await Promise.all((Object.keys(CARDS) as Card[]).map((card) => columnOf(one, card)))).join()
  const had = await places(owner)
  const show = async (columns: readonly string[], what: string) => {
    const all = await until(async () => (await Promise.all(people.map(columnsOf))).every((now) => now.join() === columns.join()), 30_000)
    const cards = await Promise.all(people.map(places))
    const reloaded = (await Promise.all(people.map(({ page }) => page.evaluate(() => "neverReloaded" in window)))).includes(false)
    await check(`${name}: ${what}`, all && !reloaded && cards.every((now) => now === had), { all, reloaded, had, cards, columns: await Promise.all(people.map(columnsOf)) })
  }
  const old = at.newest()
  await writeFile(at.page, boardPage(MORE))
  await show(MORE, "a new column reaches every screen without a reload, and the cards stay where they were")
  const added = at.newest()
  for (const one of people) await shot(one, out, `${name} ${one.who} column`)
  at.restore(old)
  await show(COLUMNS, "going back to the version before takes the column away and keeps the cards")
  at.restore(added)
  await show(MORE, "going back can itself be undone")

  const big = (letter: string) => [1, 2, 3].map((n) => at.set(`big/${n}`, letter.repeat(30_000)))
  const holds = (letter: string) =>
    until(async () => (await Promise.all(people.map(({ board }) => board.locator("#big").innerText()))).every((now) => now === [1, 2, 3].map(() => `${letter}30000`).join()), 30_000)
  big("a")
  const last = at.newest()
  await writeFile(at.page, `${boardPage(MORE)}\n`)
  await until(async () => at.newest() > last)
  const kept90 = at.newest()
  big("b")
  const wrote = await holds("b")
  at.restoreData(kept90)
  const back = await holds("a")
  await check(`${name}: going back with the data puts 90 KB back on every screen in one change`, wrote && back, { wrote, back })

  line.offline(true)
  line.cut()
  const noticed = await until(async () => (await Promise.all([guest, viewer].map(({ page }) => page.getByText(say("guest.offline"), { exact: true }).isVisible()))).every(Boolean), 30_000)
  at.set("card/a", { title: CARDS.a, column: "Blocked" })
  line.offline(false)
  const caught = await until(async () => (await Promise.all(people.map((one) => columnOf(one, "a")))).every((now) => now === "Blocked"), 60_000)
  await check(`${name}: after a cut line guests see they are offline, then get what they missed`, noticed && caught, { noticed, caught })
  await drag(guest, "a", "Done")
  const again = await agree(people, "a", "Done by Mina")
  await check(`${name}: a guest who came back can still move cards, under the same name`, again.same, again.seen)

  const names = [hostname().split(".")[0] ?? "", "Demo Mac", ownerDevice].filter(Boolean)
  const told = await Promise.all([guest, viewer].map((one) => arrivedWith(one, names)))
  await check(`${name}: nothing sent to a guest names the owner's computer or device`, told.every(({ messages, found }) => messages > 0 && found.length === 0), told)

  await openShare(owner)
  await linkRow(owner, "operate").getByRole("button", { name: say("guest.stop"), exact: true }).click()
  const began = Date.now()
  const ended = await until(() => guest.page.getByText(say("guest.ended"), { exact: true }).isVisible(), ENDS_WITHIN_MS)
  await check(`${name}: stopping the link shuts the guest out at once (${Date.now() - began} ms)`, ended && !(await guest.page.locator("iframe[data-space-seen]").count()))
  await shot(guest, out, `${name} ended`)
  await owner.page.keyboard.press("Escape")
  await linkRow(owner, "operate").waitFor({ state: "hidden" })
  await drag(owner, "b", "Next")
  const looking = await agree([owner, viewer], "b", "Next by owner")
  await check(`${name}: the other link goes on working`, looking.same, looking.seen)
  await openShare(owner)
  const newLink = via(await share(owner, "view", "guest.remake"))
  const replaced = await until(() => viewer.page.getByText(say("guest.ended"), { exact: true }).isVisible(), ENDS_WITHIN_MS)
  await viewer.page.goto("about:blank")
  await viewer.page.goto(viewLink)
  const oldShut = await turnedAway(viewer.page)
  const newcomer = await openAsGuest(looks.view, newLink, "Nora", await into(looks.view))
  await newcomer.board.getByText(CARDS.a).waitFor()
  await check(`${name}: a new link shuts the old one, and opens itself`, newLink !== viewLink && replaced && oldShut, { replaced, oldShut })
  await guest.page.goto("about:blank")
  await guest.page.goto(operateLink)
  const answered = await turnedAway(guest.page)
  const words = () => guest.page.locator("body").innerText()
  await check(`${name}: the stopped link does not open again`, answered)
  await check(`${name}: and says so in words meant for a guest`, !(await words()).includes("your computer"), await words())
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
  for (const look of [desktop, phone])
    await step(`${engine}, ${look.phone ? "phone" : "desktop"}`, (opened) =>
      tooOld(`${engine}, ${look.phone ? "phone" : "desktop"}`, url, "Release board", "local.release-board/board", look, opened),
    )
})

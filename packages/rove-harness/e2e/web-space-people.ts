import { writeFile } from "node:fs/promises"
import type { BrowserContext } from "@playwright/test"
import { CARDS, COLUMNS, type Card, boardPage } from "./spaces/board.ts"
import { type Look, type Person, columnOf, context, drag, linkRow, openAsGuest, openAsOwner, openShare, pickUp, share, shot, until } from "./spaces/people.ts"
import { type Stage, check, engine, out, step, walk } from "./spaces/stage.ts"
import { type Home, api } from "./tour/seed.ts"

interface Row {
  readonly rev: number
  readonly value: { readonly column?: string }
  readonly by: { readonly kind: string; readonly name: string }
}
type Looks = Record<"owner" | "operate" | "view", Look>
const CLEAN = "<style>body { user-select: none; -webkit-user-select: none }</style>"
const NAMES: Record<string, string> = { todo: "To do", doing: "In progress", done: "Released" }

const rowOf = (home: Home, space: string, card: Card) => (api(home, ["space-get", "--space", space, "--key", `card/${card}`]) as { row: Row }).row
const set = (home: Home, space: string, card: Card, value: unknown) => api(home, ["space-set", "--space", space, "--key", `card/${card}`, "--value", JSON.stringify(value)])

async function everybody({ line: _, via }: Stage, url: string, title: string, space: string, looks: Looks, opened: BrowserContext[]) {
  const into = async (look: Look) => {
    const made = await context(look)
    opened.push(made)
    return made
  }
  const owner = await openAsOwner(looks.owner, url, title, space, await into(looks.owner))
  await owner.board.getByText(CARDS.a).waitFor()
  await openShare(owner)
  const [viewLink, operateLink] = [via(await share(owner, "view")), via(await share(owner, "operate"))]
  await owner.page.keyboard.press("Escape")
  await linkRow(owner, "view").waitFor({ state: "hidden" })
  const viewer = await openAsGuest(looks.view, viewLink, "Vera", await into(looks.view))
  const guest = await openAsGuest(looks.operate, operateLink, "Mina", await into(looks.operate))
  for (const one of [viewer, guest]) await one.board.getByText(CARDS.a).waitFor()
  return { owner, guest, viewer, people: [owner, guest, viewer] as const }
}

async function own(name: string, at: Stage, url: string, title: string, looks: Looks, style: string, opened: BrowserContext[]) {
  const { space, page } = api(at.home, ["space-create", "--title", title]) as { space: string; page: string }
  await writeFile(page, boardPage(COLUMNS).replace("</head>", `${style}</head>`))
  for (const card of Object.keys(CARDS) as Card[]) set(at.home, space, card, { title: CARDS[card] })
  const { owner, guest, people } = await everybody(at, url, title, space, looks, opened)
  await drag(guest, "b", "Testing")
  await until(async () => rowOf(at.home, space, "b").value.column === "Testing")
  const two = [await pickUp(owner, "a", "Testing"), await pickUp(guest, "b", "Done")]
  await Promise.all(two.map((drop) => drop()))
  await until(async () => (await Promise.all(people.map(async (one) => `${await columnOf(one, "a")},${await columnOf(one, "b")}`))).every((now) => now === "Testing,Done"))
  const drops = [await pickUp(owner, "c", "Testing"), await pickUp(guest, "c", "Done")]
  await Promise.all(drops.map((drop) => drop()))
  await Bun.sleep(3_000)
  const kept = rowOf(at.home, space, "c")
  const seen = await Promise.all(people.map((one) => columnOf(one, "c")))
  const trail = await owner.board.locator("#trail").innerText()
  console.log(`info   ${name}: rev ${kept.rev} ${kept.value.column} ${kept.by.kind}, seen ${seen}, native drag ${trail.includes("dragstart")}, selected ${/\[[^\]]+\]/.test(trail)}; owner's page: ${trail}`)
  console.log(`info   ${name}: guest's page: ${await guest.board.locator("#trail").innerText()}`)
  await shot(owner, out, `${name} owner`)
  await check(`${name}: two people move the same card at once, and all screens end the same`, seen.every((one) => one === kept.value.column), { seen, kept })
}

const cardIn = ({ board }: Person, card: Card) => board.locator("article", { hasText: CARDS[card] })
const placeOf = (one: Person, card: Card) => cardIn(one, card).evaluate((el) => el.closest("section")?.querySelector("h2")?.firstChild?.textContent ?? "")

async function hold(one: Person, look: Look, card: Card, column: string): Promise<() => Promise<unknown>> {
  if (look.phone) return () => cardIn(one, card).locator("select").selectOption(column)
  const from = await cardIn(one, card).boundingBox()
  const to = await one.board.locator("section").nth(Object.keys(NAMES).indexOf(column)).boundingBox()
  if (!from || !to) throw new Error(`${one.who}: ${card} or ${column} is not on screen`)
  await one.page.mouse.move(from.x + 24, from.y + 16)
  await one.page.mouse.down()
  await one.page.mouse.move(to.x + to.width / 2, to.y + 40, { steps: 8 })
  return () => one.page.mouse.up()
}

async function sample(name: string, at: Stage, url: string, title: string, looks: Looks, opened: BrowserContext[]) {
  const { space } = api(at.home, ["space-create", "--title", title, "--sample", "release-board"]) as { space: string }
  for (const card of Object.keys(CARDS) as Card[]) set(at.home, space, card, { title: CARDS[card], column: "todo" })
  const { owner, guest, people } = await everybody(at, url, title, space, looks, opened)
  for (const { board } of people)
    await board.locator("body").evaluate(() => {
      const seen: string[] = []
      Object.assign(window, { seen })
      for (const kind of ["pointerdown", "pointerup", "pointercancel", "selectstart", "dragstart", "drop", "dragend"])
        addEventListener(kind, (event) => seen.push(`${kind}:${(event.target as Element).nodeName}[${String(getSelection()).replace(/\s+/g, "_")}]+${Date.now() % 1e6}`), true)
    })
  const events = async () => {
    for (const one of people.slice(0, 2)) console.log(`info   ${name}: ${one.who}'s page: ${await one.board.locator("body").evaluate(() => (window as unknown as { seen: string[] }).seen.join(" "))}`)
  }
  const settle = async (card: Card, want?: string) => {
    let kept = rowOf(at.home, space, card)
    const same = await until(async () => {
      kept = rowOf(at.home, space, card)
      const seen = await Promise.all(people.map((one) => placeOf(one, card)))
      return seen.every((one) => one === NAMES[kept.value.column ?? ""]) && (!want || kept.value.column === want)
    }, 8_000)
    return { same, kept, seen: await Promise.all(people.map((one) => placeOf(one, card))) }
  }
  const turn = async (what: string, moves: readonly [Card, string][], want?: string) => {
    const before = rowOf(at.home, space, moves[1]?.[0] ?? "c").rev
    const drops = [await hold(owner, looks.owner, ...(moves[0] as [Card, string])), await hold(guest, looks.operate, ...(moves[1] as [Card, string]))]
    if (want) {
      await drops[1]?.()
      await until(async () => rowOf(at.home, space, "c").rev > before)
      await Bun.sleep(500)
      await drops[0]?.()
    } else await Promise.all(drops.map((drop) => drop()))
    await Bun.sleep(1_500)
    const ends = await Promise.all([...new Set(moves.map(([card]) => card))].map((card) => settle(card, want)))
    await check(`${name}: ${what}`, ends.every(({ same, kept }) => same && kept.value.column !== "todo"), ends)
    return ends
  }
  const apart = await turn("each of two people moves another card first", [["a", "doing"], ["b", "done"]])
  await check(`${name}: both of those moves were kept`, apart[0]?.kept.value.column === "doing" && apart[1]?.kept.value.column === "done", apart)
  const revs = rowOf(at.home, space, "c").rev
  const together = await turn("two people move the same card at once, and all screens end the same", [["c", "doing"], ["c", "done"]])
  console.log(`info   ${name}: rev ${revs} before, ${together[0]?.kept.rev} after, ${together[0]?.kept.value.column} by ${together[0]?.kept.by.kind}`)
  await shot(owner, out, `${name} together`)
  const now = together[0]?.kept.value.column
  const [mine, theirs] = now === "doing" ? ["done", "todo"] : ["doing", "todo"]
  await turn("somebody else moves the card while the owner holds it, the owner lets go last and wins", [["c", mine as string], ["c", theirs as string]], mine)
  await turn("nobody is stuck: both can move another card afterwards", [["a", "done"], ["b", "doing"]])
  await shot(owner, out, `${name} afterwards`)
  await events()
}

await walk(async (at, url) => {
  const [desktop, phone] = [{ browser: at.browser, phone: false }, { browser: at.browser, phone: true }]
  const wide = { owner: desktop, operate: phone, view: desktop }
  const small = { owner: phone, operate: desktop, view: phone }
  for (const [letter, style] of [["A", ""], ["B", CLEAN]] as const)
    for (const [size, looks] of [["desktop", wide], ["phone", small]] as const)
      await step(`${engine} ${letter} ${size}`, (opened) => own(`${engine} ${letter}, owner on a ${size}`, at, url, `Plain ${letter} ${size}`, looks, style, opened))
  await step(`${engine} C desktops`, (opened) => sample(`${engine} C, everybody on a desktop`, at, url, "Sample desktops", { owner: desktop, operate: desktop, view: desktop }, opened))
  await step(`${engine} C phone`, (opened) => sample(`${engine} C, owner on a phone`, at, url, "Sample phone", small, opened))
})

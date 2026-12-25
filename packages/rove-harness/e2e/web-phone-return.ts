import { unlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { ENGINE, hand, panel } from "./cross/page.ts"
import { PHONE, type Step, address, check, home, offline, pick, shoot, until, visit, walk } from "./docs/stand.ts"
import { arrivals, unsaved, unsent } from "./phone-return/kept.ts"
import { previews } from "./phone-return/previews.ts"
import { api, worktree } from "./tour/seed.ts"
import { drag, finger } from "./web-swipe-breaks.ts"

const say = (what: string, ok: boolean, detail: unknown = "") => check(`${ENGINE}: ${what}`, ok, detail)
const { quick } = hand(true)
let work = ""
const rest = (page: Page) => page.waitForTimeout(500)
const row = (page: Page, id: string) => page.locator(`[data-row='${id}']`).filter({ visible: true }).first()
const back = (page: Page) => page.locator('[data-nav="back"]').filter({ visible: true }).last()
const onList = async (page: Page, id: string) => (await row(page, id).count()) > 0 && (await panel(page).count()) === 0
const seen = async (page: Page) => (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 200)
const inFile = (page: Page, words: string) => until(() => panel(page).getByText(words).first().isVisible())
const listed = async (page: Page, id: string, what: string) => say(what, await until(() => onList(page, id), 8_000), await seen(page))
const reload = async (page: Page) => {
  await page.reload()
  await rest(page)
}

async function opened(context: BrowserContext, id: string, name: string): Promise<Page> {
  const page = await visit(context, id, true)
  await quick(page, name)
  await panel(page).getByText(`words of ${name}`).first().waitFor()
  await rest(page)
  return page
}

const WAYS: Record<string, (page: Page) => Promise<unknown>> = {
  "the page's Back": (page) => back(page).click(),
  "a swipe": async (page) => {
    await drag(page, 200)
    await finger(page, "touchend")
  },
  "the system's Back": (page) => page.evaluate(() => history.back()),
}

async function ways(context: BrowserContext, A: string): Promise<void> {
  for (const [name, press] of Object.entries(WAYS)) {
    const page = await opened(context, A, "a.txt")
    await reload(page)
    say(`${name}: a reload stays in the file`, await inFile(page, "words of a.txt"), await seen(page))
    const typing = await page.evaluate(() => document.activeElement?.matches("input, textarea, [contenteditable=true]") ?? false)
    say(`${name}: nothing takes the keyboard after the reload`, !typing)
    say(`${name}: and no dialog opens over it`, (await page.locator("dialog[open]").filter({ visible: true }).count()) === 0)
    await shoot(page, `${ENGINE}-return-file`)
    for (let i = 0; i < 5 && !(await onList(page, A)); i++) {
      await press(page)
      await rest(page)
    }
    await listed(page, A, `${name}: leads from the file to the list`)
    await page.waitForTimeout(3_000)
    await listed(page, A, `${name}: and it stays there`)
    await reload(page)
    await page.waitForTimeout(2_000)
    await listed(page, A, `${name}: a reload on the list stays on the list`)
    await page.close()
  }
}

async function terminal(context: BrowserContext, _: string, B: string): Promise<void> {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.addInitScript(() => {
    const took: string[] = []
    Object.assign(window, { walkTook: took })
    addEventListener(
      "focusin",
      ({ target }) => took.push(`${(target as Element).className}, touched ${navigator.userActivation?.hasBeenActive}`),
      true,
    )
  })
  await page.goto(address())
  await pick(page, B, true)
  const stream = page.locator("[data-stream]").filter({ visible: true }).first()
  await stream.waitFor()
  await rest(page)
  await page.reload()
  await page.waitForTimeout(6_000)
  const focus = await page.evaluate(() => ({
    drawn: document.querySelectorAll("[data-stream] textarea").length,
    typing: document.activeElement?.matches("input, textarea") ?? false,
    took: Reflect.get(window, "walkTook") as string[],
    coarse: matchMedia("(pointer: coarse)").matches,
  }))
  say("a reload stays in a session's terminal", await until(() => stream.isVisible()), await seen(page))
  say("the terminal does not take the keyboard by itself", focus.drawn > 0 && !focus.typing && !focus.took.length, focus)
  console.log(`lab fixed ${ENGINE} ${JSON.stringify(focus)}`)
  say("no dialog about the terminal opens", (await page.locator("dialog[open]").filter({ visible: true }).count()) === 0)
  await shoot(page, `${ENGINE}-return-terminal`)
}

async function orig(context: BrowserContext, _: string, B: string): Promise<void> {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.addInitScript(() => {
    const took: string[] = []
    Object.assign(window, { walkTook: took })
    addEventListener(
      "focusin",
      ({ target }) => took.push(`${(target as Element).className}, touched ${navigator.userActivation?.hasBeenActive}`),
      true,
    )
  })
  await page.goto(address())
  await pick(page, B, true)
  const stream = page.locator("[data-stream]").filter({ visible: true }).first()
  await stream.waitFor()
  await rest(page)
  await reload(page)
  say("a reload stays in a session's terminal", await until(() => stream.isVisible()), await seen(page))
  await page.waitForTimeout(2_000)
  const focus = await page.evaluate(() => ({
    typing: document.activeElement?.matches("input, textarea") ?? false,
    on: document.activeElement?.outerHTML.slice(0, 120),
    coarse: matchMedia("(pointer: coarse)").matches,
    took: Reflect.get(window, "walkTook") as string[],
    touched: navigator.userActivation?.hasBeenActive,
  }))
  say("the terminal does not take the keyboard by itself", !focus.typing, focus)
  console.log(`lab orig ${ENGINE} ${JSON.stringify(focus)}`)
  say("no dialog about the terminal opens", (await page.locator("dialog[open]").filter({ visible: true }).count()) === 0)
  await shoot(page, `${ENGINE}-return-terminal`)
}

async function early(context: BrowserContext, _: string, B: string): Promise<void> {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.addInitScript(() => {
    const took: string[] = []
    Object.assign(window, { walkTook: took })
    addEventListener(
      "focusin",
      ({ target }) => took.push(`${(target as Element).className}, touched ${navigator.userActivation?.hasBeenActive}`),
      true,
    )
  })
  await page.goto(address())
  await pick(page, B, true)
  const stream = page.locator("[data-stream]").filter({ visible: true }).first()
  await stream.waitFor()
  await rest(page)
  await page.reload()
  await page.evaluate(() => 0)
  await rest(page)
  say("a reload stays in a session's terminal", await until(() => stream.isVisible()), await seen(page))
  await page.waitForTimeout(2_000)
  const focus = await page.evaluate(() => ({
    typing: document.activeElement?.matches("input, textarea") ?? false,
    on: document.activeElement?.outerHTML.slice(0, 120),
    coarse: matchMedia("(pointer: coarse)").matches,
    took: Reflect.get(window, "walkTook") as string[],
    touched: navigator.userActivation?.hasBeenActive,
  }))
  say("the terminal does not take the keyboard by itself", !focus.typing, focus)
  console.log(`lab early ${ENGINE} ${JSON.stringify(focus)}`)
  say("no dialog about the terminal opens", (await page.locator("dialog[open]").filter({ visible: true }).count()) === 0)
  await shoot(page, `${ENGINE}-return-terminal`)
}

async function lost(context: BrowserContext, A: string): Promise<void> {
  const page = await opened(context, A, "a.txt")
  await offline(async () => {
    await page.waitForTimeout(6_000)
  })
  await page.waitForTimeout(6_000)
  say("after a lost connection the file is still on screen", await inFile(page, "words of a.txt"), await seen(page))
}

async function links(context: BrowserContext, A: string, B: string): Promise<void> {
  const page = await opened(context, A, "a.txt")
  const { origin, hash } = new URL(address())
  const go = async (search: string) => {
    await page.goto(`${origin}/build.json`)
    await page.goto(`${origin}/${search}${hash}`)
    await rest(page)
  }
  const now = () => page.evaluate(() => (JSON.parse(sessionStorage.getItem("rove.web.selection") ?? "{}") as { taskId?: string }).taskId)
  await go(`?task=${B}`)
  say("a link opens the session it names", (await until(async () => (await now()) === B)) && (await panel(page).count()) === 0, await seen(page))
  say("and not the list", await until(() => back(page).isVisible()))
  await go("?task=nothing-here")
  await listed(page, A, "a link to a session that is not there leads to the list")
  await row(page, A).click()
  await rest(page)
  await go("?space=nothing-here")
  say("a link to a space does not open the session left before", (await panel(page).count()) === 0, await seen(page))
}

async function tabs(context: BrowserContext, A: string): Promise<void> {
  const one = await opened(context, A, "a.txt")
  const two = await opened(context, A, "b.txt")
  await reload(one)
  say("one tab comes back to its own file", await inFile(one, "words of a.txt"), await seen(one))
  await reload(two)
  say("and the other to its own", await inFile(two, "words of b.txt"), await seen(two))
}

async function crashes(context: BrowserContext, A: string): Promise<void> {
  const page = await opened(context, A, "a.txt")
  await page.addInitScript(() => {
    if (window !== window.top) return
    const openings = Number(sessionStorage.getItem("rove.web.phoneOpenings"))
    if (openings >= 2 || Reflect.get(window, "name") !== "breaks") return
    window.ResizeObserver = class {
      constructor() {
        throw new Error("this screen breaks")
      }
    } as unknown as typeof ResizeObserver
  })
  await page.evaluate(() => {
    window.name = "breaks"
  })
  for (const time of ["first", "second"]) {
    await reload(page)
    say(`the ${time} time the screen breaks it says so`, await until(() => page.getByText("This page hit an error").isVisible()), await seen(page))
  }
  await reload(page)
  await listed(page, A, "after breaking twice the list opens")
}

async function dies(context: BrowserContext, A: string): Promise<void> {
  const page = await opened(context, A, "a.txt")
  await page.addInitScript(() => {
    for (const event of ["pagehide", "visibilitychange"])
      window.addEventListener(event, (e) => e.stopImmediatePropagation(), true)
  })
  await reload(page)
  await reload(page)
  await reload(page)
  await listed(page, A, "a page that ended twice right after coming back opens on the list")
  await row(page, A).click()
  await rest(page)
  for (let i = 0; i < 3; i++) {
    await reload(page)
    await page.waitForTimeout(11_000)
  }
  say("pages that stayed up do not count", !(await onList(page, A)), await seen(page))
}

async function gone(context: BrowserContext, A: string): Promise<void> {
  const page = await opened(context, A, "gone.txt")
  await unlink(join(work, "gone.txt"))
  await reload(page)
  say("a file that was deleted gives way to the files", await until(async () => (await panel(page).count()) === 0), await seen(page))
  say("with a way back", await back(page).isVisible())
  const { repo } = (api(home, ["list"]) as { tasks: { id: string; repo: string }[] }).tasks.find((task) => task.id === A) as { repo: string }
  for (const [what, args] of [
    ["archived", ["archive"]],
    ["deleted", ["delete", "--force"]],
  ] as const) {
    const made = api(home, ["add", "--repo", repo, "--no-parent", "--title", `Soon ${what}`, "--command", "sh", "--start"]) as { taskId: string }
    const phone = await context.newPage()
    phone.setDefaultTimeout(15_000)
    await phone.goto(address())
    await row(phone, made.taskId).click()
    await back(phone).waitFor()
    await rest(phone)
    await phone.goto(`${new URL(address()).origin}/build.json`)
    api(home, [...args.slice(0, 1), "--task-id", made.taskId, ...args.slice(1)])
    if (what === "deleted") await phone.evaluate(() => localStorage.removeItem("rove.web.boot.v1"))
    await phone.goto(address())
    await listed(phone, A, `a session ${what} meanwhile leads to the list`)
    await phone.close()
  }
}

async function away(context: BrowserContext, A: string, B: string): Promise<void> {
  let off = false
  await context.routeWebSocket(/\/ws(\?|$)/, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((message) => server.send(message))
    server.onMessage((message) => {
      const said = String(message)
      if (!off || !said.includes(`"id":"${A}"`)) return ws.send(message)
      ws.send(
        JSON.stringify(
          JSON.parse(said, (_, value) =>
            value && typeof value === "object" && value.id === A && "title" in value ? { ...value, machine: { id: "deck", label: "Demo box", stale: true } } : value,
          ),
        ),
      )
    })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.goto(address())
  await row(page, A).click()
  await rest(page)
  off = true
  await reload(page)
  say("a session on a computer that is off says so, or the list shows", await until(async () => (await page.getByText("Demo box").filter({ visible: true }).count()) > 0), await seen(page))
  await shoot(page, `${ENGINE}-return-off`)
  if (!(await onList(page, B))) await back(page).click()
  await listed(page, B, "and Back leads to the list")
}

const steps: Step[] = [
  ["ways", PHONE, ways],
  ["terminal", PHONE, terminal],
  ["orig", PHONE, orig],
  ["early", PHONE, early],
  ["lost", PHONE, lost],
  ["previews", PHONE, previews],
  ["unsaved", PHONE, unsaved],
  ["unsent", PHONE, unsent],
  ["arrivals", PHONE, arrivals],
  ["links", PHONE, links],
  ["tabs", PHONE, tabs],
  ["crashes", PHONE, crashes],
  ["dies", PHONE, dies],
  ["away", PHONE, away],
  ["gone", PHONE, gone],
]
await walk(steps, {
  prepare: async (_, A) => {
    work = await worktree(home, A)
    for (const name of ["a.txt", "b.txt", "c.txt", "gone.txt"]) await writeFile(join(work, name), `words of ${name}\n`)
  },
})

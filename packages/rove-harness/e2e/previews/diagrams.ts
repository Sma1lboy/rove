import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { Locator, Page } from "@playwright/test"
import { type Chat, say } from "../away/fixture.ts"
import { type World, bridgeCall } from "../away/harness.ts"
import { type Look, pick, seen, showsChat, stuck, visit } from "./look.ts"

type Check = (what: string, ok: boolean, saw?: unknown) => void
interface Cast {
  readonly session: Chat
  readonly bot: Chat
  readonly members: readonly { id: string; taskId: string }[]
}
interface Place {
  readonly name: string
  readonly task: string
  readonly scope: string
  open(page: Page): Promise<void>
  write(text: string, done: boolean): Promise<void>
}

const source = (n: number) => `flowchart TD\n  A[Start] --> B[Step ${n}]\n  B --> C[Done]`
let count = 0

async function put(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(`${path}.new`, JSON.stringify(value))
  await rename(`${path}.new`, path)
}

function chatPlace(name: string, chat: Chat, w: World, live: boolean, look: Look): Place {
  const path = join(w.a.home.home, ".rove/headless-live", `${chat.taskId}.tab-1.json`)
  const state = (text: string, done: boolean) => ({ pid: process.pid, engine: "claude", working: !done, mode: null, modes: [], text: done ? "" : text, settled: done ? text : "", tool: null, ask: null })
  return {
    name,
    task: chat.taskId,
    scope: '[data-tp-part="transcript"]',
    open: async (page) => {
      await pick(look, page, chat.taskId)
      await showsChat(page)
    },
    write: async (text, done) => {
      if (done) await say(chat, "assistant", text)
      if (live) await put(path, state(text, done))
    },
  }
}

async function groupPlaces(look: Look, w: World, cast: Cast): Promise<Place[]> {
  const title = `Diagrams on ${look.name}`
  const { id } = await bridgeCall<{ id: string }>(w, "bots.groupSave", { name: title, members: cast.members })
  const store = join(dirname(dirname(cast.bot.cwd)), "bot-groups", id)
  const saved = JSON.parse(await readFile(join(store, "group.json"), "utf8")) as { members: unknown[]; updated: number }
  const turn = async (seq: number, text: string | null, done: boolean, thread?: string) => {
    const at = Date.now()
    const reply = { id: 1, member: saved.members[0], stage: "reply", at, ...(done ? { state: "done", text } : { state: "pending", typing: true, partial: text }) }
    await put(join(store, `${seq}.json`), { seq, at, text: "Draw it, please", ...(thread && { thread }), pid: process.pid, deadline: at + 3_600_000, replies: text === null ? [] : [reply] })
    if (thread) await put(join(store, "threads.json"), { [thread]: { seqs: [seq], at } })
    await put(join(store, "group.json"), { ...saved, seq, updated: at })
  }
  await turn(1, "Hello", true)
  const enter = (page: Page) => page.getByRole("button", { name: title }).filter({ visible: true }).first().click()
  return [
    { name: "group", task: cast.bot.taskId, scope: "[data-group-chat]", open: enter, write: (text, done) => turn(2, text, done) },
    {
      name: "side thread",
      task: cast.bot.taskId,
      scope: '[data-group-thread="1"]',
      open: async (page) => {
        await enter(page)
        await page.locator('[data-msg-thread="1"]').filter({ visible: true }).first().click()
      },
      write: (text, done) => turn(3, text, done, "1"),
    },
  ]
}

const watchLast = (scope: string) => {
  const states: string[] = []
  Reflect.set(window, "__states", states)
  const note = () => {
    const boxes = [...document.querySelectorAll(scope)].filter((el) => el.getClientRects().length)
    const all = boxes.flatMap((el) => [...el.querySelectorAll("[data-md-diagram]")])
    const now = `${all.length}${all.at(-1)?.getAttribute("data-md-diagram") ?? ""}`
    if (states.at(-1) !== now) {
      states.push(now)
      const why = all.slice(-2).map((el) => {
        const up: string[] = []
        for (let at = el.parentElement; at && up.length < 6; at = at.parentElement) {
          const data = [...at.attributes].filter((a) => a.name.startsWith("data-")).map((a) => `${a.name}=${a.value.slice(0, 40)}`)
          if (data.length) up.push(data.join(","))
        }
        return `${el.getAttribute("data-md-diagram")}@${Math.round(el.getBoundingClientRect().top)} in ${up.join(" < ")}`
      })
      if (!Reflect.get(window, "__why")) Reflect.set(window, "__why", [])
      ;(Reflect.get(window, "__why") as string[]).push(`${Math.round(performance.now())} ${now}: ${why.join(" | ")}`)
    }
    requestAnimationFrame(note)
  }
  note()
}

async function walkPlace(look: Look, w: World, place: Place, live: boolean, check: Check, out: string): Promise<void> {
  const at = `${look.name}, diagrams in a ${place.name}`
  const flow = source(++count)
  const open = `Here is the flow.\n\n\`\`\`mermaid\n${flow.slice(0, -12)}`
  const closed = `Here is the flow.\n\n\`\`\`mermaid\n${flow}\n\`\`\`\n\nMore words foll`
  const whole = `Here is the flow.\n\n\`\`\`mermaid\n${flow}\n\`\`\`\n\nMore words follow it.`
  if (live) await place.write("Here is", false)
  const { page, errors } = await visit({ ...look, task: place.task }, "chat")
  await place.open(page)
  const scope = page.locator(place.scope).filter({ visible: true }).first()
  await scope.waitFor()
  await page.waitForTimeout(1500)
  await page.evaluate(watchLast, place.scope)
  const states = () => page.evaluate(() => Reflect.get(window, "__states") as string[])
  const before = Number.parseInt((await states())[0] ?? "0", 10)
  const reach = (state: string) => seen(() => page.waitForFunction((want) => (Reflect.get(window, "__states") as string[]).at(-1) === want, `${before + 1}${state}`, { timeout: 20_000 }))
  if (live) {
    await place.write(open, false)
    check(`${at}: half a diagram is shown as its text`, await reach("source"), await states())
    await place.write(closed, false)
    check(`${at}: it is drawn once its text is whole, while the reply goes on`, await reach("drawn"), await states())
  }
  await place.write(whole, true)
  await scope.getByText("More words follow it.").last().waitFor()
  await reach("drawn")
  await page.waitForTimeout(1200)
  const all = await states()
  const steps = all.slice(all.findIndex((s) => s.startsWith(`${before + 1}`)))
  if (steps.length > 2) console.log(`NOTE ${at} diagram steps: ${JSON.stringify(await page.evaluate(() => Reflect.get(window, "__why")))}`)
  check(`${at}: it goes to a picture once and stays one`, steps.length > 0 && steps.at(-1) === `${before + 1}drawn` && steps.filter((s) => !s.endsWith("drawn")).length <= 1 && steps.length <= 2, all)

  const last: Locator = scope.locator("[data-md-diagram]").last()
  const img = last.locator("img")
  await img.click()
  const big = page.locator(".yarl__slide_image").first()
  check(`${at}: a press enlarges it`, await seen(() => big.waitFor({ timeout: 8000 })))
  await page.waitForTimeout(400)
  await page.keyboard.press("Escape")
  check(`${at}: Escape closes only the picture`, (await seen(() => big.waitFor({ state: "detached", timeout: 8000 }))) && (await scope.isVisible()))

  await last.hover()
  await last.getByRole("button", { name: "Show source" }).click()
  check(`${at}: its source is one press away`, await seen(() => last.locator("pre", { hasText: `Step ${count}` }).waitFor({ timeout: 8000 })))
  await last.getByRole("button", { name: "Show diagram" }).click()
  check(`${at}: and back`, await seen(() => img.waitFor({ timeout: 8000 })))

  const dark = await img.getAttribute("src")
  try {
    await bridgeCall(w, "prefs.set", { key: "themeMode", value: "light" })
    const redrawn = await seen(() =>
      page.waitForFunction(
        ([box, old]) => {
          const src = [...document.querySelectorAll<HTMLImageElement>(`${box} [data-md-diagram] img`)].at(-1)?.src
          return document.documentElement.style.colorScheme === "light" && !!src && src !== old
        },
        [place.scope, dark] as const,
      ),
    )
    check(`${at}: the light theme draws it again`, redrawn)
    await page.waitForTimeout(500)
    await page.screenshot({ path: join(out, `${at.replace(/\W+/g, "-")}-light.png`) })
  } finally {
    await bridgeCall(w, "prefs.set", { key: "themeMode", value: "dark" })
  }
  check(`${at}: the dark theme brings the first picture back`, await seen(() => page.waitForFunction(([box, old]) => [...document.querySelectorAll<HTMLImageElement>(`${box} [data-md-diagram] img`)].at(-1)?.src === old, [place.scope, dark] as const)))
  await page.screenshot({ path: join(out, `${at.replace(/\W+/g, "-")}-dark.png`) })
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check(`${at}: nothing is wider than the screen`, wide <= 0, wide)
  check(`${at}: no page errors`, errors.length === 0, errors)
  await page.context().close()
}

export async function diagrams(look: Look, w: World, cast: Cast, check: Check, out: string): Promise<void> {
  const places = [chatPlace("session", cast.session, w, false, look), chatPlace("bot", cast.bot, w, true, look), ...(await groupPlaces(look, w, cast))]
  for (const place of places) {
    try {
      await walkPlace(look, w, place, place.name !== "session", check, out)
    } catch (err) {
      const page = look.browser.contexts().at(-1)?.pages().at(-1)
      const at = await stuck(page, join(out, `${look.name.replace(/\W+/g, "-")}-diagrams-${place.name.replace(" ", "-")}-stuck.png`))
      check(`${look.name}, diagrams in a ${place.name}`, false, String(err) + at)
      for (const context of look.browser.contexts()) await context.close()
    }
  }
}

import type { Page } from "@playwright/test"
import { engine, flick } from "./browser.ts"
import { step } from "./steps.ts"
import { checkRowDraws, countRowDraws } from "./web-row-draws.ts"
import { openWebSite } from "./web-site.ts"

const site = await openWebSite(process.env.ROVE_RAIL_DRAG_URL)
const origin = site.origin

type Sent = { op: string; args: Record<string, unknown> }
function spyOps(): void {
  const parse = JSON.parse
  const sent: Sent[] = []
  Reflect.set(window, "__sent", sent)
  JSON.parse = function (this: unknown, text: string, reviver?: Parameters<typeof parse>[1]) {
    const value = parse.call(this, text, reviver)
    if (value && typeof value === "object" && typeof value.op === "string" && "id" in value)
      sent.push({ op: value.op, args: value.args ?? {} })
    return value
  } as typeof JSON.parse
}

const browser = await engine.launch()
const failures: string[] = []
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1300 } })
  page.setDefaultTimeout(10_000)
  await page.addInitScript(spyOps)
  await page.addInitScript(countRowDraws)
  await page.goto(`${origin}/demo.html?bots`)
  const row = (id: string) => page.locator(`[data-rail-body] [data-row='${id}']`)
  await row("B-MOMO").waitFor()
  const demo = (code: string) => page.evaluate(code)
  const sent = (from: number) => page.evaluate((n) => (Reflect.get(window, "__sent") as Sent[]).slice(n), from)
  const mark = () => page.evaluate(() => (Reflect.get(window, "__sent") as Sent[]).length)
  const writes = async (from: number) =>
    (await sent(from)).filter((s) => /^(task\.(move|pin|unpin)|project\.move|prefs\.set|bots\.|engine\.setOrder)/.test(s.op))
  const state = (prefix = "B-") =>
    page.evaluate(
      (p) => ({
        lifted: [...document.querySelectorAll("[data-rail-body] [data-lifted]")].map((e) => e.getAttribute("data-row")),
        dim: document.querySelector("[data-rail-body]")?.className.includes("opacity-45") ?? false,
        ring: document.querySelector("[data-rail-body] [data-row][class*='var(--focus)']") !== null,
        order: [...document.querySelectorAll(`[data-rail-body] [data-row^='${p}']`)]
          .map((e) => [e.getAttribute("data-row"), Math.round(e.getBoundingClientRect().top)] as const)
          .sort((a, b) => a[1] - b[1])
          .map((e) => e[0])
          .filter((id) => !id?.startsWith("B-W")),
      }),
      prefix,
    )
  const lift = async (id: string) => {
    const box = await row(id).boundingBox()
    if (!box) throw new Error(`no ${id}`)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    for (let i = 1; i <= 5; i++) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - i * 4)
  }
  const over = async (id: string, at: "top" | "bottom" = "top", prefix = "B-") => {
    const box = await row(id).boundingBox()
    if (!box) throw new Error(`no ${id}`)
    const y = at === "top" ? box.y + 4 : box.y + box.height - 10
    for (let i = 0; i <= 6; i++) await page.mouse.move(box.x + box.width / 2, y + i)
    await page.waitForTimeout(250)
    for (let i = 0; i <= 3; i++) await page.mouse.move(box.x + box.width / 2, y + 6 + i)
    if ((await state(prefix)).lifted.length === 0) throw new Error(`the drag over ${id} never started`)
  }
  const check = async (name: string, want: { order?: string[] }, prefix = "B-") => {
    step()
    const got = await state(prefix)
    if (got.lifted.length > 0 || got.dim) failures.push(`${name}: still lifted ${JSON.stringify(got)}`)
    if (want.order && got.order.join() !== want.order.join())
      failures.push(`${name}: order ${got.order.join()} (want ${want.order.join()})`)
  }
  const expect = (name: string, ok: boolean, detail: unknown) => {
    step()
    if (!ok) failures.push(`${name}: ${JSON.stringify(detail)}`)
  }
  const home = ["B-ALFRED", "B-MOMO"]
  const moved = ["B-MOMO", "B-ALFRED"]
  await check("start", { order: home })

  await checkRowDraws(page, { open: "B-MOMO", other: "B-ALFRED", lift, expect })
  await check("draw count drag cancelled", { order: home })

  await demo(`__roveDemo.load.set("hold")`)
  await lift("B-MOMO")
  await over("B-ALFRED")
  await page.mouse.up()
  await page.waitForTimeout(3600)
  await check("save never answers", { order: home })
  await demo(`__roveDemo.load.set("live")`)
  await page.waitForTimeout(3500)

  await demo(`__roveDemo.load.set("hold")`)
  await lift("B-MOMO")
  await over("B-ALFRED")
  await page.mouse.up()
  await page.waitForTimeout(200)
  await check("save pending", { order: moved })
  await demo(`__roveDemo.load.set("fail")`)
  await page.waitForTimeout(400)
  await check("save failed", { order: home })
  if ((await page.locator("[data-sonner-toast]").count()) === 0) failures.push("save failed: no toast")
  await demo(`__roveDemo.load.set("live")`)
  await page.waitForTimeout(3500)

  await lift("B-MOMO")
  await over("B-ALFRED")
  await page.mouse.up()
  await page.waitForTimeout(600)
  await check("save lands", { order: moved })
  await lift("B-MOMO")
  await over("B-ALFRED", "bottom")
  await page.mouse.up()
  await page.waitForTimeout(600)
  await check("dragged back", { order: home })

  let from = await mark()
  await lift("B-MOMO")
  await over("B-ALFRED")
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await page.waitForTimeout(300)
  await check("escape", { order: home })
  expect("escape writes nothing", (await writes(from)).length === 0, await writes(from))

  await lift("B-MOMO")
  await page.mouse.move(900, 400, { steps: 5 })
  await page.mouse.up()
  await page.waitForTimeout(300)
  await check("let go outside the sidebar", { order: home })

  from = await mark()
  await lift("B-MOMO")
  await over("B-ALFRED")
  await page.mouse.move(-40, 300, { steps: 5 })
  await page.mouse.up()
  await page.waitForTimeout(300)
  await check("let go outside the window", { order: home })
  expect("outside the window writes nothing", (await writes(from)).length === 0, await writes(from))

  const sub = (await demo(`__roveDemo.answer("tasks.subscribe")`)) as { tasks: { id: string; pinned?: boolean }[] }
  const refresh = (payload: unknown) =>
    page.evaluate((p) => {
      const d = (globalThis as unknown as { __roveDemo: { put: (op: string, v: unknown) => void; push: (e: string, v: unknown) => void } }).__roveDemo
      d.put("tasks.subscribe", p)
      d.push("tasks.patch", { from: -1 })
    }, payload)
  await lift("B-MOMO")
  await over("B-ALFRED")
  await refresh({ ...sub, tasks: sub.tasks.filter((t) => t.id !== "B-MOMO") })
  await page.waitForTimeout(400)
  await refresh(sub)
  await page.waitForTimeout(400)
  await page.mouse.move(900, 400, { steps: 5 })
  await page.mouse.up()
  await page.mouse.move(905, 405)
  await page.waitForTimeout(300)
  await check("row rebuilt mid-drag", { order: home })

  await page.evaluate(() => {
    const d = Reflect.get(globalThis, "__roveDemo") as { answer: (op: string) => { prefs: object }; put: (op: string, v: unknown) => void; push: (e: string, v: unknown) => void }
    const p = d.answer("prefs.get")
    d.put("prefs.get", { ...p, prefs: { ...p.prefs, railSort: "default" } })
    d.push("prefs", {})
  })
  await row("T-WAIT").and(page.locator(".cursor-grab")).waitFor()
  await page.waitForFunction(() =>
    document
      .querySelector("[data-rail-body]")
      ?.getAnimations({ subtree: true })
      .every((a) => a.effect?.getTiming().iterations === Number.POSITIVE_INFINITY),
  )
  const tasks = await state("T-")

  from = await mark()
  const work = await row("T-WORK").boundingBox()
  if (!work) throw new Error("no T-WORK")
  await page.mouse.move(work.x + 40, work.y + work.height / 2)
  await page.mouse.down()
  await page.mouse.move(work.x + 42, work.y + work.height / 2 + 1)
  expect("a press that barely moves does not lift", (await state("T-")).lifted.length === 0, await state("T-"))
  await page.mouse.up()
  await page.waitForTimeout(300)
  expect("a click opens the row", (await row("T-WORK").getAttribute("class"))?.includes("bg-selected"), await row("T-WORK").getAttribute("class"))
  expect("a click writes no move", (await writes(from)).length === 0, await writes(from))

  await row("T-WAIT").click()
  await row("T-REV").click({ modifiers: ["Shift"] })
  const picked = await page.locator("[data-rail-body] [data-row].bg-primary-soft").count()
  expect("shift-click picks a range", picked >= 3, picked)
  await row("T-LAND").click({ modifiers: ["ControlOrMeta"] })
  const unpicked = await page.locator("[data-rail-body] [data-row].bg-primary-soft").count()
  expect("cmd-click toggles one", unpicked === picked - 1, { picked, unpicked })
  await row("T-REV").click({ button: "right" })
  expect("a picked row opens the menu for all of them", await page.getByRole("menuitem", { name: /^Archive \d+ sessions$/ }).isVisible(), picked)
  await page.keyboard.press("Escape")
  await row("T-LAND").click({ modifiers: ["ControlOrMeta"] })
  await page.keyboard.press("Escape")
  const tinted = () => page.locator("[data-rail-body] [data-row].bg-primary-soft").count()
  expect("escape clears the pick", (await tinted()) === 0, await tinted())
  const pickTwo = async () => {
    await row("T-WAIT").click()
    await row("T-REV").click({ modifiers: ["Shift"] })
  }
  const outside = { x: (page.viewportSize()?.width ?? 0) - 5, y: (page.viewportSize()?.height ?? 0) / 2 }
  await pickTwo()
  await page.mouse.click(outside.x, outside.y)
  expect("a click outside the sidebar clears the pick", (await tinted()) === 0, await tinted())
  await pickTwo()
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press("Escape")
  expect("escape clears the pick wherever focus is", (await tinted()) === 0, await tinted())
  await pickTwo()
  await row("T-REV").click({ button: "right" })
  await page.getByRole("menuitem", { name: /^Remove \d+ sessions$/ }).click()
  await page.getByRole("dialog").getByRole("heading").click()
  expect("the menu and its confirm box keep the pick", (await tinted()) >= 2, await tinted())
  await page.keyboard.press("Escape")
  await page.getByRole("dialog").waitFor({ state: "hidden" })
  await page.keyboard.press("Escape")
  await row("T-WAIT").click()

  from = await mark()
  await lift("T-WAIT")
  await over("T-REV", "bottom", "T-")
  expect("no cursor ring mid-drag", !(await state("T-")).ring, await state("T-"))
  await page.mouse.up()
  await page.waitForTimeout(600)
  const landed = (await state("T-")).order
  const steps = (await writes(from)).filter((s) => s.op === "task.move")
  const below = (order: (string | null)[]) => order.indexOf("T-WAIT") === order.indexOf("T-REV") + 1
  let late = 600
  if (!below(landed)) while (late < 4_000 && !below((await state("T-")).order)) await page.waitForTimeout(100).then(() => (late += 100))
  expect("a session lands below the row let go on", below(landed), { landed, late, steps })
  expect(
    "one task.move per place, all one way",
    steps.length > 0 &&
      steps.every((s) => s.args.taskId === "T-WAIT" && s.args.direction === "down"),
    steps,
  )
  await page.waitForTimeout(3500)

  from = await mark()
  await lift("T-WAIT")
  const idle = await row("T-IDLE").boundingBox()
  if (!idle) throw new Error("no T-IDLE")
  await page.mouse.move(idle.x + 60, idle.y + 10, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(300)
  await check("across workspaces", { order: tasks.order }, "T-")
  expect("across workspaces writes nothing", (await writes(from)).length === 0, await writes(from))
  from = await mark()
  await lift("T-WAIT")
  await over("T-REV", "bottom", "T-")
  await flick(page, idle.x + 60, idle.y + 10)
  await page.mouse.up()
  await page.waitForTimeout(300)
  await check("let go in another workspace before the last move is drawn", { order: tasks.order }, "T-")
  expect("a quick let go in another workspace writes nothing", (await writes(from)).length === 0, await writes(from))
  await page.waitForTimeout(3500)

  await lift("T-WAIT")
  const rev = await row("T-REV").boundingBox()
  if (!rev) throw new Error("no T-REV")
  await flick(page, rev.x + rev.width / 2, rev.y + rev.height - 4)
  await page.mouse.up()
  await page.waitForTimeout(600)
  expect("a quick let go in its own workspace lands where it was let go", below((await state("T-")).order), await state("T-"))
  await page.waitForTimeout(3500)

  from = await mark()
  await lift("B-MOMO")
  await page.mouse.move(work.x + 60, work.y + 10, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(300)
  await check("bot onto a session", { order: home })
  expect("bot onto a session writes nothing", (await writes(from)).length === 0, await writes(from))

  from = await mark()
  await row("project:/work/marketing-site").scrollIntoViewIfNeeded()
  await lift("project:/work/marketing-site")
  await over("project:/work/payments-api", "top", "project:")
  await page.mouse.up()
  const projects = (await writes(from)).filter((s) => s.op === "project.move")
  expect(
    "a workspace lands above another",
    projects.length === 1 &&
      projects[0]?.args.repo === "/work/marketing-site" &&
      projects[0]?.args.target === "/work/payments-api" &&
      projects[0]?.args.side === "before",
    projects,
  )
  await page.waitForTimeout(3500)

  const pins = new Set(["T-LAND", "T-REV"])
  await refresh({ ...sub, tasks: sub.tasks.map((t) => (pins.has(t.id) ? { ...t, pinned: true } : t)) })
  await page.waitForTimeout(500)
  const pinnedOrder = (await state("T-")).order.filter((id) => id && pins.has(id))
  from = await mark()
  await lift(pinnedOrder[1] as string)
  await over(pinnedOrder[0] as string, "top", "T-")
  await page.mouse.up()
  await page.waitForTimeout(400)
  const after = (await state("T-")).order.filter((id) => id && pins.has(id))
  expect("a pinned session takes a new place among pins", after.join() === [...pinnedOrder].reverse().join(), { pinnedOrder, after })
  from = await mark()
  await lift("T-WORK")
  await page.mouse.move(work.x + 60, ((await row(after[0] as string).boundingBox())?.y ?? 0) + 6, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(300)
  expect(
    "a drag never pins or unpins",
    (await writes(from)).every((s) => !/^task\.(pin|unpin)$/.test(s.op) && s.op !== "task.move"),
    await writes(from),
  )
  await refresh(sub)
  await page.waitForTimeout(500)

  await page.setViewportSize({ width: 1440, height: 420 })
  await page.waitForTimeout(300)
  const railBox = async () => {
    const box = await page.locator("[data-rail-body]").boundingBox()
    if (!box) throw new Error("no rail")
    return box
  }
  const scrollTop = () => page.evaluate(() => document.querySelector("[data-rail-body]")?.scrollTop ?? 0)
  const scrollBy = (dy: number) =>
    page.evaluate((d) => document.querySelector("[data-rail-body]")?.scrollBy(0, d), dy)
  const group = () =>
    page.evaluate(() => {
      const ids = [...document.querySelectorAll("[data-rail-body] [data-row]")]
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
        .map((e) => e.getAttribute("data-row") as string)
      return ids.slice(ids.indexOf("project:/work/payments-api") + 1, ids.indexOf("project:/work/marketing-site"))
    })
  const hold = async (until: () => Promise<boolean>) => {
    for (let i = 0; i < 200 && !(await until()); i++) await page.waitForTimeout(25)
  }
  const rows = await group()
  const first = rows[0] as string
  const last = rows[rows.length - 1] as string
  const firstTop = (await row(first).boundingBox())?.y ?? 0
  await scrollBy(firstTop - (await railBox()).y - 50)
  await page.waitForTimeout(200)
  let rail = await railBox()
  expect("the last row starts out of view", ((await row(last).boundingBox())?.y ?? 0) > rail.y + rail.height, last)

  let start = await row(first).boundingBox()
  if (!start) throw new Error(`no ${first}`)
  from = await mark()
  let top = await scrollTop()
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  for (let i = 1; i <= 5; i++) await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2 + i * 4)
  await page.waitForTimeout(600)
  expect("a drag in the middle of the list does not scroll it", (await scrollTop()) === top, { top, now: await scrollTop() })
  await page.mouse.move(start.x + start.width / 2, rail.y + rail.height - 6, { steps: 8 })
  await hold(async () => ((await row(last).boundingBox())?.y ?? 9999) + 32 < rail.y + rail.height - 90)
  await page.mouse.move(start.x + start.width / 2, rail.y + rail.height - 80)
  await page.waitForTimeout(300)
  expect("holding at the bottom edge scrolls down", (await scrollTop()) > top, { top, now: await scrollTop() })
  let target = await row(last).boundingBox()
  if (!target) throw new Error(`no ${last}`)
  await page.mouse.move(target.x + target.width / 2, target.y - 12, { steps: 4 })
  await page.waitForTimeout(300)
  target = (await row(last).boundingBox()) ?? target
  await page.mouse.move(target.x + target.width / 2, target.y + 8)
  await page.waitForTimeout(300)
  await page.mouse.up()
  await page.waitForTimeout(600)
  let placed = await group()
  let moves = (await writes(from)).filter((s) => s.op === "task.move")
  expect("scrolled down, the row lands below one that was out of view", placed.indexOf(first) === placed.indexOf(last) + 1, placed)
  expect(
    "scrolled down, every step moves it down",
    moves.length > 0 && moves.every((s) => s.args.taskId === first && s.args.direction === "down"),
    moves,
  )
  await page.waitForTimeout(3500)

  const again = await group()
  const head = again[0] as string
  const tail = again[again.length - 1] as string
  await row(tail).evaluate((e) => e.scrollIntoView({ block: "end" }))
  await scrollBy(50)
  await page.waitForTimeout(200)
  rail = await railBox()
  expect("the first row is out of view", ((await row(head).boundingBox())?.y ?? 0) < rail.y, head)
  start = await row(tail).boundingBox()
  if (!start) throw new Error(`no ${tail}`)
  from = await mark()
  top = await scrollTop()
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  for (let i = 1; i <= 5; i++) await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2 - i * 4)
  await page.mouse.move(start.x + start.width / 2, rail.y + 6, { steps: 8 })
  await hold(async () => ((await row(head).boundingBox())?.y ?? -9999) > rail.y + 90)
  await page.mouse.move(start.x + start.width / 2, rail.y + 80)
  await page.waitForTimeout(300)
  expect("holding at the top edge scrolls up", (await scrollTop()) < top, { top, now: await scrollTop() })
  target = await row(head).boundingBox()
  if (!target) throw new Error(`no ${head}`)
  await page.mouse.move(target.x + target.width / 2, target.y + target.height + 12, { steps: 4 })
  await page.waitForTimeout(300)
  target = (await row(head).boundingBox()) ?? target
  await page.mouse.move(target.x + target.width / 2, target.y + 6)
  await page.waitForTimeout(300)
  await page.mouse.up()
  await page.waitForTimeout(600)
  placed = await group()
  moves = (await writes(from)).filter((s) => s.op === "task.move")
  expect("scrolled up, the row lands above one that was out of view", placed.indexOf(tail) === placed.indexOf(head) - 1, placed)
  expect(
    "scrolled up, every step moves it up",
    moves.length > 0 && moves.every((s) => s.args.taskId === tail && s.args.direction === "up"),
    moves,
  )
  await page.setViewportSize({ width: 1440, height: 1300 })

  await engines(failures)
  step()
  if (failures.length > 0) throw new Error(`rail drag:\n${failures.join("\n")}`)
  console.log("rail drag ok")
} finally {
  await browser.close()
  site.close()
}

async function engines(failures: string[]): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page: Page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.addInitScript(spyOps)
  await page.addInitScript(() => sessionStorage.setItem("rove.web.settings", JSON.stringify({ section: "engines" })))
  await page.goto(`${origin}/demo.html`)
  const list = page.locator("[data-engine-list] [data-engine]")
  await list.nth(1).waitFor()
  await page.waitForTimeout(800)
  const order = () => page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-engine-list] [data-engine]")]
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
      .map((e) => e.dataset.engine))
  const before = await order()
  const drag = async (escape = false) => {
    const a = await list.nth(0).boundingBox()
    const b = await list.nth(1).boundingBox()
    if (!a || !b) throw new Error("no engine rows")
    await page.mouse.move(b.x + 200, b.y + 20)
    await page.mouse.down()
    await page.mouse.move(a.x + 200, a.y + 10, { steps: 8 })
    if (escape) await page.keyboard.press("Escape")
    await page.mouse.up()
  }
  await drag(true)
  await page.waitForTimeout(300)
  if ((await order()).join() !== before.join()) failures.push(`engines escape: ${(await order()).join()}`)
  await page.evaluate(`__roveDemo.load.set("hold")`)
  await drag()
  const swapped = [before[1], before[0], ...before.slice(2)].join()
  for (let i = 0; i < 5; i++) {
    await page.waitForTimeout(100)
    const now = (await order()).join()
    if (now !== swapped) failures.push(`engines held drop at ${i * 100}ms: ${now} (want ${swapped})`)
  }
  const saves = await page.evaluate(() => (Reflect.get(window, "__sent") as Sent[]).filter((s) => s.op === "engine.setOrder"))
  if (saves.length !== 1 || (saves[0]?.args.ids as string[]).slice(0, 2).join() !== swapped.split(",").slice(0, 2).join())
    failures.push(`engines save: ${JSON.stringify(saves)}`)
  await page.evaluate(`__roveDemo.load.set("live")`)
  await context.close()
  await engineEdge(failures)
}

async function engineEdge(failures: string[]): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 240 } })
  const page: Page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.addInitScript(spyOps)
  await page.addInitScript(() => sessionStorage.setItem("rove.web.settings", JSON.stringify({ section: "engines" })))
  const list = page.locator("[data-engine-list] [data-engine]")
  const load = async () => {
    await page.goto(`${origin}/demo.html`)
    await list.nth(2).waitFor({ state: "attached" })
    await page.waitForTimeout(800)
  }
  await load()
  const ids = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-engine-list] [data-engine]")].map((e) => e.dataset.engine as string),
  )
  const box = async (i: number) => {
    const b = await list.nth(i).boundingBox()
    if (!b) throw new Error(`no engine ${i}`)
    return b
  }
  const last = ids.length - 1
  const view = page.viewportSize()?.height ?? 240
  const order = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("[data-engine-list] [data-engine]")]
        .sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top)
        .map((e) => e.dataset.engine)
        .join(),
    )
  const saved = () => page.evaluate(() => (Reflect.get(window, "__sent") as Sent[]).filter((s) => s.op === "engine.setOrder"))
  const listEnd = () => page.locator("[data-engine-list]").evaluate((el) => el.getBoundingClientRect().bottom)
  const dragPastTheEnd = async () => {
    if ((await box(last)).y + 30 < view) failures.push("engines edge: the last engine starts in view")
    const a = await box(0)
    await page.mouse.move(a.x + 200, a.y + 20)
    await page.mouse.down()
    for (let i = 1; i <= 5; i++) await page.mouse.move(a.x + 200, a.y + 20 + i * 2)
    await page.mouse.move(a.x + 200, view - 6, { steps: 8 })
    for (let i = 0; i < 200 && (await listEnd()) > view - 6; i++) await page.waitForTimeout(25)
    await page.waitForTimeout(300)
    if ((await listEnd()) > view - 6) failures.push("engines edge: the page never scrolled past the list")
  }
  const want = [...ids.slice(1), ids[0]].join()
  await dragPastTheEnd()
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await page.waitForTimeout(300)
  const cancelled = await saved()
  if (cancelled.length !== 0) failures.push(`engines Escape saved: ${JSON.stringify(cancelled)}`)
  if ((await order()) !== ids.join()) failures.push(`engines Escape order: ${await order()}`)
  await load()
  await dragPastTheEnd()
  const now = await order()
  await page.mouse.up()
  await page.waitForTimeout(300)
  if (now !== want) failures.push(`engines edge preview before letting go: ${now} (want ${want})`)
  const saves = await saved()
  if (saves.length !== 1 || (saves[0]?.args.ids as string[]).join() !== want)
    failures.push(`engines edge save: ${JSON.stringify(saves)}`)
  await context.close()
}

import { mkdirSync } from "node:fs"
import type { Page } from "@playwright/test"
import { engine } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const SHOTS = process.env.ROVE_BOT_FACES_SHOTS
const FRAMES = 8
const GAP_MS = 350
const SETTLE_MS = 3000
const AT_REST = ["idle", "asleep"]
const MOVING = ["working", "waiting", "done", "failed"]
const failures: string[] = []
const site = await openWebSite(process.env.ROVE_BOT_FACES_URL)
const browser = await engine.launch()

const seed = (page: Page, swapped: boolean) =>
  page.evaluate((swapped) => {
    const demo = Reflect.get(window, "__roveDemo")
    const now = demo.answer("tasks.subscribe")
    const yuzu = now.tasks.find((task: { id: string }) => task.connector === "bot" && task.id === "B-MOMO") ?? now.tasks[0]
    const at = Date.now()
    const idle = { kind: "idle", state: "turn_complete", since: at }
    const working = { kind: "running", state: "running", since: at }
    const statuses = {
      Idle: swapped ? working : idle,
      Working: swapped ? idle : working,
      Waiting: { kind: "needs-input", state: "needs_input", since: at },
      Done: { kind: "unseen", state: "turn_complete", since: at },
      Failed: { kind: "attention", reason: "error", since: at },
      Asleep: { ...idle, since: at - 2 * 3_600_000 },
    }
    const tasks = Object.entries(statuses).map(([name, rowStatus], i) => ({
      ...yuzu,
      id: `B-${i}`,
      repo: `/Users/demo/.rove/bots/bot-${i}`,
      title: name,
      label: name,
      createdAt: new Date(at - 3 * 3_600_000).toISOString(),
      rowStatus,
      activity: null,
      tabStatus: {},
    }))
    demo.put("tasks.subscribe", { ...now, tasks, gates: [], archived: [] })
    demo.push("tasks", demo.answer("tasks.subscribe"))
  }, swapped)

async function moves(page: Page, name: string): Promise<{ pose: string; moved: boolean }> {
  const face = page.locator('[data-rail-body] [data-row]').filter({ hasText: name }).locator("[data-bot-pose]").first()
  const box = await face.boundingBox()
  if (!box) throw new Error(`no face for ${name}`)
  const pose = (await face.getAttribute("data-bot-pose")) ?? ""
  const drawn = () =>
    face.evaluate((el) => `${el.outerHTML} ${el.getAnimations({ subtree: true }).filter((one) => one.playState === "running").length}`)
  const resting = AT_REST.includes(pose)
  const seen = new Set<string>()
  for (let i = 0; i < FRAMES; i++) {
    seen.add(resting ? await drawn() : (await page.screenshot({ clip: box })).toString("base64"))
    await page.waitForTimeout(GAP_MS)
  }
  return { pose, moved: seen.size > 1 || (resting && !/ 0$/.test([...seen][0] ?? "")) }
}

const SLOWED = 4
const CHANGE_MS = 4500
const AROUND = 14
const TOP = { x: 0, y: 0, width: 390, height: 120 }

async function stray(page: Page, reader: Page): Promise<number> {
  const faces = await page.locator("[data-bot-head], [data-nav=bot-reply]").evaluateAll((all) =>
    all.map((el) => {
      const { left, top, right, bottom } = el.getBoundingClientRect()
      return { left, top, right, bottom }
    }),
  )
  const png = (await page.screenshot({ clip: TOP })).toString("base64")
  return reader.evaluate(
    async ({ png, faces, around, width }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${png}`
      await image.decode()
      const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height })
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
      ctx.drawImage(image, 0, 0)
      const { data } = ctx.getImageData(0, 0, image.width, image.height)
      const scale = image.width / width
      let coloured = 0
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0]
        if (Math.max(r, g, b) - Math.min(r, g, b) < 60) continue
        const x = ((i / 4) % image.width) / scale
        const y = Math.floor(i / 4 / image.width) / scale
        const inside = faces.some(
          (f) => x > f.left - around && x < f.right + around && y > f.top - around && y < f.bottom + around,
        )
        if (!inside) coloured++
      }
      return Math.round(coloured / scale ** 2)
    },
    { png, faces, around: AROUND, width: TOP.width },
  )
}

async function staysInPlace(what: string, late: boolean, change: (page: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })
  const reader = await context.newPage()
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.addInitScript(
    ({ slowed, late }) => {
      if (late) sessionStorage.setItem("rove.demo.load", "hold")
      const frame = window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame = (draw) => frame((at) => draw(at / slowed))
    },
    { slowed: SLOWED, late },
  )
  await page.goto(`${site.origin}/demo.html?bots&unread`)
  await page.getByText("Alfred", { exact: true }).filter({ visible: true }).first().click()
  await page.locator("[data-nav=bot-reply] image").first().waitFor()
  await page.locator("[data-bot-head] image").first().waitFor()
  await page.waitForTimeout(SETTLE_MS)
  const body = () => page.locator("[data-bot-head] image, [data-nav=bot-reply] image").evaluateAll((all) => all.map((el) => el.getAttribute("href")).join(" "))
  const was = await body()
  await change(page)
  let worst = 0
  const until = Date.now() + CHANGE_MS
  for (let i = 0; Date.now() < until; i++) {
    const now = await stray(page, reader)
    if (SHOTS && (i === 6 || now > worst * 1.2)) {
      mkdirSync(SHOTS, { recursive: true })
      await page.screenshot({ path: `${SHOTS}/${late ? "late-look" : "next-bot"}-${now > 200 ? "too-big" : "during"}.png` })
    }
    worst = Math.max(worst, now)
  }
  if ((await body()) === was) failures.push(`${what}: the face never changed`)
  if (worst > 200) failures.push(`${what}: a face is drawn over the top of the page (${worst} px² outside its button)`)
  step()
  await context.close()
}

try {
  await staysInPlace("the next unread bot changes", false, (page) =>
    page.evaluate(() => {
      const demo = Reflect.get(window, "__roveDemo")
      const now = demo.answer("tasks.subscribe")
      const attention = now.attention.filter((row: { taskId: string }) => row.taskId !== "B-MOMO")
      demo.put("tasks.subscribe", { ...now, attention })
      demo.push("tasks", demo.answer("tasks.subscribe"))
    }),
  )
  await staysInPlace("a bot's look arrives late", true, (page) =>
    page.evaluate(() => Reflect.get(window, "__roveDemo").load.set("live")),
  )
  for (const width of [1440, 390]) {
    const phone = width < 560
    const page = await browser.newPage({ viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone })
    page.setDefaultTimeout(10_000)
    await page.goto(`${site.origin}/demo.html?bots`)
    await page.getByText("payments-api").first().waitFor()
    for (const swapped of [false, true]) {
      await seed(page, swapped)
      await page.mouse.move(width - 5, 5)
      await page.waitForTimeout(SETTLE_MS)
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true })
        await page.screenshot({ path: `${SHOTS}/${width}-${swapped ? "after-a-change" : "first"}.png` })
      }
      const names = swapped ? ["Idle", "Working"] : ["Idle", "Working", "Waiting", "Done", "Failed", "Asleep"]
      for (const name of names) {
        const want = swapped ? (name === "Idle" ? "working" : "idle") : name.toLowerCase()
        const { pose, moved } = await moves(page, name)
        const what = `at ${width}, ${swapped ? "after a change, " : ""}the ${want} face`
        if (pose !== want) failures.push(`${what} is drawn ${pose}`)
        else if (moved && AT_REST.includes(want)) failures.push(`${what} keeps moving`)
        else if (!moved && MOVING.includes(want)) failures.push(`${what} does not move`)
        step()
      }
    }
    await page.close()
  }
} catch (err) {
  failures.push(String(err).split("\n").slice(0, 3).join(" "))
} finally {
  await browser.close()
  site.close()
}
if (failures.length) {
  console.error(failures.map((failure) => `FAILED: ${failure}`).join("\n"))
  process.exit(1)
}
console.log("bot faces: idle and sleeping bots hold still in the list; the others move, also right after a change")

import { writeFileSync } from "node:fs"
import type { Locator, Page } from "@playwright/test"
import { engine } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const STEP_MS = 10_000

const site = await openWebSite(process.env.ROVE_BOT_ASKS_URL)
const origin = site.origin

const failures: string[] = []
const shots = process.env.ROVE_BOT_ASKS_SHOTS
const browser = await engine.launch()

type Gate = { id: string; question: string; options: { key: string; label: string; detail?: string }[]; group?: string; taskId?: string }

function recordAsks(): void {
  const log: { id: number; gateId?: string; option?: string; ok?: boolean }[] = []
  Reflect.set(window, "__asks", log)
  const parse = JSON.parse
  JSON.parse = function (text: string, reviver?: (k: string, v: unknown) => unknown) {
    const v = parse.call(this, text, reviver)
    if (v && v.op === "gate.answer") log.push({ id: v.id, gateId: v.args?.gateId, option: v.args?.option })
    else if (v && typeof v.id === "number" && "ok" in v) {
      const sent = log.find((row) => row.id === v.id)
      if (sent) sent.ok = v.ok
    }
    return v
  }
}

const asks = (page: Page) =>
  page.evaluate(() => (Reflect.get(window, "__asks") as { gateId: string; option: string; ok?: boolean }[]).slice())

const setGates = (page: Page, gates: Gate[]) =>
  page.evaluate(
    (rows) => {
      const demo = Reflect.get(globalThis, "__roveDemo")
      const subscribed = demo.answer("tasks.subscribe")
      demo.put("tasks.subscribe", { ...subscribed, gates: rows })
      demo.push("tasks", demo.answer("tasks.subscribe"))
    },
    gates.map((g) => ({
      taskId: "B-ALFRED",
      tabId: "tab-1",
      status: "open",
      label: "Alfred",
      createdAt: new Date(T0 + ORDER.indexOf(g.id) * 1000).toISOString(),
      ...g,
    })),
  )

const T0 = Date.now() - 3_600_000
const ORDER = ["z-1", "z-2", "x-1", "x-2", "d-1", "d-2", "m-3", "m-4", "m-5", "m-6", "m-7", "s-1", "s-2", "s-3", "s-4", "s-5", "s-6", "w-1", "w-2", "w-3", "w-4", "l-1", "y-1"]

const load = (page: Page, mode: "live" | "hold" | "fail") =>
  page.evaluate((m) => Reflect.get(globalThis, "__roveDemo").load.set(m), mode)

const card = (page: Page) => page.locator('[data-tp-part="transcript"] [data-tp-part="gate-ask"]')
const tabs = (c: Locator) => c.getByRole("tab")
const tabLabels = (c: Locator) => tabs(c).allTextContents()
const picked = (c: Locator) => c.locator('[role=tab][aria-selected="true"]').textContent()
const answeredLine = (c: Locator) => c.getByRole("status").textContent()
const question = (c: Locator) => c.locator("p").first().textContent()
const rowsOf = (c: Locator) =>
  c.locator("[role=tab]").evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size)
const onStep = (page: Page, text: string) =>
  page.waitForFunction(
    (want) => document.querySelector('[data-tp-part="transcript"] [data-tp-part="gate-ask"] p')?.textContent === want,
    text,
  )
const stepCount = (page: Page, n: number) =>
  page.waitForFunction(
    (want) =>
      document.querySelectorAll('[data-tp-part="transcript"] [data-tp-part="gate-ask"] [role=tab]').length === want,
    n,
  )
const acked = (page: Page, n: number) =>
  page.waitForFunction((want) => {
    const log = Reflect.get(window, "__asks") as { ok?: boolean }[]
    return log.length === want && log.every((row) => row.ok !== undefined)
  }, n)
const field = (page: Page) => page.locator('[data-tp-part="transcript"] textarea')

const zh2: Gate[] = [
  {
    id: "z-1",
    question: "周末团建你说的“下午那一场”是哪一项？",
    options: [
      { key: "a", label: "湖边骑行" },
      { key: "b", label: "最后一站的手作陶艺" },
      { key: "c", label: "三人桌游" },
    ],
  },
  {
    id: "z-2",
    question:
      "菜单不统一的原因查清了（对比表放在聊天里）：没有统一的点单入口，份量和价格各店各定，而且规则和抽查都不看实际份量。按它的建议改吗？",
    options: [
      { key: "a", label: "按建议改 (Recommended)" },
      { key: "b", label: "先只改看得到的几家" },
    ],
  },
]

const mixed6: Gate[] = [
  ...zh2.map((g, i) => ({ ...g, id: `x-${i + 1}` })),
  {
    id: "m-3",
    group: "card-x",
    question: "发布说明用哪种语气？",
    options: [
      { key: "a", label: "大白话" },
      { key: "b", label: "工程师口吻，列出每个改动的文件和行为差异，再附上迁移步骤与回滚办法" },
    ],
  },
  {
    id: "m-4",
    group: "card-x",
    question: "要截图吗？",
    options: [
      { key: "y", label: "要" },
      { key: "n", label: "不要" },
    ],
  },
  {
    id: "m-5",
    group: "card-y",
    question: "合并方式？",
    options: [
      { key: "s", label: "squash" },
      { key: "m", label: "merge" },
    ],
  },
  {
    id: "m-6",
    question: "完成后通知谁？",
    options: [
      { key: "me", label: "只通知我" },
      { key: "all", label: "群里" },
    ],
  },
]

async function run(name: string, opts: { width: number; height: number; touch: boolean }) {
  const context = await browser.newContext({
    viewport: { width: opts.width, height: opts.height },
    hasTouch: opts.touch,
  })
  await context.addInitScript(recordAsks)
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  const check = (ok: boolean, what: string) => {
    step()
    if (!ok) failures.push(`${name}: ${what}`)
  }
  const shot = async (label: string) => {
    if (!shots) return
    await page
      .waitForFunction(() =>
        document
          .getAnimations()
          .every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY),
      )
      .catch(() => {})
    await page.screenshot({ path: `${shots}/${name}-${label}.png`, fullPage: true })
  }
  const press = (c: Locator, label: string) =>
    opts.touch
      ? c.getByRole("button", { name: label, exact: true }).tap()
      : c.getByRole("button", { name: label, exact: true }).click()
  try {
    await page.goto(`${origin}/demo.html?bots`)
    await page.addStyleTag({ content: "[data-demo-load]{display:none!important}" })
    await page.getByRole("button", { name: "Alfred" }).filter({ visible: true }).first().click()
    const c = card(page)
    await c.waitFor()

    check((await c.count()) === 1, `${await c.count()} ask cards above the composer, want 1`)
    check((await tabLabels(c)).join() === "1,2,3,4,5", `tabs ${(await tabLabels(c)).join()}, want 1…5`)

    await setGates(page, zh2)
    await stepCount(page, 2)
    await field(page).fill("草稿不能丢")
    await shot("zh2-before")
    const tabsBox = await c.locator("[role=tablist]").boundingBox()
    const cardBox = await c.boundingBox()
    check(!!tabsBox && !!cardBox && tabsBox.width <= cardBox.width, "the tabs run past the card")
    await press(c, "湖边骑行")
    await acked(page, 1)
    await onStep(page, zh2[1].question)
    check((await tabLabels(c)).join() === "✓ 1,2", `after answering 1 the tabs read ${(await tabLabels(c)).join()}`)
    await shot("zh2-answering")
    await tabs(c).first().click()
    await onStep(page, zh2[0].question)
    check((await answeredLine(c)) === "Answered: 湖边骑行", `answered 1 reads ${await answeredLine(c)}`)
    check((await c.locator("button:not([role=tab], [data-ask-skip])").count()) === 0, "an answered step still draws its choices")
    await shot("zh2-review")
    await tabs(c).nth(1).click()
    await press(c, "先只改看得到的几家")
    await c.waitFor({ state: "detached" })
    await shot("zh2-folded")
    check((await field(page).inputValue()) === "草稿不能丢", "the draft changed while answering")
    const zhSent = (await asks(page)).map((a) => `${a.gateId}=${a.option}:${a.ok}`).join()
    check(zhSent === "z-1=a:true,z-2=b:true", `answers sent ${zhSent}`)

    await setGates(page, mixed6)
    await stepCount(page, 6)
    check((await tabLabels(c)).join() === "1,2,3,4,5,6", `a new batch reads ${(await tabLabels(c)).join()}`)
    check((await picked(c)) === "1", `a new batch opens on ${await picked(c)}`)
    check((await rowsOf(c)) === 1, `six tabs take ${await rowsOf(c)} rows`)
    await shot("mixed6-before")

    await setGates(page, [
      {
        id: "d-1",
        question: "第一题",
        options: [
          { key: "a", label: "好" },
          { key: "b", label: "不好" },
        ],
      },
      {
        id: "d-2",
        question: "第二题",
        options: [
          { key: "a", label: "好" },
          { key: "b", label: "不好" },
        ],
      },
      ...mixed6.slice(2),
    ])
    await onStep(page, "第一题")
    const before = (await asks(page)).length
    const box = await c.getByRole("button", { name: "好", exact: true }).boundingBox()
    if (!box) throw new Error("no option to press")
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    if (opts.touch) {
      await page.touchscreen.tap(x, y)
      await page.touchscreen.tap(x, y)
      await onStep(page, "第二题")
    } else {
      await page.mouse.move(x, y)
      await page.mouse.down({ clickCount: 1 })
      await page.mouse.up({ clickCount: 1 })
      await onStep(page, "第二题")
      await page.mouse.down({ clickCount: 2 })
      await page.mouse.up({ clickCount: 2 })
    }
    await acked(page, before + 1)
    await press(c, "不好")
    await acked(page, before + 2)
    await onStep(page, "发布说明用哪种语气？")
    await tabs(c).nth(3).click()
    await onStep(page, "要截图吗？")
    await press(c, "要")
    await acked(page, before + 3)
    await onStep(page, "合并方式？")
    await c.getByRole("button", { name: "squash" }).focus()
    await page.keyboard.press("Enter")
    await acked(page, before + 4)
    await onStep(page, "完成后通知谁？")

    await tabs(c).nth(2).click()
    await onStep(page, "发布说明用哪种语气？")
    const lb = await c.getByRole("button", { name: /工程师口吻/ }).boundingBox()
    const longBox = await c.boundingBox()
    check(!!lb && !!longBox && lb.x + lb.width <= longBox.x + longBox.width, "a long option runs past the card")
    await load(page, "hold")
    await press(c, "大白话")
    await page.waitForFunction((n) => (Reflect.get(window, "__asks") as unknown[]).length === n, before + 5)
    check(
      await c.getByRole("button", { name: "大白话" }).isDisabled(),
      "the options stay pressable while the answer is out",
    )
    await shot("mixed6-waiting")
    await setGates(page, [mixed6[2], { id: "m-7", question: "新来的一题", options: [{ key: "ok", label: "收到" }] }])
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-tp-part="transcript"] [data-tp-part="gate-ask"] [role=tab]')].some((t) => t.textContent === "6"),
    )
    check((await tabLabels(c)).join() === "✓ 1,✓ 2,3,✓ 4,✓ 5,6", `while out the tabs read ${(await tabLabels(c)).join()}`)
    check((await question(c)) === "发布说明用哪种语气？", "the step being answered moved while its answer was out")
    await load(page, "fail")
    await acked(page, before + 5)
    await page.waitForFunction(
      () => !document.querySelector('[data-tp-part="transcript"] [data-tp-part="gate-ask"] button:disabled'),
    )
    check((await tabLabels(c)).join() === "✓ 1,✓ 2,3,✓ 4,✓ 5,6", `after a failed answer the tabs read ${(await tabLabels(c)).join()}`)
    await shot("mixed6-failed")
    await load(page, "live")
    await press(c, "大白话")
    await acked(page, before + 6)
    await onStep(page, "新来的一题")
    await shot("mixed6-answering")
    await press(c, "收到")
    await c.waitFor({ state: "detached" })
    await shot("mixed6-folded")
    const tally = (await asks(page))
      .slice(before)
      .map((a) => `${a.gateId}=${a.option}:${a.ok}`)
      .join()
    check(
      tally === "d-1=a:true,d-2=b:true,m-4=y:true,m-5=s:true,m-3=a:false,m-3=a:true,m-7=ok:true",
      `answers sent ${tally}`,
    )

    const refused = page.locator("[data-pill-toast]").filter({ hasText: "the demo bridge refused this read" })
    if (await refused.count()) {
      await refused.click()
      await refused.waitFor({ state: "detached" })
    }
    const six: Gate[] = Array.from({ length: 6 }, (_, i) => ({
      id: `s-${i + 1}`,
      question: `第 ${i + 1} 问`,
      options: [
        { key: "a", label: "甲" },
        { key: "b", label: "乙" },
      ],
    }))
    await setGates(page, six)
    await onStep(page, "第 1 问")
    check((await picked(c)) === "1", `the next batch opens on ${await picked(c)}`)
    for (let i = 1; i <= 5; i++) {
      await press(c, i % 2 ? "甲" : "乙")
      await onStep(page, `第 ${i + 1} 问`)
    }
    check((await tabLabels(c)).join() === "✓ 1,✓ 2,✓ 3,✓ 4,✓ 5,6", `five answered read ${(await tabLabels(c)).join()}`)
    check((await rowsOf(c)) === 1, `five ticked tabs take ${await rowsOf(c)} rows`)
    await shot("six-five-answered")
    await tabs(c).nth(1).click()
    await onStep(page, "第 2 问")
    check((await answeredLine(c)) === "Answered: 乙", `a ticked step reads ${await answeredLine(c)}`)
    check((await c.locator("button:not([role=tab], [data-ask-skip])").count()) === 0, "a ticked step still draws its choices")
    await tabs(c).nth(5).click()
    await onStep(page, "第 6 问")
    await press(c, "甲")
    await c.waitFor({ state: "detached" })
    if (shots) writeFileSync(`${shots}/${name}-requests.json`, JSON.stringify(await asks(page), null, 2))

    const w = (id: string, q: string): Gate => ({ id, question: q, options: [{ key: "a", label: "甲" }, { key: "b", label: "乙" }] })
    await setGates(page, [w("w-1", "旧问"), w("w-2", "改过的问"), w("w-3", "另一问")])
    await onStep(page, "旧问")
    await setGates(page, [w("w-2", "改过的问"), w("w-3", "另一问")])
    await onStep(page, "改过的问")
    check((await tabLabels(c)).join() === "1,2", `withdrawing the step on screen leaves tabs ${(await tabLabels(c)).join()}`)
    await press(c, "甲")
    await onStep(page, "另一问")
    await tabs(c).first().click()
    await onStep(page, "改过的问")
    await shot("withdraw-review")
    await setGates(page, [w("w-4", "新来的")])
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-tp-part="transcript"] [data-tp-part="gate-ask"] [role=tab]')].some((t) => t.textContent === "2"),
    )
    check((await tabLabels(c)).join() === "✓ 1,2", `withdrawing a step off screen leaves tabs ${(await tabLabels(c)).join()}`)
    check((await question(c)) === "改过的问", "withdrawing another step moved the one being read")
    await setGates(page, [])
    await c.waitFor({ state: "detached" })
    await shot("withdraw-folded")
    const wTally = (await asks(page)).filter((a) => a.gateId.startsWith("w-")).map((a) => `${a.gateId}=${a.option}`).join()
    check(wTally === "w-2=a", `answers sent around withdrawals ${wTally}`)

    const many: Gate = {
      id: "l-1",
      question: "退款重试放在哪一层？",
      options: Array.from({ length: 7 }, (_, i) => ({
        key: `k${i + 1}`,
        label: i === 0 ? "放进队列 (Recommended)" : `方案 ${i + 1}`,
        detail: "失败后隔一分钟再试，最多五次，仍失败就转人工，并把原因写进退款记录里",
      })),
    }
    await setGates(page, [many])
    await onStep(page, many.question)
    await shot("many-options")
    const squeezed = await c.locator("[data-menu-option]").evaluateAll((rows) => rows.filter((row) => row.scrollHeight > row.clientHeight + 1).length)
    check(squeezed === 0, `${squeezed} options are lower than their text`)
    const area = await c.locator("[data-ask-options]").evaluate((el) => {
      const box = el.getBoundingClientRect()
      const rows = [...el.children].map((row) => row.getBoundingClientRect())
      return {
        height: box.height,
        scrolls: el.scrollHeight > el.clientHeight + 1,
        fades: Number.parseFloat(getComputedStyle(el).getPropertyValue("--below")) > 1 && getComputedStyle(el).maskImage !== "none",
        whole: [...el.querySelectorAll("button > span:nth-child(2) > span:last-child")].every(
          (part) => getComputedStyle(part).textOverflow !== "ellipsis" && part.scrollHeight <= part.clientHeight + 1,
        ),
        half: rows.some((row) => Math.abs((box.bottom - row.top) / row.height - 0.5) < 0.1),
        lowest: Math.min(...rows.map((row) => row.height)),
      }
    })
    if (opts.touch) {
      check(area.height <= opts.height * 0.4 + 1, `the options take ${area.height}px of a ${opts.height}px phone`)
      check(area.scrolls && area.fades && area.half, "the list does not end in a fading half row, so nothing says it scrolls")
      check(area.lowest >= 44, `an option is ${area.lowest}px tall, want 44`)
    } else check(!area.scrolls, "the options scroll on a desktop")
    check(area.whole, "an option's description is cut short")
    if (opts.touch) {
      const end = await c.locator("[data-ask-options]").evaluate(async (el) => {
        el.scrollTo(0, el.scrollHeight)
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        return Number.parseFloat(getComputedStyle(el).getPropertyValue("--below"))
      })
      check(end <= 1, `the end of the list still fades, ${end}px`)
      await shot("many-options-end")
    }
    await load(page, "hold")
    const last = c.getByRole("button", { name: "方案 7", exact: true })
    const tall = (await last.boundingBox())?.height
    await press(c, "方案 7")
    await c.getByText("Selected").waitFor()
    await shot("many-options-picked")
    check((await last.boundingBox())?.height === tall, "the pressed option changed height")
    await load(page, "live")
    await c.waitFor({ state: "detached" })
    check((await asks(page)).at(-1)?.option === "k7", "the last option was not the one sent")

    await setGates(page, [{ id: "y-1", question: "Alfred 的题", options: [{ key: "a", label: "嗯" }] }])
    await c.waitFor()
    if (opts.touch)
      await page.getByRole("button", { name: "Sessions", exact: true }).filter({ visible: true }).first().click()
    await page.getByRole("button", { name: "Yuzu" }).filter({ visible: true }).first().click()
    await page.getByText("Yuzu", { exact: true }).filter({ visible: true }).first().waitFor()
    await field(page).waitFor()
    await card(page)
      .waitFor({ state: "detached" })
      .catch(() => check(false, "Yuzu's composer shows another bot's ask"))
  } catch (err) {
    const at = err instanceof Error ? (err.stack ?? "").split("\n").find((l) => l.includes("web-bot-asks.ts")) : ""
    failures.push(`${name}: ${err instanceof Error ? err.message.split("\n")[0] : String(err)} ${at?.trim() ?? ""}`)
    await shot("failed").catch(() => {})
  }
  await context.close()
}

await run("desktop", { width: 1440, height: 900, touch: false })
await run("phone", { width: 390, height: 844, touch: true })
await browser.close()
site.close()
if (failures.length) {
  console.error(failures.join("\n"))
  process.exit(1)
}
console.log("bot asks: one stepped card per bot chat at 1440 and 390")

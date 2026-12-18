import { resolve } from "node:path"
import { chromium } from "@playwright/test"

const WEB = resolve(import.meta.dirname, "../../rove-web")
const server = Bun.spawn(["bunx", "vite", "dev", "--port", "5534", "--strictPort"], { cwd: WEB, stdout: "pipe", stderr: "ignore" })
let origin = ""
let seen = ""
for await (const chunk of server.stdout) {
  seen += new TextDecoder().decode(chunk).replace(/\x1b\[[0-9;]*m/g, "")
  origin = /Local:\s+(http:\/\/\S+?)\/?\s/.exec(seen)?.[1] ?? ""
  if (origin) break
}
if (!origin) throw new Error(`vite did not start:\n${seen}`)

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(10_000)
  await page.goto(`${origin}/demo.html?bots`)
  const row = (id: string) => page.locator(`[data-rail-body] [data-row='${id}']`)
  await row("B-MOMO").waitFor()
  const state = () =>
    page.evaluate(() => ({
      lifted: [...document.querySelectorAll("[data-rail-body] [data-lifted]")].map((e) => e.getAttribute("data-row")),
      dim: document.querySelector("[data-rail-body]")?.className.includes("opacity-45") ?? false,
      order: [...document.querySelectorAll("[data-rail-body] [data-row^='B-']")]
        .map((e) => [e.getAttribute("data-row"), Math.round(e.getBoundingClientRect().top)] as const)
        .sort((a, b) => a[1] - b[1])
        .map((e) => e[0])
        .filter((id) => !id?.startsWith("B-W")),
    }))
  const lift = async (id: string) => {
    const box = await row(id).boundingBox()
    if (!box) throw new Error(`no ${id}`)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    for (let i = 1; i <= 5; i++) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - i * 4)
  }
  const over = async (id: string) => {
    const box = await row(id).boundingBox()
    if (!box) throw new Error(`no ${id}`)
    for (let i = 0; i <= 6; i++) await page.mouse.move(box.x + box.width / 2, box.y + 4 + i)
    if ((await state()).lifted.length === 0) throw new Error(`the drag over ${id} never started`)
  }
  const demo = (code: string) => page.evaluate(code)
  const failures: string[] = []
  const check = async (name: string, want: { order?: string[] }) => {
    const got = await state()
    if (got.lifted.length > 0 || got.dim) failures.push(`${name}: still lifted ${JSON.stringify(got)}`)
    if (want.order && got.order.join() !== want.order.join())
      failures.push(`${name}: order ${got.order.join()} (want ${want.order.join()})`)
  }
  const home = ["B-ALFRED", "B-MOMO"]
  const moved = ["B-MOMO", "B-ALFRED"]
  await check("start", { order: home })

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
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await page.waitForTimeout(300)
  await check("escape", { order: home })

  await lift("B-MOMO")
  await page.mouse.move(900, 400, { steps: 5 })
  await page.mouse.up()
  await page.waitForTimeout(300)
  await check("let go outside", { order: home })

  const sub = (await demo(`__roveDemo.answer("tasks.subscribe")`)) as { tasks: { id: string }[] }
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

  if (failures.length > 0) throw new Error(`rail drag left rows up:\n${failures.join("\n")}`)
  console.log("rail drag ok")
} finally {
  await browser.close()
  server.kill()
}

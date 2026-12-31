// The set-up shots, filmed in the app's own window on a Mac that never had an agent: bun setup.ts <take> <clip>...
// 04 the first page and the list of agents · 05 installing Claude · 06 Apple's developer tools: the dialog is Apple's, so the picture of this clip is a
// recording of the screen and the camera only keeps the times and places · 07 connecting · 08 signed in (simulated: an invented account, no token, nobody signs in)
// This computer gives about fifteen frames a second, so what the page animates is filmed four times slower and played four times faster.
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { openCamera } from "./camera.ts"

const [take = "g1", ...clips] = process.argv.slice(2)
const out = process.env.OUT ?? "takes"
const cam = await openCamera({ cdp: process.env.CDP ?? "http://127.0.0.1:9333", out, take })
const { page } = cam
const WHOLE = [0, 0, 1280], ROWS = [455, 300, 640], SLOW = Number(process.env.SLOW ?? 4)
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).first()
const rows = page.locator("[data-check]")
const dialog = page.locator("dialog[open], [role=dialog]").last()
const said = async () => ((await rows.allInnerTexts()) as string[]).map((text) => text.replace(/\s+/g, " ")).join(" | ")
const markRows = async () => { for (let i = 0; i < (await rows.count()); i++) await cam.mark(`row${i + 1}`, rows.nth(i)) }
const has = (clip: string) => clips.includes(clip)

if (has("04")) await cam.shot("04", WHOLE, async () => {
  await page.reload()
  await cam.until("rows", async () => (await rows.count()) >= 3)
  await markRows()
  await cam.mark("start", button("开始第一个会话")); await cam.mark("setUp", button("设置 agent")); await cam.mark("tools", button("安装 Apple 开发者工具"))
  await cam.beat(1200)
  console.log("first page:", await said())
  await cam.plate("first")
  await cam.lens(ROWS)
  await cam.slow(SLOW)
  await cam.beat(500)
  await cam.move(button("设置 agent"))
  await cam.beat(450)
  await cam.event("over")
  await cam.lens(WHOLE)
  await cam.click(button("设置 agent"), { mark: "setUp" })
  await cam.until("settings", { visible: button(/^安装 Claude/) })
  await cam.mark("dialog", dialog); await cam.mark("install", button(/^安装 Claude/)); await cam.mark("close", button(/^关闭/))
  await cam.mark("engine", button(/^安装 Claude/).locator("xpath=ancestor::*[4]"))
  await cam.beat(1000)
  await cam.slow(1)
  await cam.plate("settings")
})

if (has("05")) await cam.shot("05", null, async () => {
  const box = (await button(/^安装 Claude/).locator("xpath=ancestor::*[4]").boundingBox())!
  await cam.lens([clamp(box.x + box.width / 2 - 320, 0, 640), clamp(box.y + box.height / 2 - 150, 0, 360), 640])
  await cam.mark("install", button(/^安装 Claude/)); await cam.mark("engine", button(/^安装 Claude/).locator("xpath=ancestor::*[4]"))
  await cam.slow(SLOW)
  await cam.beat(400)
  await cam.click(button(/^安装 Claude/), { mark: "install" })
  await cam.beat(350)
  await cam.move({ x: box.x + box.width * 0.6, y: box.y + box.height + 70 })
  await cam.slow(1)
  await cam.until("installed", async () => /需要登录/.test(await dialog.innerText()), { timeout: 240 })
  await cam.beat(1200)
  await cam.plate("installed")
  await cam.lens(WHOLE)
  await cam.slow(SLOW)
  await cam.click(button(/^关闭/), { mark: "close" })
  await cam.until("closed", async () => !(await dialog.isVisible()))
  await markRows()
  await cam.beat(900)
  await cam.slow(1)
  console.log("first page:", await said())
  await cam.plate("after")
})

if (has("06")) {
  await cam.rest()
  const sys = (script: string) => Bun.spawnSync(["osascript", "-e", `tell application "System Events" to ${script}`]).stdout.toString().trim()
  const [wx, wy] = sys(`tell process "Rove" to get position of window 1`).split(", ").map(Number) as [number, number]
  const APPLE = "Install Command Line Developer Tools"
  const apple = (what: string) => sys(`tell process "${APPLE}" to ${what}`)
  // a part of Apple's dialog as the camera's marks want it: in the places of the page
  const part = (what: string, name: string) => {
    const box = async () => { const n = apple(`get {position of ${what}, size of ${what}}`).split(", ").map(Number); return n.length === 4 && n.every(Number.isFinite) ? { x: n[0]! - wx, y: n[1]! - wy, width: n[2]!, height: n[3]! } : null }
    const one = { first: () => one, isVisible: async () => (await box()) !== null, boundingBox: box, textContent: async () => name }
    return one
  }
  const press = (name: string) => cam.click(part(`button "${name}" of window 1`, name), { mark: `apple-${name}`, act: () => apple(`click button "${name}" of window 1`) })
  const screen = async (name: string) => { await cam.event(`screen-${name}`); Bun.spawnSync(["screencapture", "-x", `${out}/${take}/06/screen-${name}.png`]) }
  const buttons = () => apple("get name of every button of window 1")
  await cam.shot("06", null, async () => {
    console.log("window at", wx, wy, "page", JSON.stringify(await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio])))
    await markRows(); await cam.mark("tools", button("安装 Apple 开发者工具"))
    await cam.beat(900)
    await screen("before")
    await cam.click(button("安装 Apple 开发者工具"), { mark: "tools" })
    await cam.until("dialogUp", async () => /安装/.test(buttons()), { timeout: 60 })
    await cam.mark("apple", part("window 1", "dialog")); await cam.mark("apple-安装", part(`button "安装" of window 1`, "安装"))
    await cam.beat(1300)
    await screen("asks")
    await press("安装")
    await cam.until("licence", async () => /同意/.test(buttons()), { timeout: 60 })
    await cam.mark("apple-同意", part(`button "同意" of window 1`, "同意"))
    await cam.beat(1300)
    await screen("licence")
    await press("同意")
    // downloading and installing: every change of the dialog's words is an event with a picture of the screen
    let last = "", n = 0
    await cam.until("finished", async () => {
      if (/跳过/.test(sys(`tell process "FontRegistryUIAgent" to get name of every button of window 1`))) { sys(`tell process "FontRegistryUIAgent" to click button "跳过" of window 1`); await cam.event(`fontPrompt${n}`) }
      const info = apple("get {name of every button of window 1, value of every static text of window 1}")
      const key = info.replace(/[0-9][0-9.]*/g, "").slice(0, 60)
      if (key !== last) { last = key; n++; console.log(`${n}: ${info.slice(0, 160)}`); await screen(`step${n}`) }
      return /完成/.test(info)
    }, { timeout: 900 })
    await cam.mark("apple-完成", part(`button "完成" of window 1`, "完成"))
    await cam.beat(1300)
    await screen("finished")
    await press("完成")
    await cam.until("gitThere", async () => !/git/.test(await said()), { timeout: 60 })
    await markRows()
    await cam.beat(1500)
    console.log("first page:", await said())
    await screen("after")
  })
}

if (has("07")) await cam.shot("07", ROWS, async () => {
  await cam.until("gitThere", async () => !/git/.test(await said()), { timeout: 60 })
  await markRows(); await cam.mark("connect", button("接入"))
  await cam.beat(700)
  console.log("first page:", await said())
  await cam.plate("before")
  await cam.slow(SLOW)
  await cam.click(button("接入"), { mark: "connect" })
  await cam.beat(300)
  await cam.slow(1)
  await cam.move({ x: 1040, y: 610 })
  await cam.until("connected", async () => /已接入/.test(await said()), { timeout: 90 })
  await markRows()
  await cam.beat(1200)
  console.log("first page:", await said())
  await cam.plate("connected")
})

if (has("08")) await cam.shot("08", ROWS, async () => {
  await markRows(); await cam.mark("start", button("开始第一个会话"))
  await cam.beat(600)
  const file = `${process.env.HOME}/.claude.json`
  const had = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}
  writeFileSync(file, JSON.stringify({ ...had, oauthAccount: { emailAddress: "lin@example.com", displayName: "Lin" } }, null, 2))
  await cam.event("wrote")
  await cam.until("signedIn", async () => /已登录/.test(await said()), { timeout: 90 })
  await markRows()
  await cam.beat(900)
  console.log("first page:", await said())
  await cam.plate("ready")
  await cam.slow(SLOW)
  await cam.move(button("开始第一个会话"))
  await cam.beat(700)
  await cam.slow(1)
})

await cam.close()
process.exit(0)

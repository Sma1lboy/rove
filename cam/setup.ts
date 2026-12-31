// The set-up shots, filmed in the app's own window on a Mac that never had an agent: bun setup.ts <take> <clip>...
// 04 the first page and the list of agents · 05 installing Claude · 06 pressing the button for Apple's tools (the dialog itself is Apple's and is filmed off the screen)
// 07 connecting · 08 signed in (simulated: an invented account, no token, nobody signs in)
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { openCamera } from "./camera.ts"

const [take = "g1", ...clips] = process.argv.slice(2)
const cam = await openCamera({ cdp: process.env.CDP ?? "http://127.0.0.1:9333", out: process.env.OUT ?? "takes", take })
const { page } = cam
const WHOLE = [0, 0, 1280], ROWS = [455, 300, 640]
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).first()
const rows = page.locator("[data-check]")
const dialog = page.locator("dialog[open], [role=dialog]").last()
const said = async () => ((await rows.allInnerTexts()) as string[]).map((text, i) => text.replace(/\s+/g, " ")).join(" | ")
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
  await cam.beat(600)
  await cam.move(button("设置 agent"))
  await cam.beat(500)
  await cam.event("over")
  await cam.lens(WHOLE)
  await cam.click(button("设置 agent"), { mark: "setUp" })
  await cam.until("settings", { visible: button(/^安装 Claude/) })
  await cam.mark("dialog", dialog); await cam.mark("install", button(/^安装 Claude/)); await cam.mark("close", button(/^关闭/))
  await cam.mark("engine", button(/^安装 Claude/).locator("xpath=ancestor::*[4]"))
  await cam.beat(1000)
  await cam.plate("settings")
})

if (has("05")) await cam.shot("05", null, async () => {
  const box = (await button(/^安装 Claude/).locator("xpath=ancestor::*[4]").boundingBox())!
  console.log("engine row", JSON.stringify(box))
  const lens = [clamp(box.x + box.width / 2 - 320, 0, 640), clamp(box.y + box.height / 2 - 150, 0, 360), 640]
  await cam.lens(lens)
  await cam.mark("install", button(/^安装 Claude/)); await cam.mark("engine", button(/^安装 Claude/).locator("xpath=ancestor::*[4]"))
  await cam.beat(500)
  await cam.click(button(/^安装 Claude/), { mark: "install" })
  await cam.beat(350)
  await cam.move({ x: box.x + box.width * 0.6, y: box.y + box.height + 70 })
  cam.watch("says", async () => /Installing|正在|安装中/.test(await dialog.innerText()))
  await cam.until("installed", async () => /需要登录/.test(await dialog.innerText()), { timeout: 240 })
  await cam.beat(1200)
  console.log("after install:", (await dialog.innerText()).replace(/\s+/g, " ").slice(0, 300))
  await cam.plate("installed")
  await cam.lens(WHOLE)
  await cam.click(button(/^关闭/), { mark: "close" })
  await cam.until("closed", async () => !(await dialog.isVisible()))
  await markRows()
  await cam.beat(900)
  console.log("first page:", await said())
  await cam.plate("after")
})

if (has("06")) await cam.shot("06", ROWS, async () => {
  await markRows(); await cam.mark("tools", button("安装 Apple 开发者工具"))
  await cam.beat(500)
  await cam.click(button("安装 Apple 开发者工具"), { mark: "tools" })
  await cam.beat(1500)
  console.log("first page:", await said())
  await cam.plate("asked")
})

if (has("07")) await cam.shot("07", ROWS, async () => {
  await cam.until("gitThere", async () => !/git/.test(await said()), { timeout: 60 })
  await markRows(); await cam.mark("connect", button("接入"))
  await cam.beat(700)
  console.log("first page:", await said())
  await cam.plate("before")
  await cam.click(button("接入"), { mark: "connect" })
  await cam.beat(300)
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
  await cam.move(button("开始第一个会话"))
  await cam.beat(700)
})

await cam.close()
process.exit(0)

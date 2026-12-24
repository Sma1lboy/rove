import { loadavg } from "node:os"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { type Chat, seedChat } from "./cross/chat.ts"
import { ENGINE, conflict, hand, has, long, panel, words } from "./cross/page.ts"
import { PHONE, check, shoot, until, visit, walk } from "./docs/stand.ts"
import { phoneBack } from "./phone-back.ts"

let chat: Chat
const { files, menu, mode, quick, typeEnd } = hand(true)
const timed = async (ms: number, act: () => Promise<unknown>) => {
  const from = Date.now()
  const got = await Promise.race([act().then(() => "ok", (e) => `error ${String(e).split("\n")[0]}`), Bun.sleep(ms).then(() => "no answer")])
  return { got, ms: Date.now() - from }
}
const frames = (page: Page) => page.evaluate(() => new Promise<number>((done) => { let n = 0; const end = performance.now() + 500; const tick = () => { n++; performance.now() < end ? requestAnimationFrame(tick) : done(n) }; requestAnimationFrame(tick) }))
const watch = async (page: Page, where: string, seconds: number) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await Bun.sleep(1500)) {
    let n = -1
    const answers = await timed(5000, () => page.evaluate(() => document.title))
    const drawn = await timed(5000, async () => { n = await frames(page) })
    const picture = await timed(20_000, () => page.screenshot({ timeout: 19_000 }))
    console.log(JSON.stringify({ where, load: loadavg()[0]?.toFixed(1), answers, drawn, frames: n, picture }))
    if (picture.got !== "ok") return false
  }
  return true
}
const go = (n: number) => async (context: BrowserContext) => {
  const say = (what: string, ok: boolean, detail: unknown = "") => check(`${ENGINE} lab ${n}: ${what}`, ok, detail)
  const name = `lab${n}.ts`
  await writeFile(join(chat.dir, name), long("alpha"))
  const page = await visit(context, chat.task, true)
  await quick(page, name)
  await panel(page).getByText("v1 = 1").first().waitFor()
  await mode(page, "Edit")
  await has(page, "v1 = 1")
  await typeEnd(page, "\nMINE")
  await writeFile(join(chat.dir, name), `// agent\n${long("alpha")}`)
  say("unsaved text and its question", (await has(page, "MINE")) && (await until(async () => (await conflict(page).count()) === 1)))
  const onFile = await watch(page, "file", 20)
  await menu(page, "Terminal")
  await page.locator("[data-nav='view']").filter({ visible: true }).waitFor()
  const onTerminal = await watch(page, "terminal", 60)
  say("pictures work on the file", onFile)
  say("pictures work on the terminal", onTerminal)
  const pressed = await timed(20_000, async () => { await phoneBack(page); await page.locator(`[data-row='${chat.task}']`).filter({ visible: true }).waitFor() })
  say("Back goes to the list", pressed.got === "ok", pressed)
  await page.locator(`[data-row='${chat.task}']`).filter({ visible: true }).first().click()
  await files(page)
  await quick(page, name)
  say("the unsaved text is there", await has(page, "MINE"), (await words(page)).slice(-40))
  say("and the agent's file is untouched", (await readFile(join(chat.dir, name), "utf8")).startsWith("// agent"))
  await shoot(page, `${ENGINE}-lab-${n}`).catch((e) => say("the last picture", false, String(e).split("\n")[0]))
  await context.close()
}
await walk([1, 2, 3].map((n) => [`lab${n}`, PHONE, go(n)] as const), {
  prepare: async () => {
    chat = await seedChat("Where the files are", (dir) => `Read ${dir}`)
  },
})

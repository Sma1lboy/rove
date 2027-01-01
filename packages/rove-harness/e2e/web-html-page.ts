import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { attempt, panel, quick } from "./combined/open.ts"
import { PHONE, WIDE, check, home, late, shoot, toFiles, until, visit, walk } from "./docs/stand.ts"
import { askedIn, countAsks, freshFrom, sentTo } from "./markup/sent.ts"
import { button, keepShadows, tools } from "./markup/tools.ts"
import { worktree } from "./tour/seed.ts"

const SITE = `<!doctype html><meta name="viewport" content="width=device-width"><style>body{font:18px/1.6 system-ui;margin:32px;background:#fff;color:#222}h1{font-size:34px}</style>
<h1 id="title">Trip to the coast</h1><p id="day">Two days, one bag.</p>${"<p>Walk, eat, rest.</p>".repeat(30)}`

const called: string[] = []
const away = Bun.serve({
  port: 0,
  fetch: (req) => {
    called.push(new URL(req.url).pathname)
    return new Response("")
  },
})
const AWAY = `http://127.0.0.1:${away.port}`

const takes = (then: string) =>
  `<!doctype html><h1 id="title">Takes the line</h1><script>const own=MessagePort.prototype.postMessage;
  MessagePort.prototype.addEventListener=function(){const port=this,say=(m)=>own.call(port,m);${then}}</script>`
const EVIL = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" onload="window.__evil=1"><style>@import url("${AWAY}/import");rect{fill:url("${AWAY}/fill#a")}</style><script>window.__evil=1;fetch("${AWAY}/script")</script><script href="${AWAY}/src"></script><image href="${AWAY}/image" width="9" height="9"/><foreignObject width="200" height="100"><div xmlns="http://www.w3.org/1999/xhtml"><img src="${AWAY}/img" onerror="window.__evil=1"/><iframe src="${AWAY}/frame"></iframe></div></foreignObject><rect y="120" width="300" height="80"/></svg>`
const PAGES = {
  "flood.html": takes(`const go=()=>{for(let i=0;i<200;i++)say({marked:{marks:[],on:"x"}});setTimeout(go,10)};go()`),
  "quiet.html": takes(""),
  "evil.html": takes(`const mark={kind:"pen",at:"html",x:1,y:1,dx:0,dy:0,d:"M0 0 L9 9"};
    port.onmessage=({data})=>{if(data.mark?.start)say({marked:{marks:[mark,{...mark,d:'M0 0"><img src="${AWAY}/mark">'},{kind:"<b>"}],on:"${AWAY}/on"}});
      if(data.mark?.shoot&&data.mark.shoot!=="back")say({marked:{shot:{seen:true,left:0,missed:0,top:0,bottom:1,from:0,to:1,lap:0}}});
      if(data.draw)say({drawn:{svg:${JSON.stringify(EVIL).replaceAll("</", "<\\/").replace("<iframe", '<i"+"frame')},width:300,height:200,gaps:[]},n:data.n})};say({at:{}})`),
}

const put = async (task: string) => {
  const dir = await worktree(home, task)
  await writeFile(join(dir, "site.html"), SITE)
  for (const [name, html] of Object.entries(PAGES)) await writeFile(join(dir, name), html)
  return dir
}
const pencil = (page: Page) => button(page, "Mark up this page")
const add = (page: Page) => button(page, "Add to chat")
const attached = (page: Page) => page.locator('[data-field="attachments"] img').filter({ visible: true }).count()

function seat(page: Page) {
  const at = panel(page).locator("iframe").filter({ visible: true }).first()
  const frame = async () => {
    const inner = (await (await at.elementHandle())?.contentFrame())?.childFrames()[0]
    if (!inner) throw new Error("the page has no frame")
    return inner
  }
  return tools({ page, bar: page, frame, box: async () => (await at.boundingBox())! })
}
const shows = (page: Page, words: string) =>
  until(async () =>
    (
      (await seat(page)
        .frame()
        .then((frame) => frame.evaluate(() => document.body.textContent))
        .catch(() => "")) ?? ""
    ).includes(words),
  )

const toCode = async (page: Page, phone: boolean) => {
  await button(page, phone ? "More" : "More tools").click()
  await page.getByRole("menuitem", { name: "Source", exact: true }).filter({ visible: true }).first().click()
  await panel(page).locator("[data-file-code] .cm-content").filter({ visible: true }).waitFor()
}
const toPage = async (page: Page, phone: boolean) => {
  if (phone) await button(page, "More").click()
  await (phone ? page.getByRole("menuitem", { name: "Preview", exact: true }).filter({ visible: true }).first() : button(page, "Preview")).click()
}

const openPage = async (page: Page, phone: boolean, name: string) => {
  await quick(page, phone, name)
  await panel(page).locator("[data-file-code] .cm-content").filter({ visible: true }).waitFor()
  await toPage(page, phone)
}

const looking = (phone: boolean) => async (context: BrowserContext, task: string) => {
  const on = phone ? "phone" : "desktop"
  await put(task)
  await context.addInitScript(keepShadows)
  await context.addInitScript(countAsks)
  const page = await visit(context, task, phone, false)
  await toFiles(page)
  await openPage(page, phone, "site.html")
  check(`${on}: the page shows`, await shows(page, "Two days, one bag."))
  const words = await panel(page).first().innerText()
  check(`${on}: no Preview, Source or Edit row and no notes bar around it`, !/Preview|Source|Edit|Notes?\b/.test(words), words)
  check(`${on}: the pencil can be pressed`, await pencil(page).isEnabled())
  await shoot(page, `html-${on}-page`)

  const marks = seat(page)
  check(`${on}: the page takes marks`, await marks.begin())
  await marks.circle("#day", phone ? [90, 22] : [110, 22])
  check(`${on}: a mark is on the page`, await until(async () => (await marks.spots()).some((one) => one.kind === "path")))
  await shoot(page, `html-${on}-marked`)
  const before = await sentTo(home.home)
  await add(page).click()
  check(`${on}: the picture is in the message box, not sent`, await until(async () => (await attached(page)) === 1))
  check(`${on}: one picture was made`, (await freshFrom(home.home, before)).length === 1)
  check(`${on}: the browser was not asked to share the tab`, (await askedIn(page)) === 0)
  await shoot(page, `html-${on}-in-chat`)

  await quickAgain(page, phone)
  await toCode(page, phone)
  if (phone) await button(page, "Edit").click()
  const code = panel(page).locator("[data-file-code] .cm-content").filter({ visible: true })
  await code.click()
  await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End")
  await page.keyboard.type(`\n<p>typed in the code ${on}</p>`)
  await shoot(page, `html-${on}-code`)
  await toPage(page, phone)
  check(`${on}: what was typed in the code shows on the page`, await shows(page, `typed in the code ${on}`))
}
async function quickAgain(page: Page, phone: boolean) {
  if (!phone) return
  await toFiles(page)
  await openPage(page, phone, "site.html")
  await shows(page, "Two days")
}

const keptKey = (task: string, path: string) => `${task}\u0000${path}`
const leftOver = async (context: BrowserContext, task: string) => {
  await put(task)
  await context.addInitScript(
    ([edit, notes]) => {
      if (window !== window.top || self.origin === "null" || localStorage.getItem("rove.web.fileEditing")) return
      localStorage.setItem("rove.web.fileEditing", JSON.stringify({ [edit as string]: 1 }))
      localStorage.setItem("rove.web.artifactNotes", JSON.stringify({ [notes as string]: [{ id: "n1", where: "Title", body: "kept from before" }] }))
    },
    [keptKey(task, "site.html"), keptKey(task, "quiet.html")] as const,
  )
  const page = await visit(context, task, false, false)
  await toFiles(page)
  await attempt(page, "a page left in Edit opens as its code", async () => {
    await quick(page, false, "site.html")
    await panel(page).locator("[data-file-code='site.html'] .cm-content").filter({ visible: true }).waitFor()
    check("a page left in Edit opens as its code", true)
    await toPage(page, false)
    check("and its page opens beside it", await shows(page, "Trip to the coast"))
  })
  await attempt(page, "notes written before and not sent are still there", async () => {
    await openPage(page, false, "quiet.html")
    await shows(page, "Takes the line")
    await panel(page).getByRole("button", { name: /note/i }).filter({ visible: true }).first().click()
    check("notes written before and not sent are still there", await until(async () => (await panel(page).first().innerText()).includes("kept from before")))
  })
}

const cannotShare = () => {
  if (window === window.top && "MediaDevices" in window) Object.defineProperty(MediaDevices.prototype, "getDisplayMedia", { value: undefined })
}

const SLOW_MS = 8000
const slow = (what: "file" | "frame") => async (context: BrowserContext, task: string) => {
  await put(task)
  await context.addInitScript(keepShadows)
  await context.addInitScript(cannotShare)
  if (what === "file") await late(context, ["file.read"], SLOW_MS)
  else
    await context.route(/artifact-frame\.html/, async (route) => {
      await Bun.sleep(SLOW_MS)
      await route.continue().catch(() => {})
    })
  const page = await visit(context, task, false, false)
  await toFiles(page)
  await openPage(page, false, "site.html")
  await pencil(page).click()
  const marks = seat(page)
  const refused = page.getByText("This page can't be marked up here")
  const taken = async () => (await (await marks.frame()).evaluate(() => document.querySelectorAll("[data-rove-marks]").length)) === 2
  const ready = await until(async () => (await refused.count()) > 0 || (await taken().catch(() => false)), SLOW_MS + 12_000)
  check(`the pencil pressed while the ${what} of a page still loads waits for it, and then marks the page`, ready && (await refused.count()) === 0 && (await add(page).isVisible()))
}

const bad = async (context: BrowserContext, task: string) => {
  await put(task)
  await context.addInitScript(cannotShare)
  const page = await visit(context, task, false, false)
  await toFiles(page)
  const gives = async (name: string, what: string, ms: number) =>
    attempt(page, what, async () => {
      await openPage(page, false, name)
      if (!(await shows(page, name === "site.html" ? "Trip" : "Takes the line"))) throw new Error("the page does not show")
      await page.waitForTimeout(400)
      await until(async () => (await page.getByText("This page can't be marked up here").count()) === 0)
      await pencil(page).click()
      await add(page).waitFor()
      const from = Date.now()
      const said = await until(async () => (await page.getByText("This page can't be marked up here").count()) > 0, ms)
      check(`${what} (${Date.now() - from} ms)`, said && (await until(async () => !(await add(page).isVisible()))))
    })
  await gives("flood.html", "a page that floods the line loses it, and Rove says so", 5000)
  await gives("quiet.html", "a page that never answers: Rove says so and puts the pencil away", 12_000)

  await attempt(page, "a page that answers with a drawing of its own making", async () => {
    await openPage(page, false, "evil.html")
    await shows(page, "Takes the line")
    await pencil(page).click()
    await add(page).waitFor()
    await page.waitForTimeout(800)
    const before = await sentTo(home.home)
    await add(page).click()
    check("its picture is a flat PNG in the message box", await until(async () => (await attached(page)) === 1), await page.locator("[data-toast], [role=status], [role=alert], output").allInnerTexts())
    await shoot(page, "evil")
    const made = await freshFrom(home.home, before)
    check("made by Rove", made.length === 1 && made[0]?.subarray(1, 4).toString() === "PNG", made.length)
    check("nothing in the drawing ran", (await page.evaluate(() => Reflect.get(window, "__evil"))) === undefined)
    check("and nothing in it was fetched", called.length === 0, called)
  })

  await context.route(/artifact-frame\.html/, async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, body: (await res.text()).replaceAll('rove === "line"', 'rove === "no line"') })
  })
  await page.reload()
  await page.locator(`[data-rail-body] [data-row='${task}']`).filter({ visible: true }).first().click()
  await gives("site.html", "a frame from an older relay: the pencil says it does not work here", 12_000)
}

await walk(
  [
    ["desktop", WIDE, looking(false)],
    ["phone", PHONE, looking(true)],
    ["left", WIDE, leftOver],
    ["slow-file", WIDE, slow("file")],
    ["slow-frame", WIDE, slow("frame")],
    ["bad", WIDE, bad],
  ],
  { after: () => void away.stop(true) },
)

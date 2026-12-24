import type { Page } from "@playwright/test"
import { chmod, mkdir, rename, rm, stat, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cutNotes } from "./note-fit.ts"
import { type Edge, PHONE, WIDE, bytes, holds, openEditor, until, utf8 } from "./edge-page.ts"

export type Scene = readonly [name: string, run: (edge: Edge, file: (name: string, text: string) => Promise<string>) => Promise<void>]

const SHOTS = process.env.ROVE_FILES_SHOTS
const notSaved = /isn't saved|Not saved|read-only/i

async function closeUnsaved({ browser, at, check }: Edge, file: (name: string, text: string) => Promise<string>, phone: boolean): Promise<void> {
  const where = phone ? " on a phone" : ""
  const path = await file(phone ? "offline-close-phone.txt" : "offline-close.txt", "one")
  const context = await browser.newContext(phone ? PHONE : WIDE)
  const { page, type, cut } = await openEditor(context, at, path)
  await cut(true)
  await type(" two")
  if (phone) {
    await page.getByRole("button", { name: "More", exact: true }).filter({ visible: true }).first().click()
    await page.getByRole("menuitem", { name: /^Close/ }).first().click()
  } else await page.locator("section[data-kind='browser']").getByRole("button", { name: /^Close/ }).first().click()
  const said = page.getByText(notSaved).filter({ visible: true }).first()
  check(`closing a file that could not be saved says so${where}`, await until(() => said.isVisible(), 5_000))
  if (SHOTS) {
    await Bun.sleep(900)
    await page.screenshot({ path: join(SHOTS, `closed-unsaved-${phone ? 390 : 1440}.png`) })
  }
  await cut(false)
  await page.evaluate(() => localStorage.removeItem("rove.web.panels"))
  await page.close()
  const again = await openEditor(context, at, path)
  check(`and its text is there when the file is opened again${where}`, await again.shows("one two"), await again.text())
}

export const LEAVING: readonly Scene[] = [
  ["close the tab right after typing", async ({ browser, at, check }, file) => {
    const path = await file("close-tab.txt", "one")
    const { page, type } = await openEditor(await browser.newContext(WIDE), at, path)
    await type(" two")
    await page.locator("[role=tab]").filter({ hasText: "close-tab.txt" }).first().hover()
    await page.locator("section[data-kind='browser']").getByRole("button", { name: /^Close/ }).first().click()
    check("closing the tab right after typing saves", await holds(path, "one two"), await utf8(path))
  }],
  ["switch session right after typing", async ({ browser, at, check }, file) => {
    const path = await file("switch.txt", "one")
    const { page, type } = await openEditor(await browser.newContext(WIDE), at, path)
    await type(" two")
    await page.locator(`[data-rail-body] [data-row='${at.other}']`).click()
    check("switching session right after typing saves", await holds(path, "one two"), await utf8(path))
  }],
  ["reload right after typing", async ({ browser, at, check }, file) => {
    const path = await file("reload.txt", "one")
    const { type, reload, shows } = await openEditor(await browser.newContext(WIDE), at, path)
    await type(" two")
    await reload()
    check("a reload right after typing keeps the text", await shows("one two"))
    check("and saves it", await holds(path, "one two"), await utf8(path))
  }],
  ["close the window right after typing", async ({ browser, at, check }, file) => {
    const path = await file("window.txt", "one")
    const context = await browser.newContext(WIDE)
    const { page, type } = await openEditor(context, at, path)
    await type(" two")
    await page.close({ runBeforeUnload: true })
    await until(() => page.isClosed())
    const again = await openEditor(context, at, path)
    check("text of a window closed right after typing is there in the next one", await again.shows("one two"), await again.text())
  }],
  ["phone goes to the background", async ({ browser, at, check }, file) => {
    const path = await file("phone.txt", "one")
    const context = await browser.newContext(PHONE)
    const { page, type } = await openEditor(context, at, path)
    await type(" two")
    const saved = await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true })
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
      return Object.keys(localStorage).some((key) => key.startsWith("rove.web.textDraft") && localStorage.getItem(key)?.includes("one two"))
    })
    if (context.browser()?.browserType().name() === "chromium") {
      const cdp = await context.newCDPSession(page)
      await cdp.send("Page.setWebLifecycleState", { state: "frozen" })
    }
    check("a phone in the background keeps the text", saved || (await holds(path, "one two", 1_000)))
    await page.close()
    const again = await openEditor(context, at, path)
    check("and shows it when the app was dropped meanwhile", await again.shows("one two"), await again.text())
  }],
  ["no connection", async ({ browser, at, check }, file) => {
    const path = await file("offline.txt", "one")
    const { page, type, cut } = await openEditor(await browser.newContext(WIDE), at, path)
    await cut(true)
    await type(" two")
    check("typing without a connection says it is not saved", await until(() => page.locator("output[data-tone=error]").filter({ visible: true }).isVisible()))
    await cut(false)
    check("and is saved once it is back", await holds(path, "one two", 25_000), await utf8(path))
  }],
  ["no connection, then reload", async ({ browser, at, check }, file) => {
    const path = await file("offline-reload.txt", "one")
    const { type, cut, reload, shows } = await openEditor(await browser.newContext(WIDE), at, path)
    await cut(true)
    await type(" two")
    await cut(false)
    await reload()
    check("text typed without a connection is there after a reload", await shows("one two"))
    check("and is saved", await holds(path, "one two"), await utf8(path))
  }],
  ["no connection, then close the tab", (edge, file) => closeUnsaved(edge, file, false)],
  ["no connection, then close the tab on a phone", (edge, file) => closeUnsaved(edge, file, true)],
  ["a conflict, then close the tab", async ({ browser, at, check }, file) => {
    const path = await file("conflict-close.txt", "one")
    const { page, type } = await openEditor(await browser.newContext(WIDE), at, path)
    await type(" two")
    await writeFile(path, "theirs")
    await page.locator("section[data-kind='browser']").getByRole("button", { name: /^Close/ }).first().click()
    check("closing a file that changed on disk says the text is not saved", await until(() => page.getByText(notSaved).filter({ visible: true }).first().isVisible(), 5_000))
    check("and leaves the disk alone", (await utf8(path)) === "theirs", await utf8(path))
  }],
]

export const TOGETHER: readonly Scene[] = [
  ["two tabs of one browser", async ({ browser, at, check }, file) => {
    const path = await file("tabs.txt", "one")
    const context = await browser.newContext(WIDE)
    const a = await openEditor(context, at, path)
    const b = await openEditor(context, at, path)
    await a.type(" from-a")
    check("a second tab shows what the first saved", await b.shows("one from-a"), await b.text())
    await Promise.all([a.type(" AAA"), b.type(" BBB")])
    check("two tabs typing at once: one of them is asked", await until(async () => (await a.conflict(0)) || (await b.conflict(0))))
    const lost = (await a.conflict(0)) ? a : b
    const kept = lost === a ? "BBB" : "AAA"
    check("the other tab's text is what was saved", (await utf8(path))?.includes(kept) === true, await utf8(path))
    check("the tab that was asked still has its text", (await lost.text()).includes(lost === a ? "AAA" : "BBB"), await lost.text())
  }],
  ["a duplicated tab", async ({ browser, at, check }, file) => {
    const path = await file("duplicate.txt", "one")
    const context = await browser.newContext(WIDE)
    const a = await openEditor(context, at, path)
    const [popup] = await Promise.all([context.waitForEvent("page"), a.page.evaluate(() => void window.open(location.href))])
    const b = await openEditor(context, at, path, popup)
    await a.cut(true)
    await a.type(" from-a")
    await Bun.sleep(2_500)
    await b.type(" from-b")
    check("the duplicate saves its own text", await until(async () => (await utf8(path))?.includes("from-b") === true), await utf8(path))
    await Bun.sleep(1_500)
    await a.cut(false)
    await a.reload()
    check("the first tab's unsaved text survives a save in its duplicate", await a.shows("from-a"), await a.text())
    check("and does not overwrite it", (await utf8(path))?.includes("from-b") === true, await utf8(path))
  }],
  ["a tab duplicated in the background", async ({ browser, at, check }, file) => {
    const path = await file("background.txt", "one")
    const context = await browser.newContext(WIDE)
    const a = await openEditor(context, at, path)
    const seen = (state: string) =>
      a.page.evaluate((state) => {
        Object.defineProperty(document, "visibilityState", { value: state, configurable: true })
        document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
      }, state)
    await seen("hidden")
    await Bun.sleep(1_000)
    const [popup] = await Promise.all([context.waitForEvent("page"), a.page.evaluate(() => void window.open(location.href))])
    await popup.waitForLoadState()
    await seen("visible")
    const b = await openEditor(context, at, path, popup)
    await b.reload()
    await a.cut(true)
    await b.cut(true)
    await b.type(" from-b")
    await Bun.sleep(1_500)
    await a.type(" from-a")
    await Bun.sleep(1_500)
    await b.cut(false)
    await b.reload()
    check("a duplicate of a background tab keeps its own unsaved text", await b.shows("from-b"), await b.text())
    check("and does not take the first tab's", !(await b.text()).includes("from-a"), await b.text())
    await a.cut(false)
    await a.reload()
    check("the background tab keeps its own as well", await a.shows("from-a"), await a.text())
  }],
  ["the phone ends the page in the background", async ({ browser, at, check }, file) => {
    const path = await file("ended.txt", "one")
    const context = await browser.newContext(PHONE)
    await context.addInitScript(() => {
      for (const kind of ["beforeunload", "pagehide", "visibilitychange"])
        window.addEventListener(kind, (e) => document.documentElement.dataset.ended && e.stopImmediatePropagation(), true)
    })
    const a = await openEditor(context, at, path)
    await a.type(" first")
    await writeFile(path, "theirs")
    check("text not saved yet is asked about", await a.conflict())
    for (const word of [" second", " third"]) {
      await a.page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true })
        document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
        document.documentElement.dataset.ended = "1"
      })
      await a.reload()
      check(`the text is back after the page was ended, before${word}`, await a.shows("first"), await a.text())
      await a.type(word)
      await Bun.sleep(1_500)
    }
    await a.act("Overwrite")
    check("the text is saved", await holds(path, "one first second third"), await utf8(path))
    let asked = 0
    for (let i = 0; i < 4; i++) {
      await a.reload()
      if (!(await a.conflict(3_000))) break
      asked++
      console.log(`  asked again about: ${await a.text()}`)
      await a.act("Reload from disk")
      await Bun.sleep(1_500)
    }
    check("opening the file again asks about nothing", asked === 0, asked)
  }],
  ["the browser has no room for the text", async ({ browser, at, check }, file) => {
    for (const [name, look, widths] of [["desktop", WIDE, [1440]], ["narrow panel", { viewport: { width: 700, height: 900 } }, [700]], ["phone", PHONE, [390, 375]]] as const) {
      const path = await file(`full-${name}.txt`, "one")
      const { page, type, conflict, text, act } = await openEditor(await browser.newContext(look), at, path)
      const note = page.getByText("Not stored yet: save or copy this text.").filter({ visible: true })
      await type(" first")
      await writeFile(path, "theirs")
      check(`${name}: text on a full browser is asked about`, await conflict())
      check(`${name}: text that is stored has no note`, (await note.count()) === 0)
      await page.evaluate(() => {
        for (let size = 4_000_000; size > 0; size = Math.floor(size / 2))
          try {
            localStorage.setItem(`fill${size}`, "x".repeat(size))
          } catch {}
      })
      await type(" and more than fits")
      check(`${name}: the editor says the text is not stored`, await until(() => note.isVisible()))
      const cut = await cutNotes(page, "unstored", widths)
      check(`${name}: and says it in full`, cut.length === 0, cut)
      const asked = page.waitForEvent("dialog", { timeout: 10_000 }).catch(() => null)
      await page.close({ runBeforeUnload: true })
      const dialog = await asked
      check(`${name}: closing the page asks when the text has no room`, dialog?.type() === "beforeunload")
      await dialog?.dismiss()
      check(`${name}: and the text is still in the editor`, (await text()).includes("and more than fits"), await text())
      await page.evaluate(() => {
        for (const key of Object.keys(localStorage)) if (key.startsWith("fill")) localStorage.removeItem(key)
      })
      check(`${name}: the note goes once there is room`, await until(async () => (await note.count()) === 0))
      await act("Keep my edits")
      const kept = await cutNotes(page, "held", widths)
      check(`${name}: the note about edits that were kept is shown in full`, kept.length === 0, kept)
    }
  }],
  ["desktop and phone", async ({ browser, at, check }, file) => {
    const path = await file("devices.txt", "one")
    const desk = await openEditor(await browser.newContext(WIDE), at, path)
    const hand = await openEditor(await browser.newContext(PHONE), at, path)
    await hand.type(" from-phone")
    check("the desktop shows what the phone saved", await desk.shows("one from-phone"), await desk.text())
    await Promise.all([desk.type(" DESK"), hand.type(" HAND")])
    check("desktop and phone typing at once: one is asked", await until(async () => (await desk.conflict(0)) || (await hand.conflict(0))))
    if (!(await desk.conflict(0)) && !(await hand.conflict(0))) {
      const both = await until(async () => {
        const now = (await utf8(path)) ?? ""
        return now.includes("DESK") && now.includes("HAND")
      })
      check("nobody was asked: both texts are on disk", both, [await utf8(path), await desk.text(), await hand.text()])
      console.log(`  nobody asked, disk: ${JSON.stringify(await utf8(path))}`)
      return
    }
    const asked = (await desk.conflict(0)) ? desk : hand
    await asked.act("Overwrite")
    const word = asked === desk ? "DESK" : "HAND"
    check("the one that was asked can still save", await until(async () => (await utf8(path))?.includes(word) === true), await utf8(path))
    const other = asked === desk ? hand : desk
    check("and the other shows it", await other.shows(word), await other.text())
  }],
]

const CUTS: readonly Scene[] = [0, 1].flatMap((again) => (["before", "after"] as const).flatMap((when) => (["desktop", "phone"] as const).flatMap((leads) => [false, true].map((reloads): Scene => {
  const name = `staggered cut ${when} the save, ${leads} cut, ${reloads ? "reload while cut" : "no reload"} ${again}`
  return [name, async ({ browser, at, check }, file) => {
    const path = await file(`cut-${when}-${leads}-${reloads}-${again}.txt`, "one")
    const desk = await openEditor(await browser.newContext(WIDE), at, path)
    const hand = await openEditor(await browser.newContext(PHONE), at, path)
    const [first, second] = leads === "desktop" ? [desk, hand] : [hand, desk]
    const says = (page: Page) => page.locator("output").filter({ visible: true }).allInnerTexts().catch(() => [] as string[])
    const disk = async () => (await utf8(path)) ?? ""
    const lies: string[] = []
    const watch = async (one: typeof first, own: string) => {
      const lying = async () => (await says(one.page)).some((words) => words.trim() === "Saved") && (await one.text().catch(() => "")).includes(own) && !(await disk()).includes(own)
      if ((await lying()) && (await Bun.sleep(300), await lying())) lies.push(`${own} says Saved, disk ${await disk()}`)
    }
    const cut = first.cutAtSave(when)
    await first.type(" FIRST")
    if (!(await until(cut))) return check(`${name}: the save was cut`, false)
    await second.type(" SECOND")
    for (const end = Date.now() + 6_000; Date.now() < end; await Bun.sleep(200)) await Promise.all([watch(first, "FIRST"), watch(second, "SECOND")])
    const offline = [await disk(), await says(first.page), await says(second.page)]
    if (reloads) {
      await first.page.reload()
      const kept = await first.page.evaluate(() => Object.entries(localStorage).some(([key, value]) => key.startsWith("rove.web.textDraft ") && value.includes("FIRST")))
      check(`${name}: the draft is still in the browser while cut`, kept || (await disk()).includes("FIRST"))
      console.log(`  DRAFT kept=${kept} disk=${JSON.stringify(await disk())}`)
    }
    const since = Date.now()
    await first.cut(false)
    const asked = async () => ((await first.conflict(0)) ? first : (await second.conflict(0)) ? second : null)
    const both = async () => { const now = await disk(); return now.includes("FIRST") && now.includes("SECOND") }
    let settled = false
    while (!settled && Date.now() - since < 60_000) {
      await Promise.all([watch(first, "FIRST"), watch(second, "SECOND")])
      if (reloads && !(await first.page.locator("[data-text-editor] .cm-content").filter({ visible: true }).count())) {
        const row = first.page.locator(`[data-row='${at.task}']`).filter({ visible: true }).first()
        if (await row.count()) await row.click({ timeout: 2_000 }).catch(() => {})
      }
      settled = (await both()) || (await asked()) !== null
      await Bun.sleep(200)
    }
    const who = await asked()
    const after = Date.now() - since
    await Bun.sleep(3_000)
    const end = [await disk(), await first.text().catch(() => "(no editor)"), await second.text().catch(() => "(no editor)")]
    console.log(`  CUT ${when} ${leads} reload=${reloads} settled=${settled} after=${after}ms asked=${who === null ? "nobody" : who === first ? "first" : "second"} lies=${lies.length} offline=${JSON.stringify(offline)} end=${JSON.stringify(end)}`)
    check(`${name}: never said Saved without the text on disk`, lies.length === 0, lies)
    if (who === null) check(`${name}: both texts are on disk within a minute`, (end[0] as string).includes("FIRST") && (end[0] as string).includes("SECOND"), end)
    else {
      const [own, other] = who === first ? ["FIRST", "SECOND"] : ["SECOND", "FIRST"]
      check(`${name}: one is asked, keeps its text, the other is on disk`, (await who.text()).includes(own) && (end[0] as string).includes(other), end)
    }
  }]
}))))

const STALE: readonly Scene[] = [0, 1, 2, 3].flatMap((again) => (["at once", "when back", "after watching"] as const).flatMap((mode) => (["desktop", "phone"] as const).map((leads): Scene => {
  const name = `staggered stale ${leads}, types ${mode} ${again}`
  return [name, async ({ browser, at, check }, file) => {
    const path = await file(`stale-${leads}-${mode.replace(/ /g, "-")}-${again}.txt`, "one")
    const desk = await openEditor(await browser.newContext(WIDE), at, path)
    const hand = await openEditor(await browser.newContext(PHONE), at, path)
    const [first, second] = leads === "desktop" ? [desk, hand] : [hand, desk]
    const says = () => first.page.locator("output").filter({ visible: true }).allInnerTexts().catch(() => [] as string[])
    const disk = async () => (await utf8(path)) ?? ""
    const cut = first.cutAtSave("after")
    await first.type(" F")
    const ready = (await until(cut)) && (await until(async () => (await disk()) === "one F")) && (await second.shows("one F", 20_000))
    if (!ready) return check(`${name}: SETUP the first text reached the disk and the other editor`, false, await disk())
    await second.type(" S")
    if (!(await until(async () => (await disk()) === "one F S", 20_000))) return check(`${name}: SETUP the other text reached the disk`, false, await disk())
    const before = await first.text()
    const back = Date.now()
    await first.cut(false)
    let updated: number | null = null
    if (mode === "when back") await until(async () => !(await says()).some((words) => /not saved|not connected/i.test(words)), 30_000)
    if (mode === "after watching") updated = (await until(async () => (await first.text()).includes("S") || (await first.conflict(0)), 60_000)) ? Date.now() - back : null
    const seen = await first.text()
    const askedBefore = await first.conflict(0)
    const typedAt = Date.now() - back
    if (!askedBefore) await first.type(" M")
    const landed = await until(async () => (await first.conflict(0)) || (await disk()).includes("M"), 60_000)
    let lost = false
    for (const end = Date.now() + 8_000; Date.now() < end; await Bun.sleep(100)) lost ||= !(await disk()).includes("S")
    const asked = await first.conflict(0)
    const end = [await disk(), await first.text(), await second.text()]
    console.log(`  STALE ${mode} ${leads} before=${JSON.stringify(before)} stale=${!seen.includes("S")} askedBefore=${askedBefore} typedAt=${typedAt}ms updated=${updated}ms asked=${asked} landed=${landed} lost=${lost} says=${JSON.stringify(await says())} end=${JSON.stringify(end)}`)
    check(`${name}: the other text stays on disk`, !lost && (end[0] as string).includes("S"), end)
    check(`${name}: the new text is saved or it asks`, landed, end)
  }]
})))

export const APART = () => STALE

const STAGGERED: readonly Scene[] = Array.from({ length: 11 }, (_, step) => 1500 + step * 100).flatMap((gap) =>
  (["desktop", "phone"] as const).map((leads): Scene => [`staggered ${gap} ms, ${leads} first`, async ({ browser, at, check }, file) => {
    const path = await file(`staggered-${leads}-${gap}.txt`, "one")
    const desk = await openEditor(await browser.newContext(WIDE), at, path)
    const hand = await openEditor(await browser.newContext(PHONE), at, path)
    const [first, second] = leads === "desktop" ? [desk, hand] : [hand, desk]
    const from = Date.now()
    await Promise.all([first.type(" FIRST"), Bun.sleep(gap).then(() => second.type(" SECOND"))])
    const typed = Date.now() - from
    await Bun.sleep(5_000)
    const askedOf = async () => ((await first.conflict(0)) ? first : (await second.conflict(0)) ? second : null)
    const disk = async () => (await utf8(path)) ?? ""
    const both = async () => { const now = await disk(); return now.includes("FIRST") && now.includes("SECOND") }
    await until(async () => (await askedOf()) !== null || (await both()))
    if ((await askedOf()) === null && !(await both())) {
      const says = (page: Page) => page.locator("output").filter({ visible: true }).allInnerTexts()
      const since = Date.now()
      console.log(`  NOT YET gap=${gap} first=${leads} disk=${JSON.stringify(await disk())} first says ${JSON.stringify(await says(first.page))} second says ${JSON.stringify(await says(second.page))}`)
      const settled = await until(async () => (await askedOf()) !== null || (await both()), 60_000)
      console.log(`  LATER gap=${gap} first=${leads} settled=${settled} after=${Date.now() - since}ms first says ${JSON.stringify(await says(first.page))} second says ${JSON.stringify(await says(second.page))}`)
    }
    const asked = await askedOf()
    const seen = [await disk(), await first.text(), await second.text()]
    console.log(`  STAGGER gap=${gap} first=${leads} typed=${typed} asked=${asked === null ? "nobody" : asked === first ? "first" : "second"} ${JSON.stringify(seen)}`)
    if (asked === null) check(`staggered ${gap} ms, ${leads} first: nobody was asked and both texts are on disk`, await both(), seen)
    else {
      const [own, other] = asked === first ? ["FIRST", "SECOND"] : ["SECOND", "FIRST"]
      check(`staggered ${gap} ms, ${leads} first: one was asked, keeps its text, the other is on disk`, (await asked.text()).includes(own) && (await disk()).includes(other), seen)
    }
  }]),
)

export const MEANWHILE: readonly Scene[] = [
  ["changed while typing", async ({ browser, at, check }, file) => {
    const path = await file("changed.txt", "one")
    const { type, text, conflict } = await openEditor(await browser.newContext(WIDE), at, path)
    await type(" mine")
    await writeFile(path, "theirs")
    check("a change on disk while typing asks", await conflict())
    await Bun.sleep(1_500)
    check("and both texts are kept", (await utf8(path)) === "theirs" && (await text()).includes("mine"), [await utf8(path), await text()])
  }],
  ["deleted while typing", async ({ browser, at, check }, file) => {
    const path = await file("deleted.txt", "one")
    const { type, text, conflict, act } = await openEditor(await browser.newContext(WIDE), at, path)
    await type(" mine")
    await rm(path)
    check("a deletion while typing asks", await conflict())
    await Bun.sleep(1_500)
    check("and does not bring the file back by itself", (await utf8(path)) === null && (await text()).includes("mine"), await utf8(path))
    await act("Save it again")
    check("creating it again saves the text", await holds(path, "one mine"), await utf8(path))
  }],
  ["renamed while typing", async ({ browser, at, check }, file) => {
    const path = await file("renamed.txt", "one")
    const { type, text, conflict } = await openEditor(await browser.newContext(WIDE), at, path)
    await type(" mine")
    await rename(path, `${path}.new`)
    check("a rename while typing asks", await conflict())
    check("and the text stays, the renamed file too", (await text()).includes("mine") && (await utf8(`${path}.new`)) === "one", await text())
  }],
  ["replaced by a link while typing", async ({ browser, at, check }, file) => {
    const path = await file("linked.txt", "one")
    const target = await file("target.txt", "the target")
    const { type, text, conflict } = await openEditor(await browser.newContext(WIDE), at, path)
    await type(" mine")
    await rm(path)
    await symlink(target, path)
    check("a link to other text while typing asks", await conflict())
    await Bun.sleep(1_200)
    check("and the target is untouched", (await utf8(target)) === "the target" && (await text()).includes("mine"), await utf8(target))
  }],
  ["replaced by a link to nothing", async ({ browser, at, check }, file) => {
    const path = await file("dangling.txt", "one")
    const { page, type, text } = await openEditor(await browser.newContext(WIDE), at, path)
    await type(" mine")
    await rm(path)
    await symlink(join(path, "..", "nowhere.txt"), path)
    check("a link to nothing says the text is not saved", await until(async () => (await page.locator("output[data-tone=error], [data-text-conflict]").filter({ visible: true }).count()) > 0))
    check("and the text stays", (await text()).includes("mine"), await text())
  }],
  ["replaced by a folder", async ({ browser, at, check }, file) => {
    const path = await file("folder.txt", "one")
    const { page, type, text } = await openEditor(await browser.newContext(WIDE), at, path)
    await type(" mine")
    await rm(path)
    await mkdir(path)
    check("a folder in its place says the text is not saved", await until(async () => (await page.locator("output[data-tone=error], [data-text-conflict]").filter({ visible: true }).count()) > 0))
    check("and the text stays", (await text()).includes("mine"), await text())
  }],
  ["a read-only file", async ({ browser, at, check }, file) => {
    const path = await file("locked.txt", "one")
    await chmod(path, 0o444)
    const { page, type } = await openEditor(await browser.newContext(WIDE), at, path)
    await type(" mine")
    check("a read-only file is saved without asking", await holds(path, "one mine"), await utf8(path))
    check("a notice says it was read-only", await until(() => page.locator("[data-pill-toast]", { hasText: "read-only" }).first().isVisible(), 5_000))
    check("and it stays read-only", ((await stat(path)).mode & 0o777) === 0o444, (await stat(path)).mode & 0o777)
  }],
]

const line = (i: number) => `line ${i} "quoted"\twith tabs, é and 中文\n`
const upTo = (size: number, make: (i: number) => string) => {
  const parts: string[] = []
  for (let i = 0, got = 0; got < size; i++) {
    const next = make(i)
    got += Buffer.byteLength(next)
    parts.push(next)
  }
  return parts.join("")
}
const kept = (before: string, after: string, typed: string) =>
  Buffer.from(before, "utf8").toString("latin1") + typed === after

export const SHAPES: readonly Scene[] = [
  ["mixed line endings, at the end", async ({ browser, at, check }, file) => {
    const before = "\uFEFFone\r\ntwo\nthree\r\n\r\nfour\rfive\nlast"
    const path = await file("mixed-end.txt", before)
    const { type } = await openEditor(await browser.newContext(WIDE), at, path)
    await type("!")
    check("mixed line endings, a BOM and a missing last newline stay", await holds(path, `${before}!`), JSON.stringify(await utf8(path)))
  }],
  ["mixed line endings, inside a CRLF line", async ({ browser, at, check }, file) => {
    const path = await file("mixed-line.txt", "one\r\ntwo\nthree\r\n")
    const { page } = await openEditor(await browser.newContext(WIDE), at, path)
    await page.locator("[data-text-editor] .cm-line").first().click()
    await page.keyboard.press("End")
    await page.keyboard.type("X")
    check("typing at the end of a CRLF line stays before its line ending", await holds(path, "oneX\r\ntwo\nthree\r\n", 4_000), JSON.stringify(await utf8(path)))
    await page.keyboard.press("Enter")
    await page.keyboard.type("Y")
    const out = () => utf8(path)
    check("a new line there splits no line ending", await until(async () => /^oneX\r?\nY\r\ntwo\nthree\r\n$/.test((await out()) ?? ""), 4_000), JSON.stringify(await out()))
  }],
  ["mixed line endings, deleting a line break", async ({ browser, at, check }, file) => {
    const path = await file("mixed-join.txt", "one\r\ntwo\nthree\r\n")
    const { page } = await openEditor(await browser.newContext(WIDE), at, path)
    await page.locator("[data-text-editor] .cm-line").nth(1).click()
    await page.keyboard.press("Home")
    await page.keyboard.press("Backspace")
    check("Backspace at the start of a line takes the whole CRLF", await holds(path, "onetwo\nthree\r\n", 4_000), JSON.stringify(await utf8(path)))
  }],
  ["one very long line", async ({ browser, at, check }, file) => {
    const before = upTo(1_500_000, (i) => `{"id":${i},"name":"x"},`)
    const path = await file("long-line.json", before)
    const { type } = await openEditor(await browser.newContext(WIDE), at, path)
    await type("!")
    check("one 1.5 MB line keeps every byte", await until(async () => kept(before, (await bytes(path)) ?? "", "!"), 30_000), (await bytes(path))?.length)
  }],
  ["close to 4 MB", async ({ browser, at, check }, file) => {
    const before = upTo(4 * 1024 * 1024 - 200, line).slice(0, -80)
    const path = await file("big.txt", before)
    const { page, type, reload, shows, cut } = await openEditor(await browser.newContext(WIDE), at, path)
    await type("!")
    check("a file close to 4 MB keeps every byte", await until(async () => kept(before, (await bytes(path)) ?? "", "!"), 40_000), (await bytes(path))?.length)
    await page.locator("output").getByText("Saved", { exact: true }).filter({ visible: true }).first().waitFor()
    await cut(true)
    await type(" two", "Home")
    await cut(false)
    await reload()
    check("its unsaved text survives a reload", await shows(" two", 20_000))
  }],
  ["close to 4 MB, all quotes", async ({ browser, at, check }, file) => {
    const before = '"\\'.repeat(2 * 1024 * 1024 - 50)
    const path = await file("quotes.txt", before.replace(/(.{200})/g, "$1\n").slice(0, 4 * 1024 * 1024 - 100))
    const start = (await utf8(path)) ?? ""
    const { type } = await openEditor(await browser.newContext(WIDE), at, path)
    await type("!")
    check("4 MB of quotes and backslashes can be saved", await until(async () => kept(start, (await bytes(path)) ?? "", "!"), 40_000), (await bytes(path))?.length)
  }],
]

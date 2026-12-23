import { mkdir, readFile, unlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { type Chat, seedChat } from "./cross/chat.ts"
import { PHONE, WIDE, address, check, editor, home, list, pick, shoot, until, visit, walk } from "./docs/stand.ts"
import { api } from "./tour/seed.ts"

const ENGINE = process.env.ROVE_WALK_BROWSER ?? "chromium"
let chat: Chat
let other = ""
let docs = ""
const onDisk = (name: string) => readFile(join(docs, name), "utf8").catch(() => null)
let turn = 0
const long = (word: string) => Array.from({ length: 400 }, (_, i) => (i === 199 ? `export const ${word} = 200` : `export const v${i + 1} = ${i + 1}`)).join("\n")
const disk = (name: string) => readFile(join(chat.dir, name), "utf8").catch(() => null)
const put = (name: string, text: string) => writeFile(join(chat.dir, name), text)
const conflict = (page: Page) => page.locator("[data-text-conflict]").filter({ visible: true })
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter({ visible: true }).first()
const panel = (page: Page) => page.locator("section[data-kind='browser']").filter({ visible: true })
const field = (page: Page) => page.locator('input[aria-label="Search text in files"]').filter({ visible: true })
const shown = async (page: Page) => ((await panel(page).first().innerText().catch(() => "")) || "").replace(/\s+/g, " ").slice(0, 240)
const words = async (page: Page) =>
  (await editor(page).count()) === 0
    ? ""
    : editor(page).first().evaluate((el) => (el as unknown as { cmTile: { root: { view: { state: { doc: { toString(): string } } } } } }).cmTile.root.view.state.doc.toString()).catch(() => "")
const end = async (page: Page) => {
  await editor(page).click({ position: { x: 60, y: 12 } })
  await page.keyboard.press("ControlOrMeta+End")
}
const has = (page: Page, text: string, ms?: number) => until(async () => (await words(page)).includes(text), ms)

const walkOn = (phone: boolean) => async (context: BrowserContext) => {
  const on = `${ENGINE} ${phone ? 390 : 1440}`
  const tag = `${ENGINE}-${phone ? 390 : 1440}`
  const say = (what: string, ok: boolean, detail: unknown = "") => check(`${on}: ${what}`, ok, detail)
  const step = async (page: Page, what: string, body: () => Promise<void>) => {
    try {
      await body()
    } catch (err) {
      say(`${what} [stuck]`, false, `${String(err).split("\n").slice(0, 4).join(" ")} | ${await shown(page)}`)
    }
    await shoot(page, `${tag}-${String(++turn).padStart(2, "0")}-${what.replace(/\W+/g, "-")}`)
  }
  const files = async (page: Page) => {
    if (await field(page).count()) return
    if (!phone) return
    await menu(page, "Files")
    await field(page).waitFor()
  }
  const menu = async (page: Page, name: string) => {
    await button(page, "More").click()
    const at = page.getByRole("menuitemradio", { name, exact: true }).or(page.getByRole("menuitem", { name, exact: true })).filter({ visible: true }).first()
    if (!(await until(() => at.isVisible(), 1500))) await page.getByText("Views", { exact: true }).filter({ visible: true }).last().click()
    await at.click()
  }
  const mode = async (page: Page, name: string) => {
    if (phone) return menu(page, name)
    await panel(page).getByRole("button", { name, exact: true }).filter({ visible: true }).first().click()
  }
  const typeEnd = async (page: Page, text: string) => {
    await editor(page).click({ position: { x: 60, y: 12 } })
    await page.keyboard.press("ControlOrMeta+End")
    await page.keyboard.type(text)
  }
  const quick = async (page: Page, typed: string) => {
    if (phone) {
      await files(page)
      await button(page, "Open a file").click()
    } else {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.keyboard.press("Control+a")
      await page.keyboard.press("g")
    }
    const input = page.locator('input[aria-label="Open a file"]')
    await input.fill(typed)
    await input.press("Enter")
    await input.waitFor({ state: "detached" })
  }
  const hit = async (page: Page, word: string, name: string) => {
    await files(page)
    await field(page).fill(word)
    const row = page.locator(`[data-hit][title^="${name}:"], [data-hit][data-tip^="${name}:"]`).first()
    await row.waitFor()
    await row.click()
  }
  const p = `${tag}-`

  await put(`${p}a.ts`, long("alphaneedle"))
  await put(`${p}b.ts`, long("alphaneedle"))
  const page = await visit(context, chat.task, phone)

  await step(page, "search result to edit, the agent writing too", async () => {
    await hit(page, "alphaneedle", `${p}a.ts`)
    await panel(page).getByText("alphaneedle").first().waitFor()
    await mode(page, "Edit")
    await editor(page).getByText("alphaneedle").waitFor()
    say("the editor opens at the line found", true)
    await typeEnd(page, "\nMINE one")
    say("typed text is saved", await until(async () => (await disk(`${p}a.ts`))?.endsWith("MINE one") === true), (await disk(`${p}a.ts`))?.slice(-40))
    let n = 0
    const agent = setInterval(() => void put(`${p}a.ts`, `// agent ${++n}\n${long("alphaneedle")}`), 350)
    const typed = " two three four five six seven eight nine ten"
    await page.keyboard.type(typed, { delay: 60 })
    clearInterval(agent)
    await Bun.sleep(2500)
    const now = await disk(`${p}a.ts`)
    say("typing while the agent writes keeps every typed letter", (await words(page)).includes(typed.trim()) || now?.includes(typed.trim()) === true, (await words(page)).slice(-160))
    say("and the agent's file is not overwritten unasked", now?.startsWith("// agent") === true, now?.slice(0, 60))
    say("and the conflict is on screen", (await conflict(page).count()) === 1)
  })
  await step(page, "a result in the other file while that waits", async () => {
    await hit(page, "alphaneedle", `${p}b.ts`)
    await until(async () => (await shown(page)).includes("alphaneedle"))
    say("the other file opens", !(await words(page)).includes("MINE one"), (await words(page)).slice(-80))
    await hit(page, "alphaneedle", `${p}a.ts`)
    say("coming back by a result shows the unsaved text again", await has(page, "MINE one two three"), (await words(page)).slice(0, 80))
    say("with its question", await until(async () => (await conflict(page).count()) === 1))
  })
  const reopen = async (how: string) => {
    const back = await until(async () => (await words(page)) !== "", 5000)
    if (phone) await shoot(page, `${tag}-back-after-${how.replace(/\W+/g, "-")}`)
    say(`the file being edited is on screen after ${how}`, back, await shown(page))
    if (!back) await quick(page, `${p}a.ts`)
  }
  const enter = async () => {
    if (phone && (await until(async () => (await page.locator(`[data-row='${chat.task}']`).filter({ visible: true }).count()) > 0, 3000))) await pick(page, chat.task, true)
  }
  const goTo = async (id: string) => {
    for (let i = 0; phone && i < 3 && !(await page.locator(`[data-row='${id}']`).filter({ visible: true }).count()); i++) {
      await page.locator("[data-tp-region='workspace'] button").filter({ visible: true }).first().click()
      await Bun.sleep(700)
    }
    await pick(page, id, phone)
    await Bun.sleep(900)
  }
  const mineStays = async (how: string) => {
    await reopen(how)
    say(`unsaved text is there after ${how}`, await has(page, "MINE one two three"), { words: (await words(page)).slice(-80), shown: await shown(page) })
    say(`the disk is untouched after ${how}`, (await disk(`${p}a.ts`))?.startsWith("// agent") === true)
  }
  await step(page, "switch session with unsaved text", async () => {
    if (phone) {
      await goTo(other)
      await goTo(chat.task)
      say("a session left from its file list opens on the list", (await field(page).count()) === 1 && (await panel(page).count()) === 0, await shown(page))
      await quick(page, `${p}a.ts`)
      await page.reload()
      await enter()
      await has(page, "MINE one")
    }
    await goTo(other)
    await goTo(chat.task)
    await mineStays("switching session")
  })
  await step(page, "switch tab with unsaved text", async () => {
    if (phone) {
      await menu(page, "New tab")
      await Bun.sleep(600)
      await quick(page, `${p}b.ts`)
      await Bun.sleep(600)
      await quick(page, `${p}a.ts`)
    } else {
      await button(page, "New tab").click()
      await Bun.sleep(600)
      await panel(page).getByText(`${p}a.ts`, { exact: true }).first().click()
    }
    await mineStays("switching tab")
  })
  await step(page, "back and forward in the tab", async () => {
    await put(`${p}c.ts`, long("gamma"))
    await quick(page, `${p}c.ts`)
    await until(async () => !(await words(page)).includes("MINE one"))
    if (phone) await menu(page, "Back")
    else await panel(page).getByRole("button", { name: "Back", exact: true }).click()
    await mineStays("Back")
  })
  await step(page, "reload with unsaved text", async () => {
    await page.reload()
    await enter()
    await mineStays("a reload")
  })
  await step(page, "the browser's own Back", async () => {
    await page.goto(new URL("/build.json", address()).href)
    await page.goBack()
    await enter()
    await mineStays("leaving the page and coming back")
  })
  await step(page, "settle the conflict", async () => {
    await conflict(page).getByRole("button", { name: "Overwrite", exact: true }).click()
    say("Overwrite saves the typed text", await until(async () => (await disk(`${p}a.ts`))?.includes("MINE one two three") === true), (await disk(`${p}a.ts`))?.slice(0, 40))
  })
  await step(page, "typing then switching file at once", async () => {
    await typeEnd(page, " last")
    await quick(page, `${p}b.ts`)
    say("the last word is saved", await until(async () => (await disk(`${p}a.ts`))?.endsWith(" last") === true), (await disk(`${p}a.ts`))?.slice(-40))
    say("and the other file is not touched", (await disk(`${p}b.ts`)) === long("alphaneedle"))
  })
  if (phone)
    await step(page, "coming back to a deleted file, and to the chat", async () => {
      await put(`${p}gone.ts`, long("delta"))
      await quick(page, `${p}gone.ts`)
      await page.reload()
      await enter()
      const there = () => until(async () => (await page.getByText(`${p}gone.ts`, { exact: true }).filter({ visible: true }).count()) > 0 && (await shown(page)).includes("v1 = 1"), 5000)
      await there()
      await goTo(other)
      await goTo(chat.task)
      say("a session left on a file opens on that file", await there(), await shown(page))
      await goTo(other)
      await unlink(join(chat.dir, `${p}gone.ts`))
      await goTo(chat.task)
      say("a file deleted meanwhile gives the file list", await until(async () => (await field(page).count()) === 1, 5000), await shown(page))
      await shoot(page, `${tag}-back-after-deleted`)
      await quick(page, `${p}b.ts`)
      await menu(page, "Chat")
      await goTo(other)
      await goTo(chat.task)
      say("a session left on its chat opens on the chat", (await page.locator("section[data-kind='chat']").filter({ visible: true }).count()) === 1 && (await panel(page).count()) === 0, await shown(page))
    })
  await context.close()
}

const chatOn = (phone: boolean) => async (context: BrowserContext) => {
  const on = `${ENGINE} ${phone ? 390 : 1440} chat`
  const tag = `${ENGINE}-${phone ? 390 : 1440}`
  const say = (what: string, ok: boolean, detail: unknown = "") => check(`${on}: ${what}`, ok, detail)
  await put("guide.md", "# Guide\n\nFirst words.\n\nSecond words.\n")
  await put("code.ts", long("beta"))
  await context.addInitScript(
    ([id, narrow]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.chatSidebar", "1")
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns: [{ kind: "chat" }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: narrow ? "chat" : "files" }))
    },
    [chat.task, phone] as const,
  )
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  await page.goto(address())
  await pick(page, chat.task, phone)
  const step = async (what: string, body: () => Promise<void>) => {
    try {
      await body()
    } catch (err) {
      say(`${what} [stuck]`, false, `${String(err).split("\n").slice(0, 4).join(" ")} | ${await shown(page)}`)
    }
    await shoot(page, `${tag}-chat-${String(++turn).padStart(2, "0")}-${what.replace(/\W+/g, "-")}`)
  }
  const link = (label: string) => page.locator("[data-mention='file']").filter({ hasText: label }).filter({ visible: true })
  const menuPick = async (name: string) => {
    if (!phone) return void (await panel(page).getByRole("button", { name, exact: true }).filter({ visible: true }).first().click())
    await button(page, "More").click()
    await page.getByRole("menuitemradio", { name, exact: true }).or(page.getByRole("menuitem", { name, exact: true })).filter({ visible: true }).first().click()
  }
  const back = async () => {
    if (!phone) return
    await page.locator("[data-tp-region='workspace'] button").filter({ visible: true }).first().click()
    await link("guide.md").first().waitFor()
  }
  await step("link to preview, edit, return", async () => {
    await link("guide.md").first().waitFor()
    await link("guide.md").first().click()
    await panel(page).getByText("Second words.").waitFor()
    await menuPick("Edit")
    await editor(page).getByText("Second words.").waitFor()
    await editor(page).click()
    await page.keyboard.press("ControlOrMeta+End")
    await page.keyboard.type("Typed here.")
    await back()
    say("leaving right after typing saves", await until(async () => (await disk("guide.md"))?.includes("Typed here.") === true), await disk("guide.md"))
    await link("guide.md").first().click()
    say("the link shows the new text", await until(async () => (await shown(page)).includes("Typed here.") || (await words(page)).includes("Typed here.")), await shown(page))
    await menuPick("Preview")
    say("and so does the preview", await until(async () => (await shown(page)).includes("Typed here.")), await shown(page))
    await back()
  })
  await step("a link with a line while another file is edited", async () => {
    await link("guide.md").first().click()
    await menuPick("Edit")
    await editor(page).getByText("First words.").waitFor()
    await back()
    await link("code.ts").first().click()
    await panel(page).getByText("beta").first().waitFor()
    const line = panel(page).locator('[data-row="199"]').filter({ visible: true }).first()
    const near = async () => {
      const box = await line.boundingBox().catch(() => null)
      return box !== null && box.y > 60 && box.y < 840
    }
    say("the link opens the file named, at its line", await until(near, 4000), await line.boundingBox().catch(() => null))
    await menuPick("Edit")
    await editor(page).getByText("beta").waitFor()
    await editor(page).click()
    await page.keyboard.press("ControlOrMeta+End")
    await page.keyboard.type("\nINTO-CODE")
    say("typing lands in that file", await until(async () => (await disk("code.ts"))?.endsWith("INTO-CODE") === true))
    say("and not in the one edited before", !(await disk("guide.md"))?.includes("INTO-CODE"))
    await back()
  })
  await step("a line in a file that is being edited", async () => {
    await link("guide.md").nth(1).click()
    await until(async () => (await shown(page)).includes("Guide"))
    say("a link with a line keeps the open editor or shows the line", (await shown(page)).includes("Second words.") || (await words(page)).includes("Second words."), await shown(page))
    await back()
  })
  await step("a project document linked from the chat", async () => {
    await link("cross.md").first().click()
    await until(async () => (await shown(page)).includes("Cross plan"))
    say("the document opens from the chat", (await shown(page)).includes("Cross plan"), await shown(page))
    if ((await page.locator("[data-doc='cross.md']").filter({ visible: true }).count()) === 0) console.log(`note: ${on}: it opens as a loose file, not as the shared document`)
    await back()
  })
  await context.close()
}

const docOn = (phone: boolean) => async (context: BrowserContext) => {
  const on = `${ENGINE} ${phone ? 390 : 1440} document`
  const tag = `${ENGINE}-${phone ? 390 : 1440}`
  const say = (what: string, ok: boolean, detail: unknown = "") => check(`${on}: ${what}`, ok, detail)
  const page = await visit(context, chat.task, phone)
  await list(page).getByRole("button", { name: "cross.md" }).click()
  const doc = page.locator("[data-doc='cross.md'] [data-doc-text]").filter({ visible: true })
  await doc.getByText("Cross plan").waitFor()
  await shoot(page, `${tag}-doc-links`)
  if ((await doc.locator("a, button").filter({ hasText: /path/ }).count()) === 0) console.log(`note: ${on}: links to files are plain text`)
  await page.getByRole("radio", { name: "Edit", exact: true }).filter({ visible: true }).click()
  await end(page)
  await page.keyboard.type(`\nDOC-${tag}`)
  if (phone) {
    await button(page, "More").click()
    await page.getByText("Views", { exact: true }).filter({ visible: true }).last().click()
    await page.getByRole("menuitemradio", { name: "Files", exact: true }).or(page.getByRole("menuitem", { name: "Files", exact: true })).filter({ visible: true }).first().click()
    await button(page, "Open a file").click()
  } else {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press("Control+a")
    await page.keyboard.press("g")
  }
  const input = page.locator('input[aria-label="Open a file"]')
  await input.fill(join(docs, "cross.md"))
  await input.press("Enter")
  await input.waitFor({ state: "detached" })
  if (phone) await button(page, "More").click()
  await page
    .getByRole("menuitemradio", { name: "Edit", exact: true })
    .or(panel(page).getByRole("button", { name: "Edit", exact: true }))
    .filter({ visible: true })
    .first()
    .click()
  say("the same document opened by its path has what was just typed", await has(page, `DOC-${tag}`), (await words(page)).slice(-60))
  await end(page)
  await page.keyboard.type(`\nLOOSE-${tag}`)
  await list(page).or(button(page, "More")).first().waitFor()
  if (phone) {
    await button(page, "More").click()
    await page.getByText("Open tabs", { exact: true }).filter({ visible: true }).last().click()
    await page.getByRole("menuitemradio", { name: "cross.md", exact: true }).filter({ visible: true }).first().click()
  } else await list(page).getByRole("button", { name: "cross.md" }).click()
  await page.locator("[data-doc='cross.md']").filter({ visible: true }).waitFor()
  say("back in the shared document both are there", await has(page, `LOOSE-${tag}`), (await words(page)).slice(-60))
  await end(page)
  await page.keyboard.type(" and more")
  const both = async () => {
    const now = await onDisk("cross.md")
    return now?.includes(`DOC-${tag}`) === true && now.includes(`LOOSE-${tag} and more`)
  }
  say("and on disk nothing typed in either is lost", await until(both), (await onDisk("cross.md"))?.slice(-90))
  await shoot(page, `${tag}-doc-both`)
  await context.close()
}

const keys = async (context: BrowserContext) => {
  const on = `${ENGINE} 390 keyboard`
  const say = (what: string, ok: boolean, detail: unknown = "") => check(`${on}: ${what}`, ok, detail)
  await put("keys.ts", long("gamma"))
  await put("keys.md", `# Keys\n\n${"Some words.\n\n".repeat(80)}`)
  const page = await visit(context, chat.task, true)
  const tall = { width: 390, height: 844 }
  const low = { width: 390, height: 508 }
  const step = async (what: string, body: () => Promise<void>) => {
    try {
      await body()
    } catch (err) {
      say(`${what} [stuck]`, false, `${String(err).split("\n").slice(0, 4).join(" ")} | ${await shown(page)}`)
    }
    await shoot(page, `${ENGINE}-390-keys-${what.replace(/\W+/g, "-")}`)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.setViewportSize(tall)
  }
  const up = async () => {
    await page.setViewportSize(low)
    await page.locator("html[data-keyboard]").waitFor()
    await Bun.sleep(400)
  }
  const caret = () =>
    page.evaluate(() => {
      const el = document.querySelector(".cm-focused .cm-cursor, .cm-focused .cm-activeLine") ?? null
      const sel = getSelection()
      const range = sel?.rangeCount ? sel.getRangeAt(0) : null
      const line = range?.startContainer instanceof Element ? range.startContainer : range?.startContainer.parentElement
      const box = el?.getBoundingClientRect() ?? line?.getBoundingClientRect()
      return box ? { top: Math.round(box.top), bottom: Math.round(box.bottom), high: innerHeight, wide: document.documentElement.scrollWidth - innerWidth, scrolled: scrollY } : null
    })
  const seen = (box: Awaited<ReturnType<typeof caret>>) => box !== null && box.top >= 0 && box.bottom <= box.high && box.wide <= 0 && box.scrolled === 0
  const openFile = async (name: string) => {
    await button(page, "Open a file").click()
    const input = page.locator('input[aria-label="Open a file"]')
    await input.tap()
    await up()
    const box = await input.boundingBox()
    say(`quick open's field stays above the keyboard (${name})`, box !== null && box.y >= 0 && box.y + box.height <= 508, box)
    await shoot(page, `${ENGINE}-390-keys-quick-open-${name}`)
    await input.fill(name)
    await input.press("Enter")
    await input.waitFor({ state: "detached" })
    await page.setViewportSize(tall)
  }
  const edit = async () => {
    await button(page, "More").click()
    await page.getByRole("menuitemradio", { name: "Edit", exact: true }).or(page.getByRole("menuitem", { name: "Edit", exact: true })).filter({ visible: true }).first().click()
    await editor(page).waitFor()
  }
  const files = async () => {
    await button(page, "More").click()
    await page.getByText("Views", { exact: true }).filter({ visible: true }).last().click()
    await page.getByRole("menuitemradio", { name: "Files", exact: true }).or(page.getByRole("menuitem", { name: "Files", exact: true })).filter({ visible: true }).first().click()
    await field(page).waitFor()
  }
  await step("edit code", async () => {
    await openFile("keys.ts")
    await edit()
    const size = await editor(page).boundingBox()
    await page.locator("[data-text-editor]").filter({ visible: true }).tap({ position: { x: 120, y: 640 } })
    say("the lower half of the editor can be tapped", size !== null)
    await up()
    const first = await caret()
    await shoot(page, `${ENGINE}-390-keyboard-up`)
    say("the line tapped is above the keyboard before anything is typed", seen(first), first)
    await page.keyboard.type("x")
    await Bun.sleep(300)
    say("the line typed in is above the keyboard", seen(await caret()), await caret())
    await page.keyboard.press("ControlOrMeta+End")
    await page.keyboard.type("\nlast line")
    await Bun.sleep(300)
    say("so is the last line", seen(await caret()), await caret())
  })
  await step("a conflict with the keyboard up", async () => {
    await page.locator("[data-text-editor]").filter({ visible: true }).tap({ position: { x: 120, y: 300 } })
    await up()
    await page.keyboard.type("mine")
    await put("keys.ts", "theirs\n")
    await conflict(page).waitFor()
    const box = await conflict(page).boundingBox()
    say("the question is above the keyboard", box !== null && box.y >= 0 && box.y + box.height <= 508, box)
    const room = await page.locator("[data-text-editor]").filter({ visible: true }).boundingBox()
    say("and leaves room for the text", (room?.height ?? 0) > 120, room)
  })
  await step("search in files", async () => {
    await files()
    await field(page).tap()
    await up()
    await field(page).fill("gamma")
    const box = await field(page).boundingBox()
    say("the search field stays on screen", box !== null && box.y >= 0 && box.y + box.height <= 508, box)
    const list = page.locator("[data-hit]").first()
    await list.or(page.getByText(/No matches|matching/)).first().waitFor()
  })
  await step("edit a project document", async () => {
    await field(page).fill("")
    await list(page).getByRole("button", { name: "cross.md" }).tap()
    await page.getByRole("radio", { name: "Edit", exact: true }).filter({ visible: true }).tap()
    await editor(page).waitFor()
    await editor(page).tap()
    await page.keyboard.press("ControlOrMeta+End")
    await up()
    await page.keyboard.type("\nfrom the phone")
    await Bun.sleep(300)
    say("the last line of a document is above the keyboard", seen(await caret()), await caret())
    say("and is saved", await until(async () => (await onDisk("cross.md"))?.includes("from the phone") === true))
  })
  await context.close()
}

await walk(
  [
    ["wide", WIDE, walkOn(false)],
    ["narrow", PHONE, walkOn(true)],
    ["chat-wide", WIDE, chatOn(false)],
    ["chat-narrow", PHONE, chatOn(true)],
    ["doc-wide", WIDE, docOn(false)],
    ["doc-narrow", PHONE, docOn(true)],
    ["keys", PHONE, keys],
  ],
  {
    prepare: async (_, A) => {
      other = A
      const web = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks.find((task) => task.title === "Dark mode for settings page")
      docs = (api(home, ["doc-list", "--task-id", web?.id as string]) as { dir: string }).dir
      chat = await seedChat("Where the files are", (dir) => `Read [guide.md](${dir}/guide.md) and [code.ts](${dir}/code.ts:200), then [the fifth line](${dir}/guide.md:5) and [the plan](${docs}/cross.md).`)
      await mkdir(docs, { recursive: true })
      await writeFile(join(docs, "cross.md"), `# Cross plan\n\nSee [full path](${chat.dir}/code.ts) and [relative path](src/math.ts).\n\n${"More.\n\n".repeat(60)}`)
    },
  },
)

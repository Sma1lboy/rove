import { readFile } from "node:fs/promises"
import { basename } from "node:path"
import type { Browser, BrowserContext, BrowserContextOptions, Dialog, Locator, Page } from "@playwright/test"

export const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 } }
export const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }

export const until = async (ready: () => boolean | Promise<boolean>, ms = 12_000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await ready()) return true
  return ready()
}
export const bytes = async (path: string): Promise<string | null> => readFile(path, "latin1").catch(() => null)
export const utf8 = async (path: string): Promise<string | null> => readFile(path, "utf8").catch(() => null)
export const holds = (path: string, text: string, ms?: number) => until(async () => (await utf8(path)) === text, ms)

export const EDITOR = "[data-text-editor] .cm-content"
const PANEL = "section[data-kind='browser']"

const rowOf = (page: Page, task: string): Locator => {
  const wide = (page.viewportSize()?.width ?? 0) > 560
  return page.locator(`${wide ? "[data-rail-body] " : ""}[data-row='${task}']`).filter({ visible: true }).first()
}

export async function openSession(page: Page, task: string, inside: Locator): Promise<number> {
  const row = rowOf(page, task)
  await row.or(inside).first().waitFor()
  let last = ""
  let same = 0
  await until(async () => {
    if (await inside.isVisible()) return true
    const now = JSON.stringify(await row.boundingBox({ timeout: 500 }).catch(() => null))
    same = now === last ? same + 1 : 0
    last = now
    return same >= 5
  })
  const began = performance.now()
  if (!(await inside.isVisible()) && (await row.isVisible())) await row.click()
  return began
}

async function scene(page: Page, task: string, errors: readonly string[]): Promise<string> {
  const look = page.evaluate(
    ([task, editor, panel]) => {
      const seen = (what: string) => [...document.querySelectorAll<HTMLElement>(what)].filter((el) => el.checkVisibility())
      const picked = seen(`[data-row='${task}']`).some((el) => /(^| )bg-selected( |$)/.test(el.className)) || seen(panel as string).length > 0
      const said = seen("[role=alert], output[data-tone=error], [data-pick-encoding]").map((el) => el.innerText)
      const words = said.length > 0 ? said : seen(panel as string).map((el) => el.innerText)
      return `session chosen: ${picked ? "yes" : "no"}, editor in the page: ${document.querySelector(editor as string) ? "yes" : "no"}, it says: ${words.join(" | ").replace(/\s+/g, " ").slice(0, 200)}`
    },
    [task, EDITOR, PANEL] as const,
  )
  const said = await Promise.race([look.catch((err) => `the page is gone: ${String(err).split("\n")[0]}`), Bun.sleep(5_000).then(() => "the page does not answer")])
  return `${said}, page errors: ${errors.join(" | ").slice(0, 300) || "none"}`
}

export interface EditorPage {
  readonly page: Page
  readonly opened: number
  readonly text: () => Promise<string>
  readonly type: (text: string, at?: "End" | "Home") => Promise<void>
  readonly shows: (text: string, ms?: number) => Promise<boolean>
  readonly act: (name: string) => Promise<void>
  readonly conflict: (ms?: number) => Promise<boolean>
  readonly cut: (off: boolean) => Promise<void>
  readonly loseSaveAnswers: (lose: boolean) => () => number
  readonly reload: () => Promise<boolean>
}

export interface Target {
  readonly url: string
  readonly task: string
  readonly other: string
}

export async function openEditor(context: BrowserContext, at: Target, path: string, more?: Page): Promise<EditorPage> {
  const page = more ?? (await context.newPage())
  page.setDefaultTimeout(15_000)
  const errors: string[] = []
  page.on("pageerror", (err) => errors.push(err.message))
  page.on("crash", () => errors.push("the page crashed"))
  let off = false
  let losing = false
  const lost = new Set<unknown>()
  let dropped = 0
  let typedAt = 0
  let lastTyped = ""
  const live = new Set<{ close: () => Promise<void> }>()
  await page.routeWebSocket(/\/ws(\?|$)/, (ws) => {
    if (off) return void ws.close()
    const server = ws.connectToServer()
    ws.onMessage((message) => {
      const { id, op, args } = JSON.parse(String(message)) as { id?: unknown; op?: string; args?: { more?: true } }
      if (losing && op === "files.save" && !args?.more) lost.add(id)
      server.send(message)
    })
    server.onMessage((message) => {
      if (lost.size > 0 && lost.delete((JSON.parse(String(message)) as { id?: unknown }).id)) dropped++
      else ws.send(message)
    })
    live.add(ws)
  })
  await page.addInitScript(
    ([task, path]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      const tab = { id: "t1", urls: [`file:${path}`], at: 0 }
      const column = { kind: "browser", tabs: [tab], active: "t1", recent: ["t1"], next: 2 }
      localStorage.setItem("rove.web.panels", JSON.stringify({ [task as string]: { columns: [column], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${task}::tab-1`]: "browser" }))
      localStorage.setItem("rove.web.fileEditing", JSON.stringify({ [`${task}\0${path}`]: 1 }))
    },
    [at.task, basename(path)],
  )
  const editor = page.locator(EDITOR).filter({ visible: true })
  const bar = page.locator("[data-text-conflict]").filter({ visible: true })
  const ready = async () => {
    const began = await openSession(page, at.task, editor)
    const took = () => Math.round(performance.now() - began)
    await editor.waitFor().catch(async (err) => {
      const ms = took()
      throw new Error(`no editor after ${ms} ms, ${await scene(page, at.task, errors)}, ${String(err).split("\n")[0]}`)
    })
    return took()
  }
  const text = () => editor.innerText()
  if (!more) await page.goto(at.url)
  const opened = await ready()
  return {
    page,
    opened,
    text,
    async type(typed, key = "End") {
      await editor.click({ position: { x: 60, y: 12 } })
      await page.keyboard.press(`ControlOrMeta+${key}`)
      await page.keyboard.type(typed)
      typedAt = performance.now()
      lastTyped = typed
    },
    shows: (words, ms) => until(async () => (await editor.count()) > 0 && (await text()).includes(words), ms),
    act: (name) => bar.getByRole("button", { name, exact: true }).click(),
    conflict: (ms) => until(() => bar.isVisible(), ms),
    async cut(now) {
      off = now
      if (!now) return
      for (const ws of live) await ws.close()
      live.clear()
    },
    loseSaveAnswers(now) {
      losing = now
      return () => dropped
    },
    async reload() {
      let asked = false
      const notes = await page.locator("output[data-tone]").filter({ visible: true }).allInnerTexts().catch(() => ["?"])
      const ago = Math.round(performance.now() - typedAt)
      const chars = await editor.innerText().then((t) => t.length).catch(() => -1)
      const leave = (dialog: Dialog) => {
        asked ||= dialog.type() === "beforeunload"
        void dialog.accept().catch(() => {})
      }
      page.on("dialog", leave)
      await page.reload()
      page.off("dialog", leave)
      await ready()
      await Bun.sleep(3_000)
      console.log(`  reload ${basename(path)}: typed ${JSON.stringify(lastTyped)} ${ago} ms before, notes ${JSON.stringify(notes)}, asked ${asked}, now ${JSON.stringify((await text().catch(() => "?")).slice(0, 40))}, editor chars before ${chars}, notes now ${JSON.stringify(await page.locator("output[data-tone]").filter({ visible: true }).allInnerTexts().catch(() => ["?"]))}`)
      return asked
    },
  }
}

export type Check = (what: string, ok: boolean, detail?: unknown) => void
export interface Edge {
  readonly browser: Browser
  readonly at: Target
  readonly dir: string
  readonly check: Check
}

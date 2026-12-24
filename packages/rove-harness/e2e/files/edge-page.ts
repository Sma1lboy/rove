import { readFile } from "node:fs/promises"
import { basename } from "node:path"
import type { Browser, BrowserContext, BrowserContextOptions, Page } from "@playwright/test"

export const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 } }
export const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }

export const until = async (ready: () => boolean | Promise<boolean>, ms = 12_000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await ready()) return true
  return ready()
}
export const bytes = async (path: string): Promise<string | null> => readFile(path, "latin1").catch(() => null)
export const utf8 = async (path: string): Promise<string | null> => readFile(path, "utf8").catch(() => null)
export const holds = (path: string, text: string, ms?: number) => until(async () => (await utf8(path)) === text, ms)

export interface EditorPage {
  readonly page: Page
  readonly text: () => Promise<string>
  readonly type: (text: string, at?: "End" | "Home") => Promise<void>
  readonly shows: (text: string, ms?: number) => Promise<boolean>
  readonly act: (name: string) => Promise<void>
  readonly conflict: (ms?: number) => Promise<boolean>
  readonly cut: (off: boolean) => Promise<void>
  readonly cutAtSave: (when: "before" | "after") => () => boolean
  readonly loseSaveAnswers: (lose: boolean) => () => number
  readonly reload: () => Promise<void>
}

export interface Target {
  readonly url: string
  readonly task: string
  readonly other: string
}

export async function openEditor(context: BrowserContext, at: Target, path: string, more?: Page): Promise<EditorPage> {
  const page = more ?? (await context.newPage())
  page.setDefaultTimeout(15_000)
  let off = false
  let losing = false
  let atSave: "before" | "after" | null = null
  let wasCut = false
  let opened = 0
  let mine = false
  const lost = new Set<unknown>()
  let dropped = 0
  const live = new Set<{ close: () => Promise<void> }>()
  await page.routeWebSocket(/\/ws(\?|$)/, (ws) => {
    if (off) return void ws.close()
    opened++
    if (opened > 1) console.log(`  ${mine ? "REOPENED" : "DROPPED"} ${basename(path)} open=${opened}`)
    mine = false
    const server = ws.connectToServer()
    ws.onMessage((message) => {
      const { id, op, args } = JSON.parse(String(message)) as { id?: unknown; op?: string; args?: { more?: true } }
      if (losing && op === "files.save" && !args?.more) lost.add(id)
      if (atSave && op === "files.save" && !args?.more) {
        if (atSave === "after") server.send(message)
        atSave = null
        off = true
        mine = true
        wasCut = true
        setTimeout(() => void Promise.all([...live].map((one) => one.close())).then(() => live.clear()), 20)
        return
      }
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
  const editor = page.locator("[data-text-editor] .cm-content").filter({ visible: true })
  const bar = page.locator("[data-text-conflict]").filter({ visible: true })
  const ready = async () => {
    const wide = (page.viewportSize()?.width ?? 0) > 560
    const row = page.locator(`${wide ? "[data-rail-body] " : ""}[data-row='${at.task}']`).filter({ visible: true }).first()
    await row.or(editor).first().waitFor()
    if (!(await editor.isVisible())) await row.click()
    await editor.waitFor()
  }
  const text = () => editor.innerText()
  if (!more) await page.goto(at.url)
  await ready()
  return {
    page,
    text,
    async type(typed, key = "End") {
      await editor.click({ position: { x: 60, y: 12 } })
      await page.keyboard.press(`ControlOrMeta+${key}`)
      await page.keyboard.type(typed)
    },
    shows: (words, ms) => until(async () => (await editor.count()) > 0 && (await text()).includes(words), ms),
    act: (name) => bar.getByRole("button", { name, exact: true }).click(),
    conflict: (ms) => until(() => bar.isVisible(), ms),
    async cut(now) {
      off = now
      if (!now) return
      mine = true
      for (const ws of live) await ws.close()
      live.clear()
    },
    cutAtSave(when) {
      atSave = when
      return () => wasCut
    },
    loseSaveAnswers(now) {
      losing = now
      return () => dropped
    },
    async reload() {
      await page.reload()
      await ready()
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

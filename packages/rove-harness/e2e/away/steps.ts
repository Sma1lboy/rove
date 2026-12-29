import { resolve } from "node:path"
import type { Page } from "@playwright/test"
import { say } from "./fixture.ts"
import { type Engine, type Run, type Viewport, chat, chatCount, chatShows, must, row, send, typedCount, until } from "./harness.ts"

export interface Scenario {
  readonly id: string
  readonly viewport: Viewport
  readonly engine: Engine
  readonly ci: boolean
  readonly relay?: boolean
  readonly body: (run: Run) => Promise<void>
}

export const A = "Page the audit log"
export const B = "Tidy the README"
export const WEB_DIST = resolve(import.meta.dirname, "../../../rove-web/dist")

export async function go(page: Page, title: string): Promise<void> {
  await row(page, title).click()
  const toggle = page.locator("button:has(svg.tabler-icon-message-circle), [data-block-tab^='chat:']:has(svg.tabler-icon-message-circle)").filter({ visible: true }).first()
  const shown = page.locator('[data-tp-part="transcript"]').filter({ visible: true })
  if (!(await until(async () => (await shown.count()) > 0, 3000))) await toggle.click()
}

export async function openChat(run: Run, title: string): Promise<void> {
  await run.step(`open ${title}`, async () => {
    await go(run.page, title)
    await chatShows(run.page, `First answer in ${title}`)
  })
}

export async function sendOnce(run: Run, title: string, text: string): Promise<void> {
  const c = chat(run.w, title)
  await run.step(`send "${text}"`, () => send(run.page, text))
  await run.step(`"${text}" reaches the engine once`, async () => {
    must(await until(async () => (await typedCount(c, text)) >= 1), "the message never reached the engine")
    await Bun.sleep(1500)
    const n = await typedCount(c, text)
    must(n === 1, `the engine got it ${n} times`)
  })
  await run.step(`"${text}" shows once in the chat`, async () => {
    await chatShows(run.page, text)
    await Bun.sleep(500)
    const n = await chatCount(run.page, text)
    must(n === 1, `the chat shows it ${n} times`)
  })
}

export async function missed(run: Run, tag: string): Promise<void> {
  await say(chat(run.w, A), "assistant", `${tag}: reply to A while away`)
  await say(chat(run.w, B), "assistant", `${tag}: reply to B while away`)
}

export async function caughtUp(run: Run, tag: string, ms?: number): Promise<void> {
  await run.step("the open chat shows what came while away", () => chatShows(run.page, `${tag}: reply to A while away`, ms), ms)
  await run.step(`switching to ${B} shows its missed reply`, async () => {
    await go(run.page, B)
    await chatShows(run.page, `${tag}: reply to B while away`)
  })
  await run.step(`back to ${A}, it still has its reply`, async () => {
    await go(run.page, A)
    await chatShows(run.page, `${tag}: reply to A while away`)
  })
}

export async function toList(run: Run): Promise<void> {
  if (run.page.viewportSize()!.width > 560) return
  await run.step("back to the list", async () => {
    await run.page.getByRole("button", { name: "Sessions", exact: true }).filter({ visible: true }).first().click()
  })
}

export async function phoneCaughtUp(run: Run, tag: string, ms?: number): Promise<void> {
  await run.step("the open chat shows what came while away", () => chatShows(run.page, `${tag}: reply to A while away`, ms), ms)
  await toList(run)
  await run.step(`opening ${B} shows its missed reply`, async () => {
    await go(run.page, B)
    await chatShows(run.page, `${tag}: reply to B while away`)
  })
}


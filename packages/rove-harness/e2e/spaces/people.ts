import { join } from "node:path"
import { type Browser, type BrowserContext, type FrameLocator, type Page, chromium } from "@playwright/test"
import { en } from "../../../rove-web/src/i18n/catalogs/en.ts"
import type { Card } from "./board.ts"

export interface Person {
  readonly who: string
  readonly page: Page
  readonly board: FrameLocator
}
export interface Look {
  readonly browser: Browser
  readonly phone: boolean
}

export const until = async (ask: () => Promise<boolean>, ms = 15_000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) if (await ask().catch(() => false)) return true
  return false
}
export function say(key: string): string {
  const found = key.split(".").reduce<unknown>((at, part) => (at as Record<string, unknown> | undefined)?.[part], en)
  if (typeof found !== "string") throw new Error(`Rove has no text called ${key}`)
  return found
}

const boardIn = (page: Page) => page.frameLocator("iframe[data-space-seen]").frameLocator("iframe")

export async function context({ browser, phone }: Look): Promise<BrowserContext> {
  const made = await browser.newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: browser.browserType() === chromium }
      : { viewport: { width: 1440, height: 900 } },
  )
  made.setDefaultTimeout(20_000)
  return made
}

export async function enter(page: Page, phone: boolean, title: string, space: string) {
  if (!phone) return page.getByText(title, { exact: true }).filter({ visible: true }).first().click()
  await page.locator('[data-phone-tabs] [data-tab="more"]').click()
  await page.locator(`[data-more-row="space:${space}"]`).click()
}

export async function openAsOwner(look: Look, url: string, title: string, space: string, from?: BrowserContext): Promise<Person> {
  const page = await (from ?? (await context(look))).newPage()
  await page.goto(url)
  await enter(page, look.phone, title, space)
  return { who: "owner", page, board: boardIn(page) }
}

export async function keepWhatArrives(from: BrowserContext) {
  await from.addInitScript(() => {
    const parse = JSON.parse
    const heard: string[] = []
    Object.assign(window, { heard })
    JSON.parse = (text, reviver) => {
      heard.push(String(text))
      return parse(text, reviver)
    }
  })
}
export const arrivedWith = ({ page }: Person, words: readonly string[]) =>
  page.evaluate((words) => {
    const { heard } = window as unknown as { heard: string[] }
    const found = words.flatMap((word) => {
      const text = heard.find((one) => one.toLowerCase().includes(word.toLowerCase()))
      const at = text?.toLowerCase().indexOf(word.toLowerCase()) ?? 0
      return text === undefined ? [] : [`${word}: ${text.slice(Math.max(0, at - 80), at + word.length + 20)}`]
    })
    return { messages: heard.length, found }
  }, words)
export const onTopOf = async (person: Person, card: Card) => {
  const box = await cardOf(person, card).boundingBox()
  return person.page.evaluate(
    ([x, y]) => document.elementsFromPoint(x ?? 0, y ?? 0).slice(0, 4).map((el) => `${el.tagName}#${el.id}`),
    [(box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + 20],
  )
}

export async function openAsGuest(look: Look, url: string, name: string, from?: BrowserContext): Promise<Person> {
  const page = await (from ?? (await context(look))).newPage()
  await page.goto(url)
  await page.getByPlaceholder(say("guest.namePlaceholder")).fill(name)
  await page.getByRole("button", { name: say("spaces.guest.enter"), exact: true }).click()
  return { who: name, page, board: boardIn(page) }
}

const cardOf = ({ board }: Person, card: Card) => board.locator(`[data-card="${card}"]`)

export const columnOf = (person: Person, card: Card) =>
  cardOf(person, card).evaluate((el) => (el.closest("[data-column]") as HTMLElement).dataset.column ?? "")
export const byOf = (person: Person, card: Card) => cardOf(person, card).locator("[data-by]").innerText()
export const columnsOf = ({ board }: Person) => board.locator("h2").allInnerTexts()
export const noteOf = ({ board }: Person) => board.locator("#note").innerText()

export const linkRow = ({ page }: Person, role: "view" | "operate") => page.locator(`[data-share-row="${role}"]`)
export async function stopLink(owner: Person, role: "view" | "operate"): Promise<void> {
  const stop = { name: say("share.stop"), exact: true }
  await linkRow(owner, role).getByRole("button", stop).click()
  await owner.page.getByRole("button", stop).last().click()
}
export const openShare = ({ page }: Person) =>
  page
    .getByRole("button", { name: new RegExp(`^(${say("spaces.share.button")}|${say("spaces.share.title")})$`) })
    .filter({ visible: true })
    .first()
    .click()

export async function share(owner: Person, role: "view" | "operate", button = "guest.copy"): Promise<string> {
  const { page } = owner
  await page.locator(`[data-role="${role}"]`).click()
  await page.locator(`[data-share-go="${role}"]`).filter({ hasText: say(button) }).click()
  const link = page.locator(`[data-share-created="${role}"] input`)
  await until(async () => (await link.inputValue()).startsWith("http"))
  return link.inputValue()
}

export async function pickUp(person: Person, card: Card, column: string): Promise<() => Promise<void>> {
  const { page, board } = person
  const from = await cardOf(person, card).boundingBox()
  const to = await board.locator(`[data-column="${column}"]`).boundingBox()
  if (!from || !to) throw new Error(`${person.who}: ${card} or ${column} is not on screen`)
  await page.mouse.move(from.x + from.width / 2, from.y + 20)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + 60, { steps: 8 })
  return () => page.mouse.up()
}

export const drag = async (person: Person, card: Card, column: string) => (await pickUp(person, card, column))()

export const shot = ({ page }: Person, out: string, name: string) =>
  page.screenshot({ path: join(out, `${name.replace(/\W+/g, "-")}.png`), timeout: 10_000 }).catch(() => {})

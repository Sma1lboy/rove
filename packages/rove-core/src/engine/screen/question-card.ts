import type { ScreenMenu, ScreenRow } from "../../types/screen-chat.ts"
import { ownWordsAt } from "../adapters/claude-code-local/screen-chat-menu.ts"
import { encodePaste } from "../session/paste-readiness.ts"
import { screenChatParser } from "./screen-chat.ts"

export const menuOnScreen = (protocol: string | undefined, rows: readonly ScreenRow[]): ScreenMenu | null =>
  screenChatParser(protocol)?.(rows).menu ?? null

export const isReview = (menu: ScreenMenu): boolean => menu.tabs?.at(-1)?.current === true

export const takesSeveral = (menu: ScreenMenu): boolean => menu.options[0]?.checked !== undefined

export const choicesOf = (menu: ScreenMenu): ScreenMenu["options"] =>
  menu.options.slice(0, isReview(menu) ? 1 : ownWordsAt(menu.options))

const DRAWN_APART = /[\s\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\p{M}\p{Cf}]/gu

export function cardName(menu: ScreenMenu): string {
  const options = menu.question ? choicesOf(menu) : menu.options
  const tabs = menu.tabs && [menu.tabs.findIndex((tab) => tab.current), ...menu.tabs.map((tab) => tab.label)]
  const parts = [menu.title, tabs, menu.body, options.map(({ label }) => label)]
  return JSON.stringify(parts).replace(DRAWN_APART, "")
}

export function ownAnswerKeys(menu: ScreenMenu, words: string): string {
  const arrows = menu.options[ownWordsAt(menu.options)]?.keys.slice(0, -1) ?? ""
  return `${arrows}${encodePaste(words, true)}\r`
}

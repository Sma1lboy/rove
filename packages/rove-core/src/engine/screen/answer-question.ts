import { createHash } from "node:crypto"
import type { PtyWriteResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { ApiError } from "../../lib/pure/api-error.ts"
import type { ScreenMenu } from "../../types/screen-chat.ts"
import type { VendorId } from "../../types/vendor.ts"
import { ownWordsAt } from "../adapters/claude-code-local/screen-chat-menu.ts"
import { sessionProtocol } from "../core/engine-presets.ts"
import { withHostDelivery } from "../session/delivery-lock.ts"
import { type SeenScreen, hostedScreenSeen } from "../session/hosted-screen-readiness.ts"
import type { HostedSessionRpc } from "../session/hosted-session-host.ts"
import { choicesOf, isReview, menuOnScreen, ownAnswerKeys, takesSeveral } from "./question-card.ts"

const LOOK_MS = 100
const STILL_MS = 1_000
const LIMIT_MS = 10_000
const MEASURED_WORDS = 1_700

export interface OpenQuestion {
  readonly id: string
  readonly question: string
  readonly body?: readonly string[]
  readonly options: readonly { readonly key: string; readonly label: string; readonly detail?: string }[]
  readonly several?: true
}

export interface QuestionAnswer {
  readonly id: string
  readonly options: readonly string[]
  readonly text?: string
}

interface Look {
  readonly seen: SeenScreen
  readonly menu: ScreenMenu
}

const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, LOOK_MS))

export const questionError = {
  none: () => new ApiError("no question card is open in this session", "NO_QUESTION"),
  other: () =>
    new ApiError(
      "this session shows something that is not a question card, or Rove cannot tell; only the user can answer it, in the session's terminal or on its page",
      "NOT_A_QUESTION",
    ),
  changed: () =>
    new ApiError("nothing was answered: another question is open now, or somebody is answering", "QUESTION_CHANGED"),
  option: (why: string) => new ApiError(`nothing was answered: ${why}`, "BAD_OPTION"),
  unsure: () =>
    new ApiError(
      "the answer was typed, but the card did not change; look at the session before trying again",
      "UNCONFIRMED",
    ),
}

function textOf(menu: ScreenMenu): string {
  const options = menu.question ? choicesOf(menu) : menu.options
  const parts = [menu.title, menu.tabs?.map((tab) => tab.label), menu.body, options.map(({ label }) => label)]
  return `q-${createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 12)}`
}

export const cardId = (menu: ScreenMenu, handAt = 0): string => `${textOf(menu)}-${handAt.toString(36)}`

const described = ({ menu, seen }: Look): OpenQuestion => ({
  id: cardId(menu, seen.handAt),
  question: menu.title,
  ...(menu.body.length > 0 ? { body: menu.body } : {}),
  options: choicesOf(menu).map(({ label, detail }, i) => ({
    key: String(i + 1),
    label,
    ...(detail ? { detail } : {}),
  })),
  ...(takesSeveral(menu) ? { several: true } : {}),
})

export const stateOf = (menu: ScreenMenu): string =>
  JSON.stringify([textOf(menu), menu.tabs?.map(({ current }) => current), menu.options.map(({ checked }) => checked)])

export const untouched = ({ handAt = 0 }: SeenScreen): boolean => Date.now() - handAt >= STILL_MS

function checkWords(text: string): string {
  const words = text.replace(/\r\n?/g, "\n").trim()
  if (!words) throw questionError.option("--text is empty")
  if (/[^\P{Cc}\n]/u.test(words)) throw questionError.option("--text holds a tab or a control character")
  if (words.length > MEASURED_WORDS)
    throw questionError.option(
      `--text is longer than ${MEASURED_WORDS} characters, which this card is not known to take`,
    )
  return words
}

function nextKeys(menu: ScreenMenu, answer: QuestionAnswer, typed: boolean): string {
  const choices = choicesOf(menu)
  const wanted = answer.options.map((key) => {
    const at = choices.findIndex((_, i) => String(i + 1) === key)
    if (at === -1) throw questionError.option(`--option ${key} is not one of the card's options`)
    return at
  })
  if (isReview(menu)) {
    if (answer.text !== undefined) throw questionError.option("this step only sends the answers, with --option 1")
    if (menu.body.some((line) => /:\s+Not answered$/.test(line)))
      throw questionError.option("a question before this one has no answer yet")
    return choices[0]?.keys as string
  }
  const own = menu.options[ownWordsAt(menu.options)]
  if (!takesSeveral(menu)) {
    if (wanted.length + (answer.text === undefined ? 0 : 1) !== 1)
      throw questionError.option("this question takes one answer: one --option, or --text")
    return answer.text === undefined ? (choices[wanted[0] as number]?.keys as string) : ownAnswerKeys(menu, answer.text)
  }
  if (own?.checked && !typed)
    throw new ApiError("nothing was answered: somebody already wrote their own words in this card", "ENGINE_DRAFT")
  const wrong = choices.find(({ checked }, i) => checked !== wanted.includes(i))
  if (wrong) return wrong.keys
  if (answer.text !== undefined && !own?.checked) return ownAnswerKeys(menu, answer.text)
  return menu.options.at(-1)?.keys as string
}

export async function readQuestion(
  rpc: HostedSessionRpc,
  key: string,
  vendor: VendorId | undefined,
): Promise<OpenQuestion> {
  const until = Date.now() + LIMIT_MS
  while (Date.now() < until) {
    const seen = await hostedScreenSeen(rpc, key)
    const menu = questionIn(vendor, seen)
    if (seen && untouched(seen)) return described({ seen, menu })
    await pause()
  }
  throw questionError.changed()
}

function questionIn(vendor: VendorId | undefined, seen: SeenScreen | null): ScreenMenu {
  const menu = seen && menuOnScreen(sessionProtocol(vendor), seen.rows)
  if (!menu) throw questionError.none()
  if (!menu.question) throw questionError.other()
  return menu
}

export async function answerOnScreen(
  rpc: HostedSessionRpc,
  key: string,
  vendor: VendorId | undefined,
  given: QuestionAnswer,
): Promise<{ readonly next?: OpenQuestion }> {
  const answer = given.text === undefined ? given : { ...given, text: checkWords(given.text) }
  const text = answer.id.slice(0, answer.id.lastIndexOf("-"))
  let mine: PtyWriteResult | undefined
  const settled = async (): Promise<Look> => {
    let last: SeenScreen | undefined
    const until = Date.now() + LIMIT_MS
    while (Date.now() < until) {
      const seen = await hostedScreenSeen(rpc, key)
      const menu = questionIn(vendor, seen)
      if (!seen || seen.inputAt === undefined || seen.handAt === undefined)
        throw new ApiError("Rove's terminal host is older than this command; restart Rove and try again", "UNSUPPORTED")
      if (mine ? seen.handAt !== mine.handAt || textOf(menu) !== text : cardId(menu, seen.handAt) !== answer.id)
        throw questionError.changed()
      const quiet = seen.inputAt === mine?.inputAt || Date.now() - seen.inputAt >= STILL_MS
      if (quiet && last?.offset === seen.offset && last.inputAt === seen.inputAt) return { seen, menu }
      last = seen
      await pause()
    }
    throw questionError.changed()
  }
  const changedFrom = async (state: string): Promise<Look | null> => {
    const end = Date.now() + LIMIT_MS
    while (Date.now() < end) {
      const seen = await hostedScreenSeen(rpc, key)
      const menu = seen && menuOnScreen(sessionProtocol(vendor), seen.rows)
      if (!seen || !menu?.question) return null
      if (stateOf(menu) !== state) return { seen, menu }
      await pause()
    }
    throw questionError.unsure()
  }
  return withHostDelivery(key, async () => {
    const until = Date.now() + 3 * LIMIT_MS
    while (Date.now() < until) {
      const { seen, menu } = await settled()
      const sent = await rpc.request<PtyWriteResult>("pty.writeIf", {
        key,
        data: nextKeys(menu, answer, mine !== undefined),
        offset: seen.offset,
        inputAt: seen.inputAt,
      })
      if (!sent.written) continue
      mine = sent
      const now = await changedFrom(stateOf(menu))
      if (now && textOf(now.menu) === text) continue
      return now ? { next: described(now) } : {}
    }
    throw questionError.changed()
  })
}

import { BOT_CHECKIN, BOT_WAKE } from "../../bots/store.ts"
import { type BotReact, newMessageId, tagMessage } from "../../cards/react.ts"
import type { LiveReact } from "./live.ts"

const FROM_ROVE = /^\s*(?:\/|\[(?:ROVE|Rove)\b)/

export const fromOwner = (text: string): boolean =>
  !FROM_ROVE.test(text) && !text.startsWith(BOT_WAKE) && !text.includes(BOT_CHECKIN)

export interface MessageIds {
  give(text: string, sent: string, opens: boolean, waiting?: string): string
  read(waiting: string): void
  answered(): void
  landing(reacts: readonly BotReact[]): readonly LiveReact[]
}

export const NO_IDS: MessageIds = {
  give: (_text, sent) => sent,
  read: () => {},
  answered: () => {},
  landing: (reacts) => reacts,
}

export function messageIds(onOwner: () => void = () => {}): MessageIds {
  const waits = new Map<string, string | undefined>()
  let started: string | undefined
  let said = true
  const takes = (id: string | undefined, opens: boolean): void => {
    if (opens || said || !started || !id) started = id
    said = false
  }
  return {
    give(text, sent, opens, waiting) {
      const id = fromOwner(text) ? newMessageId() : undefined
      if (id) onOwner()
      if (waiting === undefined) takes(id, opens)
      else waits.set(waiting, id)
      return id ? tagMessage(id, sent) : sent
    },
    read(waiting) {
      if (waits.has(waiting)) takes(waits.get(waiting), false)
      waits.delete(waiting)
    },
    answered() {
      said = true
    },
    landing: (reacts) =>
      reacts.flatMap((react) => {
        const to = react.to ?? (react.quote ? undefined : started)
        return to ? [{ emoji: react.emoji, to, at: Date.now() }] : []
      }),
  }
}

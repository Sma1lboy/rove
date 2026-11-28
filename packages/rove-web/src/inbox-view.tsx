/**
 * The Inbox dialog (TUI `AttentionInboxPane`): ATTENTION = pending episodes
 * from the daemon, RECENT = sessions this browser opened. ↑/↓ or j/k move,
 * Enter or click opens (and acks the episode), `d` acks without opening, `[ ack all ]` acks every one.
 */

import { useEffect, useRef, useState } from "react"
import { DialogShell } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import { type Card, useInbox } from "./inbox-data.ts"
import { InboxPeek } from "./inbox-peek.tsx"
import { InboxSheet } from "./inbox-sheet.tsx"
import { compactAge, inboxBadge } from "./inbox.ts"
import { useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { Button } from "./ui/button.tsx"
import { Legend } from "./ui/legend.tsx"
import {
  DIALOG_BODY,
  INBOX_ACTIONS,
  INBOX_ACTIONS_REST,
  INBOX_AGE,
  INBOX_BADGE,
  INBOX_CARD,
  INBOX_CARDS,
  INBOX_CARD_MAIN,
  INBOX_CARD_ON,
  INBOX_HINTS,
  INBOX_HINTS_ROW,
  INBOX_KICKER,
  INBOX_LINE,
  INBOX_SUB,
  INBOX_TITLE,
} from "./ui/overlay.ts"
import { rowClass } from "./ui/row.ts"
import { KICKER } from "./ui/text.ts"
import { TONE_CLASS } from "./ui/tone.ts"

/** A phone gets its own sheet (inbox-sheet.tsx); the rows and what they do are shared (inbox-data.ts). */
export function InboxDialog({ model }: { model: AppModel }) {
  return useNarrow() ? <InboxSheet model={model} /> : <InboxDesk model={model} />
}

function InboxDesk({ model }: { model: AppModel }) {
  useLocale()
  const { attention, recent, cards, now, open, ack, ackAll, peekOf } = useInbox(model)
  const list = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(0)
  const [peeked, setPeeked] = useState<string | null>(null)
  const current = cards[Math.min(index, cards.length - 1)]

  // Only the keys scroll: a pointer over a half-shown row must not pull the list under it.
  const keyed = useRef(false)
  const move = (by: number) => {
    keyed.current = true
    setIndex((i) => Math.max(0, Math.min(cards.length - 1, i + by)))
  }
  useEffect(() => {
    if (keyed.current) list.current?.querySelectorAll("li")[index]?.scrollIntoView({ block: "nearest" })
    keyed.current = false
  }, [index])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A reply field takes its own keys: typing j or d there moves or clears nothing.
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea")) return
      if (e.key === "ArrowDown" || e.key === "j") move(1)
      else if (e.key === "ArrowUp" || e.key === "k") move(-1)
      else if (e.key === "Enter" && current) open(current)
      else if (e.key === "d" && current) ack(current)
      else if (e.key === "D") ackAll()
      else return
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  const renderCard = (card: Card) => {
    const badge = card.attention ? inboxBadge(card.attention.state) : null
    const active = card === current
    const peek = peekOf(card)
    const peeking = !!peek && peeked === peek.id
    return (
      <li key={card.key}>
        <div
          className={`${INBOX_CARD} ${active ? INBOX_CARD_ON : ""}`}
          onMouseEnter={() => setIndex(cards.indexOf(card))}
        >
          <button
            type="button"
            className={`${rowClass({ selected: active })} ${INBOX_CARD_MAIN}`}
            onClick={() => open(card)}
          >
            <span className={INBOX_LINE}>
              <span className={INBOX_TITLE}>{card.identity}</span>
              <span className={INBOX_SUB}>{card.subtitle}</span>
              {badge && (
                // Done is history, not a call to act: it stays quiet.
                <span className={`${INBOX_BADGE} ${badge.tone === "success" ? "text-subtle" : TONE_CLASS[badge.tone]}`}>
                  {badge.glyph} {t(badge.stateKey)}
                </span>
              )}
              <span className={INBOX_AGE}>{compactAge(now - card.at)}</span>
            </span>
          </button>
          <span className={`${INBOX_ACTIONS} ${active || peeking ? "" : INBOX_ACTIONS_REST}`}>
            {peek && (
              <Button aria-expanded={peeking} onClick={() => setPeeked(peeking ? null : peek.id)}>
                {peeking ? t("inbox.hide") : t("inbox.reply")}
              </Button>
            )}
            {card.attention && <Button onClick={() => ack(card)}>{t("inbox.ack")}</Button>}
          </span>
        </div>
        {peeking && card.taskId && (
          <InboxPeek
            model={model}
            taskId={card.taskId}
            tabId={peek.tabId}
            mode={peek.mode}
            gate={peek.gate}
            onOpenTab={() => open(card)}
          />
        )}
      </li>
    )
  }

  return (
    <DialogShell title={t("inbox.title")} wide>
      <div ref={list} className={DIALOG_BODY}>
        <div className={INBOX_HINTS_ROW}>
          <p className={`${KICKER} text-muted ${INBOX_HINTS} touch:hidden!`}>
            <Legend text={t("inbox.hints")} />
          </p>
          {attention.length > 0 && (
            <span className={INBOX_ACTIONS}>
              <Button onClick={ackAll}>{t("inbox.ackAll")}</Button>
            </span>
          )}
        </div>
        <h2 className={`${KICKER} text-muted ${INBOX_KICKER}`}>{t("inbox.attention")}</h2>
        {attention.length === 0 ? (
          <p className="mono text-muted">{t("inbox.empty")}</p>
        ) : (
          <ul className={INBOX_CARDS}>{attention.map(renderCard)}</ul>
        )}
        {recent.length > 0 && (
          <>
            <h2 className={`${KICKER} text-muted ${INBOX_KICKER}`}>{t("inbox.recent")}</h2>
            <ul className={INBOX_CARDS}>{recent.map(renderCard)}</ul>
          </>
        )}
      </div>
    </DialogShell>
  )
}

/**
 * The Inbox dialog (TUI `AttentionInboxPane`): ATTENTION = pending episodes
 * from the daemon, RECENT = sessions this browser opened. ↑/↓ or j/k move,
 * Enter or click opens (and acks the episode), `d` acks without opening, Ack all acks every one. A row under
 * the pointer swaps its age for reply and ack; its right-click menu carries the same.
 */

import { useEffect, useRef, useState } from "react"
import { DialogShell } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import { type Card, useInbox } from "./inbox-data.ts"
import { Icon, InboxPeek } from "./inbox-peek.tsx"
import { InboxSheet } from "./inbox-sheet.tsx"
import { compactAge, inboxBadge } from "./inbox.ts"
import { useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { menu } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Legend } from "./ui/legend.tsx"
import {
  DIALOG_BODY,
  INBOX_ACTIONS,
  INBOX_ACTIONS_REST,
  INBOX_AGE,
  INBOX_AGE_YIELDS,
  INBOX_BADGE,
  INBOX_CARD,
  INBOX_CARDS,
  INBOX_CARD_MAIN,
  INBOX_HINTS,
  INBOX_HINTS_ROW,
  INBOX_KICKER,
  INBOX_LABEL,
  INBOX_SUB,
  INBOX_TEXT,
} from "./ui/overlay.ts"
import { GLYPH, rowClass } from "./ui/row.ts"
import { KICKER } from "./ui/text.ts"
import { TONE_CLASS } from "./ui/tone.ts"

/** A phone gets its own sheet (inbox-sheet.tsx); the rows and what they do are shared (inbox-data.ts). */
export function InboxDialog({ model }: { model: AppModel }) {
  return useNarrow() ? <InboxSheet model={model} /> : <InboxDesk model={model} />
}

function InboxDesk({ model }: { model: AppModel }) {
  useLocale()
  const { attention, recent, cards, now, open, ack, ackAll, peekOf, menuOf } = useInbox(model)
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
    // Done is history, not a call to act: its mark stays quiet and its word is left out.
    const done = badge?.tone === "success"
    const active = card === current
    const peek = peekOf(card)
    const peeking = !!peek && peeked === peek.id
    const acts = !!peek || !!card.attention
    return (
      <li key={card.key}>
        <div
          className={INBOX_CARD}
          onMouseEnter={() => setIndex(cards.indexOf(card))}
          onContextMenu={(e) => {
            e.preventDefault()
            const items = menuOf(card, (p) => setPeeked(p.id))
            menu.set({ x: e.clientX, y: e.clientY, target: e.currentTarget, items })
          }}
        >
          <button
            type="button"
            className={`${rowClass({ selected: active })} ${INBOX_CARD_MAIN}`}
            onClick={() => open(card)}
          >
            <span
              className={`${GLYPH} ${badge && !done ? TONE_CLASS[badge.tone] : "text-subtle"}`}
              title={badge ? t(badge.stateKey) : undefined}
            >
              {badge?.glyph}
            </span>
            <span className={INBOX_TEXT}>
              <span className={INBOX_LABEL}>{card.label}</span>
              <span className={INBOX_SUB}>{[card.project, card.subtitle].filter(Boolean).join(" · ")}</span>
            </span>
            {badge && !done && <span className={`${INBOX_BADGE} ${TONE_CLASS[badge.tone]}`}>{t(badge.stateKey)}</span>}
            <span className={`${INBOX_AGE} ${peeking ? "invisible" : acts ? INBOX_AGE_YIELDS : ""}`}>
              {compactAge(now - card.at)}
            </span>
          </button>
          {acts && (
            <span className={`${INBOX_ACTIONS} ${peeking ? "" : INBOX_ACTIONS_REST}`}>
              {peek && (
                <Button
                  variant={peeking ? "iconOn" : "icon"}
                  aria-label={t("inbox.phone.reply")}
                  title={t("inbox.phone.reply")}
                  aria-expanded={peeking}
                  onClick={() => setPeeked(peeking ? null : peek.id)}
                >
                  <Icon d="M6.5 4 3 7.5 6.5 11M3 7.5h6.5a3.5 3.5 0 0 1 3.5 3.5v1" />
                </Button>
              )}
              {card.attention && (
                <Button
                  variant="icon"
                  aria-label={t("inbox.phone.ack")}
                  title={t("inbox.phone.ack")}
                  onClick={() => ack(card)}
                >
                  <Icon d="M3.5 8.5 6.5 11.5 12.5 4.5" />
                </Button>
              )}
            </span>
          )}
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
            <Button variant="pill" onClick={ackAll}>
              {t("inbox.phone.ackAll")}
            </Button>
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

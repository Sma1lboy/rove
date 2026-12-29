import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { askingToDiscard } from "@sma1lboy/rove-ui/dialog.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Legend } from "@sma1lboy/rove-ui/legend.tsx"
import { useEffect, useRef, useState } from "react"
import { BotAvatar } from "../bot-avatar.tsx"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { menu } from "../ui.ts"
import { BOT_AVATAR_INLINE } from "../ui/chat/bot.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { KICKER } from "../ui/controls/text.ts"
import {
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
  INBOX_UNREAD,
} from "../ui/pages/inbox.ts"
import { GLYPH, rowClass } from "../ui/rail/row.ts"
import { PageEmpty } from "../ui/shell/page-frame.tsx"
import { TONE_CLASS } from "../ui/status/tone.ts"
import { type Card, PEEK_LABEL, cursorAt, useInbox } from "./inbox-data.ts"
import { InboxInterrupted } from "./inbox-interrupted.tsx"
import { InboxBotFilter } from "./inbox-page.tsx"
import { InboxPeek } from "./inbox-peek.tsx"
import { compactAge, inboxBadge } from "./inbox.ts"

export { InboxPage } from "./inbox-page.tsx"

export function InboxDialog({ model, botId }: { model: AppModel; botId?: string }) {
  const [bot, setBot] = useState(botId)
  return <InboxDesk model={model} botId={bot} onClearBot={() => setBot(undefined)} />
}

function focusRow(list: HTMLElement | null, at: number): void {
  const item = list?.querySelectorAll("li")[at]
  item?.scrollIntoView({ block: "nearest" })
  item?.querySelector<HTMLButtonElement>("[data-inbox-main]")?.focus({ preventScroll: true })
}

function InboxDesk({ model, botId, onClearBot }: { model: AppModel; botId?: string; onClearBot: () => void }) {
  useLocale()
  const restoreFocus = useRef(true)
  const {
    filterBot,
    attention,
    groups,
    canHandle,
    later,
    laterLabel,
    active: pending,
    recent,
    cards,
    now,
    open,
    ack,
    ackAll,
    replied,
    answerFirst,
    peekOf,
    menuOf,
    openTab,
    peeked,
    closePeek,
    togglePeek,
  } = useInbox(model, botId, {
    onNavigate: () => {
      restoreFocus.current = false
    },
  })
  const list = useRef<HTMLDivElement>(null)
  const [cursor, setCursor] = useState<{ readonly key: string; readonly at: number } | null>(null)
  const [confirming, setConfirming] = useState(false)
  const clamped = cursorAt(cards, cursor)
  const current = cards[clamped]
  const setIndex = (at: number) => setCursor(cards[at] ? { key: cards[at].key, at } : null)
  if (current && (cursor?.key !== current.key || cursor.at !== clamped)) setIndex(clamped)

  const keyed = useRef(false)
  const ignoreHover = useRef(false)
  const move = (by: number) => {
    if (cards.length === 0) return
    keyed.current = true
    ignoreHover.current = true
    if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur()
    setIndex(Math.max(0, Math.min(cards.length - 1, clamped + by)))
  }
  useEffect(() => {
    if (keyed.current) focusRow(list.current, clamped)
    keyed.current = false
  }, [clamped])
  const shownKeys = [peeked, ...cards.map((card) => card.key)].join("\n")
  const shownBefore = useRef(shownKeys)
  useEffect(() => {
    if (shownBefore.current === shownKeys) return
    shownBefore.current = shownKeys
    if (document.activeElement === document.body) focusRow(list.current, clamped)
  }, [shownKeys, clamped])

  const askAll = () => pending > 0 && setConfirming(true)
  const handleAll = () => {
    setConfirming(false)
    ackAll()
  }
  const handle = (card: Card, act: (card: Card) => void) => (canHandle(card) ? act(card) : answerFirst(card))
  const state = {
    move,
    current,
    open,
    later,
    ack,
    handle,
    askAll,
    handleAll,
    confirming,
    setConfirming,
    peeked,
    closePeek,
  }
  const latest = useRef(state)
  latest.current = state

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (askingToDiscard()) return
      const state = latest.current
      const onButton = e.target instanceof HTMLButtonElement
      const onRow = onButton && e.target.dataset.inboxMain !== undefined
      if (state.confirming && (e.key === "Escape" || (e.key === "Enter" && (onRow || !onButton)))) {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (e.key === "Enter") state.handleAll()
        else state.setConfirming(false)
        return
      }
      if (e.key === "Escape" && state.peeked !== null && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault()
        e.stopImmediatePropagation()
        state.closePeek()
        return
      }
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || (e.key === "Enter" && onButton)) return
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea")) return
      if (e.key === "ArrowDown" || e.key === "j") state.move(1)
      else if (e.key === "ArrowUp" || e.key === "k") state.move(-1)
      else if (e.key === "Enter" && state.current) state.open(state.current)
      else if (e.key === "s" && state.current) state.handle(state.current, state.later)
      else if (e.key === "d" && state.current) state.handle(state.current, state.ack)
      else if (e.key === "D") state.askAll()
      else return
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [])

  const renderCard = (card: Card) => {
    const badge = card.attention ? inboxBadge(card.attention.state, !!card.attention.interrupted, card.owed) : null
    const done = badge?.tone === "success"
    const active = card === current
    const peek = peekOf(card)
    const peeking = !!peek && peeked === peek.id
    const acts = !!peek || canHandle(card)
    return (
      <li key={card.key} className="motion-safe:animate-fade-in">
        <div
          className={INBOX_CARD}
          onPointerMove={() => {
            ignoreHover.current = false
          }}
          onMouseEnter={() => {
            if (!ignoreHover.current) setIndex(cards.indexOf(card))
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            const items = menuOf(card)
            menu.set({ x: e.clientX, y: e.clientY, target: e.currentTarget, items })
          }}
        >
          <button
            data-inbox-main=""
            title={done ? t("inbox.jumpReview") : undefined}
            type="button"
            aria-current={active || undefined}
            className={`${rowClass({ selected: active })} ${INBOX_CARD_MAIN}`}
            onClick={() => open(card)}
          >
            <span
              className={`${GLYPH} ${badge && !done ? TONE_CLASS[badge.tone] : "text-subtle"}`}
              title={badge ? t(badge.stateKey) : undefined}
            >
              {badge && <Mark is={badge.mark} />}
            </span>
            <span className={INBOX_TEXT}>
              {card.attention?.unread ? (
                <span className={INBOX_UNREAD} role="img" aria-label={t("inbox.phone.unread")} />
              ) : (
                <span />
              )}
              <span className={INBOX_LABEL}>{card.label}</span>
              <span className={INBOX_SUB}>
                {card.bot && <BotAvatar task={card.bot} className={`${BOT_AVATAR_INLINE} mr-1`} still />}
                {[card.project, card.subtitle].filter(Boolean).join(" · ")}
              </span>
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
                  aria-label={t(PEEK_LABEL[peek.mode])}
                  title={t(PEEK_LABEL[peek.mode])}
                  aria-expanded={peeking}
                  onClick={() => togglePeek(card)}
                >
                  <Icon name="corner-up-left" />
                </Button>
              )}
              {canHandle(card) && (
                <Button
                  variant="icon"
                  aria-label={laterLabel(card)}
                  title={laterLabel(card)}
                  onClick={() => later(card)}
                >
                  {card.attention?.later ? <Icon name="undo" /> : <Icon name="clock" />}
                </Button>
              )}
              {canHandle(card) && (
                <Button
                  variant="icon"
                  aria-label={t("inbox.phone.ack")}
                  title={t("inbox.phone.ack")}
                  onClick={() => ack(card)}
                >
                  <Icon name="check" />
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
            gates={peek.gates}
            onOpenTab={() => openTab(card)}
            onReplied={() => replied(card)}
          />
        )}
      </li>
    )
  }

  return (
    <DialogShell title={t("inbox.title")} wide restoreFocus={restoreFocus}>
      <div ref={list} className={DIALOG_BODY}>
        <div className={INBOX_HINTS_ROW}>
          <p className={`${KICKER} text-muted-foreground ${INBOX_HINTS} touch:hidden!`}>
            <Legend text={t("inbox.hints")} />
          </p>
          {filterBot && <InboxBotFilter bot={filterBot} onClear={onClearBot} />}
          {pending > 0 && (
            <Button variant="pill" onClick={askAll}>
              {t("inbox.phone.ackAll")}
            </Button>
          )}
        </div>
        {confirming && (
          <ConfirmInline
            title={t("inbox.phone.ackAllTitle", { count: pending })}
            body={t("inbox.phone.ackAllBody")}
            action={t("inbox.phone.ackAll")}
            onConfirm={handleAll}
            onCancel={() => setConfirming(false)}
          />
        )}
        <InboxInterrupted model={model} cards={attention} filtered={botId !== undefined} />
        {attention.length === 0 && recent.length === 0 && <PageEmpty>{t("inbox.empty")}</PageEmpty>}
        {groups.map((group) => (
          <section key={group.section}>
            <h2 className={`${KICKER} text-muted-foreground ${INBOX_KICKER}`}>{t(`inbox.${group.section}`)}</h2>
            <ul className={INBOX_CARDS}>{group.rows.map(renderCard)}</ul>
          </section>
        ))}
        {recent.length > 0 && (
          <>
            <h2 className={`${KICKER} text-muted-foreground ${INBOX_KICKER}`}>{t("inbox.recent")}</h2>
            <ul className={INBOX_CARDS}>{recent.map(renderCard)}</ul>
          </>
        )}
      </div>
    </DialogShell>
  )
}

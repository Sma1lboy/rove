import { useRef } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { closeDialog, menu } from "../ui.ts"
import { BOT_AVATAR_INLINE } from "../ui/bot.ts"
import { Button } from "../ui/button.tsx"
import { Mark } from "../ui/glyph.tsx"
import { PhoneGroup, PhoneListRow } from "../ui/phone.tsx"
import { SHEET_LIST, Sheet, SheetRow } from "../ui/sheet.tsx"
import { SwipeRow } from "../ui/swipe-row.tsx"
import { TONE_CLASS } from "../ui/tone.ts"
import { type Card, useInbox } from "./inbox-data.ts"
import { InboxPeek } from "./inbox-peek.tsx"
import { compactAge, inboxBadge } from "./inbox.ts"

export function InboxBotFilter({ bot, onClear }: { bot: TaskRow; onClear: () => void }) {
  return (
    <Button variant="pill" aria-label={t("inbox.showAll")} title={t("inbox.showAll")} onClick={onClear}>
      <BotAvatar task={bot} className={BOT_AVATAR_INLINE} />
      {bot.label}
      <Mark is="x" />
    </Button>
  )
}

export function InboxSheet({ model, botId, onClearBot }: { model: AppModel; botId?: string; onClearBot: () => void }) {
  useLocale()
  const restoreFocus = useRef(true)
  const {
    filterBot,
    attention,
    groups,
    canHandle,
    later,
    laterLabel,
    hasActive,
    recent,
    now,
    open,
    ack,
    ackAll,
    peekOf,
    menuOf,
    openTab,
    peeked,
  } = useInbox(model, botId, {
    onNavigate: () => {
      restoreFocus.current = false
    },
  })
  const row = (card: Card) => {
    const badge = card.attention ? inboxBadge(card.attention.state) : null
    const peek = peekOf(card)
    const items = menuOf(card)
    const body = (
      <PhoneListRow
        lead={card.bot && <BotAvatar task={card.bot} className={`${BOT_AVATAR_INLINE} mr-1.5`} />}
        title={`${card.attention?.unread ? "• " : ""}${card.identity}`}
        subtitle={card.subtitle}
        onClick={() => open(card)}
        onContextMenu={(e) => {
          e.preventDefault()
          menu.set({ x: e.clientX, y: e.clientY, target: e.currentTarget, items })
        }}
        trailing={
          <>
            {badge && (
              <span
                className={`flex-none font-sans text-meta ${badge.tone === "success" ? "text-subtle" : TONE_CLASS[badge.tone]}`}
              >
                <Mark is={badge.mark} /> {t(badge.stateKey)}
              </span>
            )}
            <span className="flex-none font-sans text-meta text-subtle">{compactAge(now - card.at)}</span>
          </>
        }
      />
    )
    return (
      <div key={card.key} className="motion-safe:animate-fade-in">
        {canHandle(card) ? (
          <SwipeRow
            right={{ label: laterLabel(card), tone: "neutral", run: () => later(card) }}
            left={{ label: t("inbox.phone.ack"), tone: "accent", run: () => ack(card) }}
          >
            {body}
          </SwipeRow>
        ) : (
          body
        )}
        {peek && peeked === peek.id && card.taskId && (
          <InboxPeek
            model={model}
            taskId={card.taskId}
            tabId={peek.tabId}
            mode={peek.mode}
            gates={peek.gates}
            onOpenTab={() => openTab(card)}
          />
        )}
      </div>
    )
  }

  return (
    <Sheet
      label={t("inbox.phone.title")}
      title={t("inbox.phone.title")}
      restoreFocus={restoreFocus}
      onClose={closeDialog}
    >
      {() => (
        <>
          <div className={`${SHEET_LIST} gap-4`}>
            {filterBot && (
              <div className="flex px-2">
                <InboxBotFilter bot={filterBot} onClear={onClearBot} />
              </div>
            )}
            {attention.length === 0 && recent.length === 0 && (
              <p className="m-0 px-2 py-3 font-sans text-body text-muted-foreground">{t("inbox.phone.empty")}</p>
            )}
            {groups.map((group) => (
              <PhoneGroup key={group.section} label={t(`inbox.${group.section}`)}>
                {group.rows.map(row)}
              </PhoneGroup>
            ))}
            {recent.length > 0 && <PhoneGroup label={t("inbox.recent")}>{recent.map(row)}</PhoneGroup>}
          </div>
          {hasActive && (
            <div className="flex-none px-3 pt-1">
              <SheetRow tone="action" onClick={ackAll}>
                {t("inbox.phone.ackAll")}
              </SheetRow>
            </div>
          )}
        </>
      )}
    </Sheet>
  )
}

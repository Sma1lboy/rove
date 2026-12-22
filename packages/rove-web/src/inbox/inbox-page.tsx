import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { PhoneGroup, PhoneListRow } from "@sma1lboy/rove-ui/phone.tsx"
import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { inboxBot, menu } from "../ui.ts"
import { BOT_AVATAR_INLINE } from "../ui/chat/bot.ts"
import { PhonePage } from "../ui/phone/phone.tsx"
import { TONE_CLASS } from "../ui/status/tone.ts"
import { type Card, useInbox } from "./inbox-data.ts"
import { InboxInterrupted } from "./inbox-interrupted.tsx"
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

export function InboxPage({ model }: { model: AppModel }) {
  useLocale()
  const botId = useStore(inboxBot) ?? undefined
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
  } = useInbox(model, botId)
  const row = (card: Card) => {
    const badge = card.attention ? inboxBadge(card.attention.state, !!card.attention.interrupted) : null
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
    <PhonePage
      title={t("inbox.phone.title")}
      keep="inbox"
      action={hasActive ? { label: t("inbox.phone.ackAll"), onClick: ackAll } : undefined}
    >
      {filterBot && (
        <div className="flex">
          <InboxBotFilter bot={filterBot} onClear={() => inboxBot.set(null)} />
        </div>
      )}
      <InboxInterrupted model={model} cards={attention} filtered={botId !== undefined} />
      {attention.length === 0 && recent.length === 0 && (
        <p className="m-0 py-3 font-sans text-body text-muted-foreground">{t("inbox.phone.empty")}</p>
      )}
      {groups.map((group) => (
        <PhoneGroup key={group.section} label={t(`inbox.${group.section}`)} flush>
          {group.rows.map(row)}
        </PhoneGroup>
      ))}
      {recent.length > 0 && (
        <PhoneGroup label={t("inbox.recent")} flush>
          {recent.map(row)}
        </PhoneGroup>
      )}
    </PhonePage>
  )
}

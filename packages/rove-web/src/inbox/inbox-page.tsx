import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { PhoneGroup, PhoneListRow } from "@sma1lboy/rove-ui/phone.tsx"
import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { botLine, isBot } from "../bots/bots.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useEngineIcons } from "../sessions/engine-icons.ts"
import { useStore } from "../store.ts"
import { inboxBot, menu } from "../ui.ts"
import { EngineIcon } from "../ui/brand/engine-icon.tsx"
import { BOT_AVATAR_INLINE, BOT_AVATAR_ROW } from "../ui/chat/bot.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { PhonePage } from "../ui/phone/phone.tsx"
import { PageEmpty } from "../ui/shell/page-frame.tsx"
import { TONE_CLASS } from "../ui/status/tone.ts"
import { type Card, useInbox } from "./inbox-data.ts"
import { InboxInterrupted } from "./inbox-interrupted.tsx"
import { InboxPeek } from "./inbox-peek.tsx"
import { compactAge, inboxBadge } from "./inbox.ts"

export function InboxBotFilter({ bot, onClear }: { bot: TaskRow; onClear: () => void }) {
  return (
    <Button variant="pill" aria-label={t("inbox.showAll")} title={t("inbox.showAll")} onClick={onClear}>
      <BotAvatar task={bot} className={BOT_AVATAR_INLINE} still />
      {bot.label}
      <Mark is="x" />
    </Button>
  )
}

function InboxLine({ card, inReview, twin }: { card: Card; inReview: boolean; twin: boolean }) {
  const { attention } = card
  const badge = attention && inboxBadge(attention.state, !!attention.interrupted)
  const { task } = card
  const line = task && isBot(task) ? botLine(task) : null
  const said = task?.report?.summary?.trim().split("\n")[0] || (line?.kind === "said" ? line.text : "")
  const detail = attention?.gateId ? card.subtitle : said
  const project = line && detail ? "" : card.project
  const showState = !!badge && !inReview && !(attention?.gateId && detail)
  return (
    <>
      {showState && <span className={badge.tone === "success" ? "" : TONE_CLASS[badge.tone]}>{t(badge.stateKey)}</span>}
      {showState && (project || twin || detail) && " · "}
      {[project, twin && detail !== card.subtitle && card.subtitle, detail].filter(Boolean).join(" · ")}
    </>
  )
}

export function InboxPage({ model }: { model: AppModel }) {
  useLocale()
  const botId = useStore(inboxBot) ?? undefined
  const icons = useEngineIcons(model)
  const [confirming, setConfirming] = useState(false)
  const {
    filterBot,
    attention,
    cards,
    groups,
    canHandle,
    later,
    laterLabel,
    active,
    recent,
    now,
    open,
    ack,
    ackAll,
    replied,
    peekOf,
    menuOf,
    openTab,
    peeked,
  } = useInbox(model, botId)
  const twins = new Set(
    cards.filter((card) => card.subtitle && cards.some((other) => other !== card && other.taskId === card.taskId)),
  )
  const row = (card: Card, inReview: boolean) => {
    const peek = peekOf(card)
    const items = menuOf(card)
    const { task } = card
    const body = (
      <PhoneListRow
        lead={
          card.bot ? (
            <BotAvatar task={card.bot} className={BOT_AVATAR_ROW} />
          ) : task ? (
            <EngineIcon icon={icons.get(task.engine?.id ?? "")} name={task.engine?.name} large />
          ) : (
            <Icon name="repeat" size="lg" className="text-muted-foreground" />
          )
        }
        unread={!!card.attention?.unread && t("inbox.phone.unread")}
        title={card.label}
        subtitle={<InboxLine card={card} inReview={inReview} twin={twins.has(card)} />}
        onClick={() => open(card)}
        onContextMenu={(e) => {
          e.preventDefault()
          menu.set({ x: e.clientX, y: e.clientY, target: e.currentTarget, items })
        }}
        trailing={
          <span className="flex-none font-sans text-meta text-subtle tabular-nums">{compactAge(now - card.at)}</span>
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
            onReplied={() => replied(card)}
          />
        )}
      </div>
    )
  }

  return (
    <PhonePage
      title={t("inbox.phone.title")}
      keep="inbox"
      trailing={
        active > 0 && (
          <Button variant="pill" className="-mr-1 min-h-11 px-1" onClick={() => setConfirming(true)}>
            {t("inbox.phone.ackAll")}
          </Button>
        )
      }
    >
      {filterBot && (
        <div className="flex">
          <InboxBotFilter bot={filterBot} onClear={() => inboxBot.set(null)} />
        </div>
      )}
      <InboxInterrupted model={model} cards={attention} filtered={botId !== undefined} />
      {attention.length === 0 && recent.length === 0 && <PageEmpty>{t("inbox.empty")}</PageEmpty>}
      {groups.map((group) => (
        <PhoneGroup key={group.section} label={t(`inbox.${group.section}`)}>
          {group.rows.map((card) => row(card, group.section === "review"))}
        </PhoneGroup>
      ))}
      {recent.length > 0 && <PhoneGroup label={t("inbox.recent")}>{recent.map((card) => row(card, false))}</PhoneGroup>}
      {confirming && (
        <ConfirmInline
          title={t("inbox.phone.ackAllTitle", { count: active })}
          body={t("inbox.phone.ackAllBody")}
          action={t("inbox.phone.ackAll")}
          onConfirm={ackAll}
          onCancel={() => setConfirming(false)}
        />
      )}
    </PhonePage>
  )
}

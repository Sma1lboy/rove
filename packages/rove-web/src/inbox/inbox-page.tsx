import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { PhoneGroup, PhoneListRow } from "@sma1lboy/rove-ui/phone.tsx"
import { SHEET_LIST, Sheet } from "@sma1lboy/rove-ui/sheet.tsx"
import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"
import { useRef } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { botLine, isBot } from "../bots/bots.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useEngineIcons } from "../sessions/engine-icons.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { inboxBot, menu } from "../ui.ts"
import { EngineIcon } from "../ui/brand/engine-icon.tsx"
import { BOT_AVATAR_INLINE, BOT_AVATAR_ROW } from "../ui/chat/bot.ts"
import { PhoneFootButton, PhonePage } from "../ui/phone/phone.tsx"
import { PageEmpty } from "../ui/shell/page-frame.tsx"
import { TONE_CLASS } from "../ui/status/tone.ts"
import { useHandleAll } from "./handle-all.ts"
import { type Card, useInbox } from "./inbox-data.ts"
import { InboxInterrupted } from "./inbox-interrupted.tsx"
import { InboxPeek } from "./inbox-peek.tsx"
import { compactAge, inboxBadge } from "./inbox.ts"
import { useSteadyRows } from "./steady-rows.ts"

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
  const { attention, task } = card
  const badge = attention && inboxBadge(attention.state, !!attention.interrupted, card.owed)
  if (badge && attention?.gateId && card.subtitle && !card.owed)
    return <span className={TONE_CLASS[badge.tone]}>{card.subtitle}</span>
  const line = task && isBot(task) ? botLine(task) : null
  const said = task?.report?.summary?.trim().split("\n")[0] || (line?.kind === "said" ? line.text : "")
  const detail = card.owed ? card.subtitle : said
  const project = line && detail ? "" : card.project
  const showState = !!badge && !inReview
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
  const narrow = useNarrow()
  const botId = useStore(inboxBot) ?? undefined
  const icons = useEngineIcons(model)
  const {
    filterBot,
    attention,
    cards,
    groups,
    canHandle,
    later,
    laterLabel,
    recent,
    now,
    open,
    ack,
    replied,
    peekOf,
    menuOf,
    openTab,
    peeked,
    closePeek,
  } = useInbox(model, botId)
  const { isGone, handleAll } = useHandleAll(model)
  const shown = groups
    .map((group) => ({ ...group, rows: group.rows.filter((card) => !isGone(card)) }))
    .filter((group) => group.rows.length > 0)
  const clearable = shown.flatMap((group) => group.rows).filter((card) => canHandle(card) && !card.attention?.later)
  const peekCard = attention.find((card) => card.key === peeked)
  const peek = peekCard && peekOf(peekCard)
  const empty = shown.length === 0 && recent.length === 0
  const root = useRef<HTMLDivElement>(null)
  useSteadyRows(root, [...shown.flatMap((group) => group.rows), ...recent].map((card) => card.key).join("\n"))
  const twins = new Set(
    cards.filter((card) => card.subtitle && cards.some((other) => other !== card && other.taskId === card.taskId)),
  )
  const row = (card: Card, inReview: boolean) => {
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
      <Arrive key={card.key} fresh={false} leave={() => true}>
        <div className="motion-safe:animate-fade-in" data-inbox-row={card.key}>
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
        </div>
      </Arrive>
    )
  }

  return (
    <PhonePage
      title={t("inbox.phone.title")}
      keep="inbox"
      up={narrow && !empty}
      rootRef={root}
      foot={
        clearable.length > 0 && (
          <PhoneFootButton data-inbox-handle-all onClick={() => handleAll(clearable)}>
            {t("inbox.phone.ackAllCount", { count: clearable.length })}
          </PhoneFootButton>
        )
      }
    >
      {empty && <PageEmpty>{t("inbox.empty")}</PageEmpty>}
      {shown.map((group) => (
        <PhoneGroup key={group.section} label={`${t(`inbox.${group.section}`)} ${group.rows.length}`}>
          {group.rows.map((card) => row(card, group.section === "review"))}
        </PhoneGroup>
      ))}
      {recent.length > 0 && <PhoneGroup label={t("inbox.recent")}>{recent.map((card) => row(card, false))}</PhoneGroup>}
      <InboxInterrupted model={model} cards={attention} filtered={botId !== undefined} />
      {filterBot && (
        <div className="flex">
          <InboxBotFilter bot={filterBot} onClear={() => inboxBot.set(null)} />
        </div>
      )}
      {peekCard && peek && peekCard.taskId && (
        <Sheet key={peek.id} label={peekCard.label} title={peekCard.label} onClose={closePeek}>
          {() => (
            <div className={`${SHEET_LIST} pb-2`} data-inbox-sheet>
              <InboxPeek
                model={model}
                taskId={peekCard.taskId as string}
                tabId={peek.tabId}
                mode={peek.mode}
                gates={peek.gates}
                onOpenTab={() => openTab(peekCard)}
                onReplied={() => replied(peekCard)}
              />
            </div>
          )}
        </Sheet>
      )}
    </PhonePage>
  )
}

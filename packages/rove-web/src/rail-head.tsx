import type { PhoneBarSlotData } from "@sma1lboy/rove-core/theme/package/index.ts"
import { BotAvatar } from "./bot-avatar.tsx"
import { t } from "./i18n/index.ts"
import { openConnectors } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { usePageNav } from "./pages-host.tsx"
import { ShortcutBadge } from "./prefix-guide.tsx"
import { PhoneComputer, PhoneExtensions, PhoneRoutines } from "./rail-phone.tsx"
import type { useStatusFilter } from "./rail-status-filter.ts"
import { ThemeSlot } from "./theme-package/declarative.tsx"
import { startNewUngrouped } from "./ui.ts"
import { BOT_AVATAR_ROW } from "./ui/bot.ts"
import { INBOX_CHIP } from "./ui/overlay.ts"
import { ConnectorsButton } from "./ui/phone-rows.tsx"
import { RAIL_HEAD } from "./ui/rail.ts"
import { RefreshRoveButton } from "./ui/refresh-rove-button.tsx"
import { HEAD_CHIP, WORDMARK } from "./ui/shell.ts"
import { UpdateChip } from "./update-view.tsx"

const ROVE_AVATAR = { repo: "bots/rove" }

export function RailHead({
  model,
  narrow,
  ownHead,
  phoneBars,
  statusFilter,
  taskCount,
  unread,
  query,
  onSearch,
  onOpenInbox,
}: {
  model: AppModel
  narrow: boolean
  ownHead: boolean
  phoneBars: PhoneBarSlotData | null
  statusFilter: ReturnType<typeof useStatusFilter>
  taskCount: number
  unread: number
  query: string
  onSearch: (query: string) => void
  onOpenInbox: () => void
}) {
  const pages = usePageNav(model)
  const head = (
    <header className={RAIL_HEAD}>
      <span className={`${WORDMARK} inline-flex items-center gap-1.5`}>
        <BotAvatar task={ROVE_AVATAR} className={BOT_AVATAR_ROW} />
        <span data-wordmark>rove</span>
      </span>
      <PhoneComputer model={model} />
      <span className="mr-auto" />
      {!narrow && (
        <span className="relative">
          <button
            type="button"
            className={`m-0 text-meta font-medium normal-nums inbox-chip relative ${INBOX_CHIP} ${HEAD_CHIP} ${unread > 0 ? "text-primary" : "text-muted-foreground"}`}
            onClick={onOpenInbox}
          >
            {t("rail.inbox", { count: unread })}
          </button>
          <ShortcutBadge model={model} bindingId="inbox.show" head />
        </span>
      )}
      {!narrow && <UpdateChip />}
      {!narrow && <RefreshRoveButton client={model.client} railBar />}
      {narrow && <PhoneRoutines model={model} />}
      {narrow && <ConnectorsButton label={t("settings.sections.connectors")} onClick={() => openConnectors()} />}
      {narrow && <PhoneExtensions model={model} />}
    </header>
  )
  if (narrow) {
    if (!phoneBars) return head
    return <ThemeSlot slot="phone.listHeader" data={{ ...phoneBars, query, onSearch }} fallback={head} />
  }
  if (!ownHead) return head
  return (
    <ThemeSlot
      slot="rail.header"
      data={{
        ...statusFilter,
        taskCount,
        unreadCount: unread,
        narrow: false,
        query,
        onSearch,
        onNewSession: () => startNewUngrouped(),
        onOpenInbox,
        pages,
      }}
      fallback={head}
    />
  )
}

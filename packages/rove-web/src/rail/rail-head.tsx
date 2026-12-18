import type { PhoneBarSlotData } from "@sma1lboy/rove-core/theme/package/index.ts"
import { UpdateChip } from "../desktop/update-view.tsx"
import { t } from "../i18n/index.ts"
import { ShortcutBadge } from "../keys/prefix-guide.tsx"
import type { AppModel } from "../model.ts"
import { usePageNav } from "../mods/pages-host.tsx"
import { openConnectors } from "../shell/layout.ts"
import { phoneTabsOn } from "../shell/phone-tabs.tsx"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { startNewUngrouped } from "../ui.ts"
import { INBOX_CHIP } from "../ui/overlay.ts"
import { ConnectorsButton } from "../ui/phone-rows.tsx"
import { RAIL_HEAD } from "../ui/rail.ts"
import { RefreshRoveButton } from "../ui/refresh-rove-button.tsx"
import { BRACKET, HEAD_CHIP, WORDMARK } from "../ui/shell.ts"
import { PhoneComputer, PhoneExtensions, PhoneRoutines } from "./rail-phone.tsx"
import type { useStatusFilter } from "./rail-status-filter.ts"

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
      <span className={WORDMARK} data-wordmark>
        <span className={BRACKET}>[</span> rove <span className={BRACKET}>]</span>
      </span>
      <PhoneComputer model={model} />
      <div className="ml-auto flex shrink-0 items-center gap-2 narrow:gap-1.5">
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
        {narrow && !phoneTabsOn && <PhoneRoutines model={model} />}
        {narrow && !phoneTabsOn && (
          <ConnectorsButton label={t("settings.sections.connectors")} onClick={() => openConnectors()} />
        )}
        {narrow && !phoneTabsOn && <PhoneExtensions model={model} />}
      </div>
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

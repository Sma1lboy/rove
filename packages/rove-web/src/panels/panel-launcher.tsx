import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ContextWedge } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { iconButton } from "@sma1lboy/rove-ui/recipes.ts"
import { inviteBot } from "../bots/bot-group-dialog.tsx"
import { canGroup } from "../bots/bot-groups.ts"
import { chatsAsBot } from "../bots/bots.ts"
import { mainChatOf, startConversation } from "../bots/conversations/conversations.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { showsView } from "../review/code-home.ts"
import { useStore } from "../store.ts"
import { chatSidebar, setChatMode, useChatMode } from "../transcript/chat-mode.ts"
import { useContextPercent } from "../transcript/context/context-percent.ts"
import { useChatReadable } from "../transcript/screen-chat.ts"
import { ICON_BUTTON_DOT, PANEL_LAUNCH } from "../ui/shell/panel.ts"
import { LAUNCHED_KINDS } from "./panel-layout.ts"
import { panelUnreadKey, usePanelUnreadSet } from "./panel-marks.ts"
import { columnOf } from "./panel-model.ts"
import { launchPanel, usePanelShown, useTaskPanel } from "./panel-state.ts"
import { ICONS } from "./panel-tabs.tsx"

export function PanelLauncher({ model, taskId }: { model: AppModel; taskId: string }) {
  useLocale()
  const panel = useTaskPanel(taskId)
  const shown = usePanelShown(taskId)
  const unreadSet = usePanelUnreadSet()
  const sidebar = useStore(chatSidebar)
  const readable = useChatReadable(model, taskId)
  const task = useRow(model, taskId)
  const bot = chatsAsBot(task)
  const payload = useStore(model.tasks)
  const mainChat = task && (mainChatOf(payload?.tasks ?? [], task) ?? task)
  const mode = useChatMode(taskId)
  const selection = useStore(model.selection)
  const tabs = useStore(model.tabs)[taskId] ?? []
  const picked = selection.taskId === taskId ? tabs.find((tab) => tab.id === selection.tabId) : undefined
  const engineTab = (picked?.kind === "engine" ? picked : tabs.find((tab) => tab.kind === "engine"))?.id ?? null
  const percent = useContextPercent(model, taskId, engineTab, engineTab && task?.tabStatus?.[engineTab]?.kind)
  return (
    <div className={PANEL_LAUNCH}>
      {task && bot && !task.machine && (
        <Button
          variant="row"
          className={iconButton({ on: false })}
          title={t("bots.newConversation")}
          aria-label={t("bots.newConversation")}
          onClick={() => startConversation(model, task)}
        >
          <Icon name="message-plus" size="md" />
        </Button>
      )}
      {LAUNCHED_KINDS.filter(
        (kind) =>
          showsView(task, kind) &&
          (bot ? kind !== "chat" && kind !== "quota" : kind !== "bot" && (kind !== "chat" || readable)),
      ).map((kind) => {
        const inMain = kind === "chat" && !sidebar
        const on = inMain ? mode : shown && !!columnOf(panel, kind)
        const badge = !inMain && !on && unreadSet.has(panelUnreadKey(taskId, kind))
        const ring = kind === "quota" && percent !== null
        const label = ring
          ? t("chatbar.context", { percent: Math.round(percent) })
          : badge
            ? `${t(`panel.${kind}`)} · ${t("browser.unreadActivity")}`
            : t(`panel.${kind}`)
        return (
          <button
            type="button"
            key={kind}
            className={`relative ${iconButton({ on })}`}
            title={label}
            aria-label={label}
            aria-pressed={on}
            onClick={() => (inMain ? setChatMode(taskId, !mode) : launchPanel(taskId, kind))}
          >
            {ring ? <ContextWedge percent={percent} /> : <Icon name={ICONS[kind]} size="md" />}
            {badge && (
              <span
                className={ICON_BUTTON_DOT}
                data-browser-unread={kind === "browser" ? "" : undefined}
                data-panel-unread={kind}
                aria-hidden="true"
              />
            )}
          </button>
        )
      })}
      {mainChat && canGroup(mainChat) && (
        <Button
          variant="row"
          className={iconButton({ on: false })}
          title={t("bots.addToGroup")}
          aria-label={t("bots.addToGroup")}
          aria-haspopup="dialog"
          onClick={() => inviteBot(model, mainChat)}
        >
          <Icon name="users-plus" size="md" />
        </Button>
      )}
    </div>
  )
}

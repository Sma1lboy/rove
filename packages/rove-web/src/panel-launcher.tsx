import { IconUsersPlus } from "@tabler/icons-react"
import { inviteBot } from "./bot-group-dialog.tsx"
import { canGroup } from "./bot-groups.ts"
import { isBot } from "./bots.ts"
import { chatSidebar, setChatMode, useChatMode } from "./chat-mode.ts"
import { useContextPercent } from "./context-percent.ts"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { LAUNCHED_KINDS } from "./panel-layout.ts"
import { columnOf } from "./panel-model.ts"
import { launchPanel, usePanelShown, useTaskPanel } from "./panel-state.ts"
import { ICONS } from "./panel-tabs.tsx"
import { useChatReadable } from "./screen-chat.ts"
import { useStore } from "./store.ts"
import { Button } from "./ui/button.tsx"
import { ContextWedge } from "./ui/chat-composer.tsx"
import { PANEL_LAUNCH, iconButton } from "./ui/panel.ts"

export function PanelLauncher({ model, taskId }: { model: AppModel; taskId: string }) {
  useLocale()
  const panel = useTaskPanel(taskId)
  const shown = usePanelShown(taskId)
  const sidebar = useStore(chatSidebar)
  const readable = useChatReadable(model, taskId)
  const task = useStore(model.tasks)?.tasks.find((row) => row.id === taskId)
  const bot = isBot(task)
  const mode = useChatMode(taskId)
  const selection = useStore(model.selection)
  const tabs = useStore(model.tabs)[taskId] ?? []
  const picked = selection.taskId === taskId ? tabs.find((tab) => tab.id === selection.tabId) : undefined
  const engineTab = (picked?.kind === "engine" ? picked : tabs.find((tab) => tab.kind === "engine"))?.id ?? null
  const percent = useContextPercent(model, taskId, engineTab, engineTab && task?.tabStatus?.[engineTab]?.kind)
  return (
    <div className={PANEL_LAUNCH}>
      {LAUNCHED_KINDS.filter((kind) =>
        bot ? kind !== "chat" && kind !== "quota" : kind !== "bot" && (kind !== "chat" || readable),
      ).map((kind) => {
        const inMain = kind === "chat" && !sidebar
        const on = inMain ? mode : shown && !!columnOf(panel, kind)
        const KindIcon = ICONS[kind]
        const ring = kind === "quota" && percent !== null
        const label = ring ? t("chatbar.context", { percent: Math.round(percent) }) : t(`panel.${kind}`)
        return (
          <button
            type="button"
            key={kind}
            className={iconButton({ on })}
            title={label}
            aria-label={label}
            aria-pressed={on}
            onClick={() => (inMain ? setChatMode(taskId, !mode) : launchPanel(taskId, kind))}
          >
            {ring ? <ContextWedge percent={percent} /> : <KindIcon aria-hidden="true" />}
          </button>
        )
      })}
      {task && canGroup(task) && (
        <Button
          variant="row"
          className={iconButton({ on: false })}
          title={t("bots.addToGroup")}
          aria-label={t("bots.addToGroup")}
          aria-haspopup="dialog"
          onClick={() => inviteBot(model, task)}
        >
          <IconUsersPlus aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}

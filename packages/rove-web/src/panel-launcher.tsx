import { isBot } from "./bots.ts"
import { chatSidebar, setChatMode, useChatMode } from "./chat-mode.ts"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { LAUNCHED_KINDS } from "./panel-layout.ts"
import { columnOf } from "./panel-model.ts"
import { launchPanel, usePanelShown, useTaskPanel } from "./panel-state.ts"
import { ICONS } from "./panel-tabs.tsx"
import { useChatReadable } from "./screen-chat.ts"
import { useStore } from "./store.ts"
import { PANEL_LAUNCH, iconButton } from "./ui/panel.ts"

export function PanelLauncher({ model, taskId }: { model: AppModel; taskId: string }) {
  useLocale()
  const panel = useTaskPanel(taskId)
  const shown = usePanelShown(taskId)
  const sidebar = useStore(chatSidebar)
  const readable = useChatReadable(model, taskId)
  const bot = isBot(useStore(model.tasks)?.tasks.find((task) => task.id === taskId))
  const mode = useChatMode(taskId, bot)
  return (
    <div className={PANEL_LAUNCH}>
      {LAUNCHED_KINDS.filter((kind) => (kind !== "chat" || readable) && (kind !== "bot" || bot)).map((kind) => {
        const inMain = kind === "chat" && !sidebar
        const on = inMain ? mode : shown && !!columnOf(panel, kind)
        const KindIcon = ICONS[kind]
        return (
          <button
            type="button"
            key={kind}
            className={iconButton({ on })}
            title={t(`panel.${kind}`)}
            aria-label={t(`panel.${kind}`)}
            aria-pressed={on}
            onClick={() => (inMain ? setChatMode(taskId, !mode) : launchPanel(taskId, kind))}
          >
            <KindIcon aria-hidden="true" />
          </button>
        )
      })}
    </div>
  )
}

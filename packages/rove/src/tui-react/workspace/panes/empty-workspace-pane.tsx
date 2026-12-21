import { bindByIds } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { SHELL_TASK_TITLE } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { initialShellTabs, openCommandTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { DEFAULT_TASK_VENDOR, type VendorId } from "@sma1lboy/rove-core/types/task.ts"
/** @jsxImportSource @opentui/react */
import { type ReactNode, useEffect } from "react"
import { defaultShell } from "../../../tui/panes/terminal/pty-types"
import { useOptionalKV } from "../../context/kv"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useBindings } from "../../lib/keymap"
import { useLatest } from "../../lib/use-latest"
import type { ChildSpawnRequest } from "../handoff/quick-fork"
import {
  knownTabsState,
  reviveEmptiedTabs,
  setTaskTabs,
  tabActivationListeners,
  takeNewTab,
} from "../tabs/terminal-tabs-shared"

export function EmptyWorkspacePane(props: {
  taskId: string
  focused: boolean
  vendor?: VendorId
  command?: string
  onSpawnChild?: (request: ChildSpawnRequest) => void
  onNewTask?: () => void
}): ReactNode {
  const { theme } = useTheme()
  const t = useT()
  const kv = useOptionalKV()
  const vendor = props.vendor ?? DEFAULT_TASK_VENDOR

  const reopen = (): void => {
    reviveEmptiedTabs(
      kv,
      props.taskId,
      defaultShell(),
      knownTabsState(kv, props.taskId) ? undefined : { vendor, engineCommand: props.command ?? vendor },
    )
  }

  const startRequestedTab = useLatest((kind: "chat" | "shell" | "continue") => {
    if (kind === "chat")
      reviveEmptiedTabs(kv, props.taskId, defaultShell(), { vendor, engineCommand: props.command ?? vendor })
    else if (kind === "continue") props.onNewTask?.()
    else if (props.onSpawnChild) {
      props.onSpawnChild({
        parentTaskId: props.taskId,
        vendor,
        title: SHELL_TASK_TITLE,
        tabs: initialShellTabs(defaultShell()),
      })
    } else {
      const empty = knownTabsState(kv, props.taskId) ?? { tabs: [], activeId: "", nextOrdinal: 1 }
      setTaskTabs(props.taskId, openCommandTab(empty, [defaultShell()], null))
    }
  })

  useEffect(() => {
    const consume = (): void => {
      const kind = takeNewTab(props.taskId)
      if (kind) startRequestedTab.current(kind)
    }
    consume()
    tabActivationListeners.add(consume)
    return () => {
      tabActivationListeners.delete(consume)
    }
  }, [props.taskId])

  useBindings(() => ({
    enabled: props.focused,
    bindings: bindByIds({
      "workspace.reopenSession": reopen,
      "chat.tab.new": () => props.onNewTask?.(),
    }),
  }))
  const reopensShell = knownTabsState(kv, props.taskId)?.reopenAs?.kind === "command"

  return (
    <box flexGrow={1} alignItems="center" justifyContent="center">
      <text
        fg={theme.info}
        onMouseUp={(event) => {
          if (event.button === 0) reopen()
        }}
      >
        {reopensShell
          ? t("workspace.empty.noSessionsShell")
          : t("workspace.empty.noSessions", { engine: engineDisplayName(vendor) })}
      </text>
    </box>
  )
}

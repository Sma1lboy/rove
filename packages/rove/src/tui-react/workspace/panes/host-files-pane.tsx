/** @jsxImportSource @opentui/react */

import { memo } from "react"
import { useFocus } from "../../context/focus"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { PaneErrorBoundary } from "../../lib/pane-error-boundary"
import { RenderProfiler } from "../../lib/render-profiler"
import { useTerminalSize } from "../../lib/use-terminal-size"
import { FileTree } from "../../panes/filetree/FileTree"
import type { FilesPaneActions } from "../hooks/use-files-pane"

export { type FilesPaneActions, useFilesPaneActions } from "../hooks/use-files-pane"

const WORKTREE_TOOLS_MIN_WIDTH = 22
const WORKTREE_TOOLS_MAX_WIDTH = 34

export const HostFilesPane = memo(function HostFilesPane(props: {
  readonly sidebarWidth: number
  readonly worktree: string | null
  readonly prBaseRef: string | undefined
  readonly focused: boolean
  readonly actions: FilesPaneActions
  readonly noRepo?: boolean
  readonly remoteHost?: string
  readonly remote?: { readonly machine: string; readonly taskId: string }
}) {
  const { theme } = useTheme()
  const t = useT()
  const focus = useFocus()
  const dims = useTerminalSize()
  const inactiveBorder = theme.borderActive
  const available = Math.max(WORKTREE_TOOLS_MIN_WIDTH, dims.width - props.sidebarWidth)
  const width = Math.max(WORKTREE_TOOLS_MIN_WIDTH, Math.min(WORKTREE_TOOLS_MAX_WIDTH, Math.floor(available / 3)))
  return (
    <RenderProfiler id="files">
      <box
        width={width}
        flexShrink={0}
        borderStyle="rounded"
        borderColor={focus.focused === "files" ? theme.focusAccent : inactiveBorder}
        onMouseUp={() => focus.setFocused("files")}
      >
        <PaneErrorBoundary region="files" resetKeys={[props.worktree]}>
          {props.remoteHost && !props.remote ? (
            <box flexDirection="column" padding={1} gap={1}>
              <text fg={theme.textMuted} wrapMode="word">
                {t("tasks.machine.filesElsewhere", { host: props.remoteHost })}
              </text>
              <text fg={theme.textMuted} wrapMode="word">
                {t("tasks.machine.filesHint", { host: props.remoteHost })}
              </text>
            </box>
          ) : (
            <FileTree
              worktreePath={props.worktree}
              paneWidth={width - 2}
              prBaseRef={props.prBaseRef}
              remote={props.remote}
              focused={props.focused}
              onOpenFile={props.actions.onOpenFile}
              onOpenDiff={props.noRepo ? undefined : props.actions.onOpenDiff}
              onMention={props.actions.onMention}
            />
          )}
        </PaneErrorBoundary>
      </box>
    </RenderProfiler>
  )
})

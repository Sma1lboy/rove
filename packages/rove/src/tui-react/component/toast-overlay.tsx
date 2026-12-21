/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { charWidth, displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { truncateEndCells } from "@sma1lboy/rove-core/lib/pure/display/truncate.ts"
import { useNotifications } from "../context/notifications"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { useTerminalSize } from "../lib/use-terminal-size"

const MAX_VISIBLE = 3
const CARD_WIDTH = 44
const RIGHT_MARGIN = 1

export function ToastOverlay({ onOpenTask }: { onOpenTask?: (taskId: string, tabId: string | null) => void }) {
  const { surfaceTheme: theme } = useTheme()
  const t = useT()
  const dims = useTerminalSize()
  const notif = useNotifications()

  if (notif.toasts.length === 0) return null
  const visibleToasts = notif.toasts.slice(-MAX_VISIBLE)

  const cardWidth = Math.min(CARD_WIDTH, Math.max(12, dims.width - RIGHT_MARGIN * 2))
  const generic = t("common.toastFailureHint")
  const rowsOf = (hint: string) => Math.ceil(displayWidth(hint) / Math.max(1, cardWidth - 3))
  const left = Math.max(0, dims.width - cardWidth - RIGHT_MARGIN)
  const textBudget = cardWidth - 5

  return (
    <box position="absolute" zIndex={2500} left={left} bottom={1} width={cardWidth} flexDirection="column" gap={1}>
      {visibleToasts.map((toast) => {
        const accent =
          toast.kind === "needs_input" ? theme.warning : toast.kind === "error" ? theme.error : theme.success
        const glyph = toast.kind === "needs_input" ? "?" : toast.kind === "error" ? "✕" : "✓"
        return (
          <box
            key={toast.id}
            flexDirection="row"
            backgroundColor={theme.backgroundElement}
            onMouseUp={() => {
              notif.dismiss(toast.id)
              if (toast.taskId) onOpenTask?.(toast.taskId, toast.tabId || null)
            }}
          >
            <box flexDirection="column" flexShrink={0}>
              <text fg={accent} wrapMode="none">
                ▌
              </text>
              {toast.body ? (
                <text fg={accent} wrapMode="none">
                  ▌
                </text>
              ) : null}
              {toast.action ? (
                <text fg={accent} wrapMode="none">
                  ▌
                </text>
              ) : null}
            </box>
            <box flexDirection="column" flexBasis={0} flexGrow={1} flexShrink={1} paddingLeft={1} paddingRight={1}>
              <box flexDirection="row">
                <text fg={accent} attributes={TextAttributes.BOLD} wrapMode="none" flexShrink={0}>
                  {`${glyph} `}
                </text>
                <text
                  fg={theme.text}
                  attributes={TextAttributes.BOLD}
                  wrapMode="none"
                  flexBasis={0}
                  flexGrow={1}
                  flexShrink={1}
                >
                  {truncateEndCells(toast.title, textBudget, charWidth)}
                </text>
              </box>
              {toast.body ? (
                <box flexDirection="row" paddingLeft={2}>
                  <text fg={theme.textMuted} wrapMode="none" flexBasis={0} flexGrow={1} flexShrink={1}>
                    {truncateEndCells(toast.body, textBudget, charWidth)}
                  </text>
                </box>
              ) : null}
              {toast.action ? (
                <box flexDirection="row" paddingLeft={2}>
                  <text
                    fg={theme.primary}
                    attributes={TextAttributes.BOLD}
                    wrapMode="none"
                    onMouseUp={(event: { stopPropagation(): void }) => {
                      event.stopPropagation()
                      notif.dismiss(toast.id)
                      toast.action?.onPress()
                    }}
                  >
                    {`[ ${toast.action.label} ]`}
                  </text>
                </box>
              ) : null}
              {toast.kind === "error" ? (
                <text fg={theme.warning} wrapMode="word" height={rowsOf(toast.hint ?? generic)} flexShrink={0}>
                  {toast.hint ?? generic}
                </text>
              ) : null}
            </box>
          </box>
        )
      })}
    </box>
  )
}

/** @jsxImportSource @opentui/react */

import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { isNarrowWidth } from "@sma1lboy/rove-core/lib/pure/display/narrow-mode.ts"
import { contextChip } from "@sma1lboy/rove-core/lib/pure/display/usage-core.ts"
import { USAGE_SHOW_KEY, normalizeUsageShow } from "@sma1lboy/rove-core/state/prefs/usage-show.ts"
import type { ReactNode } from "react"
import { StatusKeyHintBar, useStatusKeyHintItems } from "../../component/keyboard-hints"
import { ShortcutRevealProvider } from "../../component/shortcut-reveal"
import { useOptionalKV } from "../../context/kv"
import { useTheme } from "../../context/theme"
import { useAccessor } from "../../lib/use-accessor"
import { useTerminalSize } from "../../lib/use-terminal-size"

function ContextChip(props: { chip: ReturnType<typeof contextChip>; showAmount: boolean }) {
  const { theme } = useTheme()
  const chip = props.chip
  if (!chip) return null
  const toneColor = { ok: theme.success, warn: theme.warning, crit: theme.error } as const
  return (
    <box flexDirection="row" gap={1} flexShrink={0}>
      <text fg={theme.textMuted} wrapMode="none">
        {chip.label}
      </text>
      <text fg={toneColor[chip.tone]} wrapMode="none">
        {chip.percentText}
      </text>
      {props.showAmount ? (
        <text fg={theme.textMuted} wrapMode="none">
          {chip.amountText}
        </text>
      ) : null}
    </box>
  )
}

export function WorkspaceFrame(props: {
  orchestrator: RemoteOrchestrator
  onOpenSettings?: () => void
  activeTaskId?: string | null
  activeTabId?: string | null
  banner?: ReactNode
  sidebar?: ReactNode
  topBar?: ReactNode
  overlays?: ReactNode
  onPaneDrag?: (event: { readonly x: number }) => void
  onPaneRelease?: () => void
  children: ReactNode
}) {
  const { theme } = useTheme()
  const dims = useTerminalSize()
  const narrow = isNarrowWidth(dims.width)
  const context = useAccessor(props.orchestrator.contextUsageSignal())
  const usageEntry =
    props.activeTaskId && props.activeTabId ? context?.get(`${props.activeTaskId}::${props.activeTabId}`) : undefined
  const usageShow = normalizeUsageShow(useOptionalKV()?.get(USAGE_SHOW_KEY, undefined))
  const ctxChip = contextChip(usageEntry, usageShow)
  const hintItems = useStatusKeyHintItems({
    onOpenSettings: narrow ? undefined : props.onOpenSettings,
    compact: narrow,
  })
  const footerVisible = ctxChip !== null || hintItems.length > 0
  return (
    <ShortcutRevealProvider>
      <box flexDirection="column" flexGrow={1} backgroundColor={theme.background}>
        {props.banner}
        <box
          flexDirection="row"
          flexGrow={1}
          minHeight={0}
          onMouseDrag={props.onPaneDrag}
          onMouseUp={props.onPaneRelease}
        >
          {props.sidebar}
          <box flexDirection="column" flexGrow={1} flexBasis={0} minWidth={0} minHeight={0}>
            {props.topBar}
            <box flexDirection="row" flexGrow={1} minHeight={0}>
              {props.children}
            </box>
            {footerVisible ? (
              <box flexDirection="row" flexShrink={0} height={1} paddingLeft={1} paddingRight={1} gap={2}>
                <box flexGrow={1} flexShrink={1} flexDirection="row" gap={2} overflow="hidden">
                  <ContextChip chip={ctxChip} showAmount={!narrow} />
                </box>
                <StatusKeyHintBar onOpenSettings={narrow ? undefined : props.onOpenSettings} compact={narrow} />
              </box>
            ) : null}
          </box>
          {props.overlays}
        </box>
      </box>
    </ShortcutRevealProvider>
  )
}

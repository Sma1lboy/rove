/** @jsxImportSource @opentui/react */

import { currentPrefixConfiguration } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import { shortcutCaption } from "@sma1lboy/rove-client/keys/shortcut-reveal.ts"
import { ENGINE_STOP_CODES } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import { useKeymapVersion } from "../../context/keybindings"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { currentBindingReachability, useBindingStackVersion } from "../../lib/keymap"

export interface EngineExit {
  readonly code: number | null
  readonly signal?: string | null
  readonly onRetry: () => void
  readonly onSettings?: () => void
  readonly onAnotherEngine: () => void
  readonly onContinueInEngine: () => void
}

function Action(props: { label: string; bindingId?: string; onPress: () => void; onRequestFocus?: () => void }) {
  const { theme } = useTheme()
  useKeymapVersion()
  useBindingStackVersion()
  const caption = props.bindingId
    ? shortcutCaption({
        bindingId: props.bindingId,
        reachability: currentBindingReachability(),
        prefixKey: currentPrefixConfiguration().key,
      })
    : null
  return (
    <box flexDirection="row" flexShrink={0} columnGap={1}>
      <text
        fg={theme.info}
        wrapMode="none"
        onMouseUp={(event) => {
          event.stopPropagation()
          if (event.button !== 0) return
          props.onPress()
          props.onRequestFocus?.()
        }}
      >
        {`[${props.label}]`}
      </text>
      {caption ? (
        <text fg={theme.textMuted} wrapMode="none">
          {caption}
        </text>
      ) : null}
    </box>
  )
}

export function EngineExitBanner(props: EngineExit & { onRequestFocus?: () => void }) {
  const { theme } = useTheme()
  const t = useT()
  const stopped = props.code === null ? !!props.signal : ENGINE_STOP_CODES.includes(props.code)
  return (
    <box
      flexDirection="row"
      flexWrap="wrap"
      flexShrink={0}
      columnGap={2}
      paddingLeft={1}
      paddingRight={1}
      onMouseDown={(event) => event.stopPropagation()}
      onMouseUp={(event) => event.stopPropagation()}
    >
      <text fg={theme.error} wrapMode="none">
        {stopped
          ? t("terminal.engineExit.stopped")
          : props.code === null
            ? t("terminal.engineExit.title")
            : t("terminal.engineExit.titleCode", { code: props.code })}
      </text>
      <Action
        label={t(stopped ? "terminal.engineExit.resume" : "terminal.engineExit.retry")}
        bindingId="terminal.reset"
        onPress={props.onRetry}
        onRequestFocus={props.onRequestFocus}
      />
      {props.onSettings && !stopped ? (
        <Action label={t("terminal.engineExit.settings")} bindingId="settings.open" onPress={props.onSettings} />
      ) : null}
      <Action label={t("terminal.engineExit.another")} bindingId="chat.tab.new" onPress={props.onAnotherEngine} />
      <Action
        label={t("terminal.engineExit.continueIn")}
        bindingId="chat.tab.fork"
        onPress={props.onContinueInEngine}
      />
    </box>
  )
}

export interface UsageLimit {
  readonly onContinueInEngine: () => void
  readonly onDismiss: () => void
}

export function UsageLimitBanner(props: UsageLimit & { onRequestFocus?: () => void }) {
  const { theme } = useTheme()
  const t = useT()
  return (
    <box
      flexDirection="row"
      flexWrap="wrap"
      flexShrink={0}
      columnGap={2}
      paddingLeft={1}
      paddingRight={1}
      onMouseDown={(event) => event.stopPropagation()}
      onMouseUp={(event) => event.stopPropagation()}
    >
      <text fg={theme.warning} wrapMode="none">
        {t("terminal.usageLimit.title")}
      </text>
      <Action
        label={t("terminal.engineExit.continueIn")}
        bindingId="chat.tab.fork"
        onPress={props.onContinueInEngine}
        onRequestFocus={props.onRequestFocus}
      />
      <Action
        label={t("terminal.usageLimit.dismiss")}
        onPress={props.onDismiss}
        onRequestFocus={props.onRequestFocus}
      />
    </box>
  )
}

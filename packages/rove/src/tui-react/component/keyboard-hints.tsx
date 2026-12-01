/** @jsxImportSource @opentui/react */

import { formatChord } from "@sma1lboy/rove-client/keys/chord-glyphs.ts"
import { currentPrefixConfiguration } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  KEY_HINTS_ENABLED_KEY,
  type StatusHintToken,
  keyHintsEnabled,
  statusHintTokens,
} from "../../tui/lib/keyboard-hints"
import { useOptionalFocus } from "../context/focus"
import { useKeymapVersion } from "../context/keybindings"
import { useOptionalKV } from "../context/kv"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import {
  armPrefixFromCurrentStack,
  currentBindingReachability,
  modalActive,
  subscribeBindingStack,
} from "../lib/keymap"
import { useOptionalDialog } from "../ui/dialog"
import { HelpDialog } from "./help-dialog"
import { ShortcutRevealBadge } from "./shortcut-reveal"

type HintSnapshot = { readonly tokens: readonly StatusHintToken[]; readonly modal: boolean }
const EMPTY_HINT_SNAPSHOT: HintSnapshot = { tokens: [], modal: false }

export type StatusKeyHintItem = {
  text: string
  bindingId?: string
  onPress?: () => void
}

export function useStatusKeyHintItems(opts?: { onOpenSettings?: () => void; compact?: boolean }): StatusKeyHintItem[] {
  const t = useT()
  const kv = useOptionalKV()
  const focus = useOptionalFocus()
  const dialog = useOptionalDialog()
  const keymapVersion = useKeymapVersion()
  const hintsEnabled = keyHintsEnabled(kv?.get(KEY_HINTS_ENABLED_KEY, true))
  const [snapshot, setSnapshot] = useState<HintSnapshot>(EMPTY_HINT_SNAPSHOT)
  const shownRef = useRef(snapshot)
  const enabledRef = useRef(hintsEnabled)
  const dialogDepthRef = useRef(dialog?.stack.length ?? 0)
  enabledRef.current = hintsEnabled
  dialogDepthRef.current = dialog?.stack.length ?? 0
  const refresh = useCallback(() => {
    const enabled = enabledRef.current
    const nextModal = modalActive() || dialogDepthRef.current > 0
    const fresh =
      enabled && !nextModal ? statusHintTokens(currentBindingReachability(), currentPrefixConfiguration().key) : null
    const prev = shownRef.current
    const nextTokens = fresh ?? (enabled ? prev.tokens : [])
    if (
      prev.modal === nextModal &&
      prev.tokens.length === nextTokens.length &&
      prev.tokens.every((tok, i) => tok.chord === nextTokens[i]?.chord && tok.msg === nextTokens[i]?.msg)
    )
      return
    const next = { tokens: nextTokens, modal: nextModal }
    shownRef.current = next
    setSnapshot(next)
  }, [])
  useEffect(() => {
    let queued = false
    let live = true
    const unsubscribe = subscribeBindingStack(() => {
      if (queued) return
      queued = true
      queueMicrotask(() => {
        queued = false
        if (live) refresh()
      })
    })
    return () => {
      live = false
      unsubscribe()
    }
  }, [refresh])
  // biome-ignore lint/correctness/useExhaustiveDependencies: the deps are INVALIDATION KEYS for live module state `refresh` reads.
  useEffect(refresh, [keymapVersion, focus?.focused, dialog?.stack.length, hintsEnabled])
  const actions: Record<StatusHintToken["msg"], (() => void) | undefined> = snapshot.modal
    ? { commands: undefined, sidebar: undefined, help: undefined }
    : {
        commands: () => void armPrefixFromCurrentStack(),
        sidebar: focus ? () => focus.setFocused("sidebar") : undefined,
        help: dialog ? () => HelpDialog.show(dialog, focus?.focused ?? "sidebar") : undefined,
      }
  const items: StatusKeyHintItem[] = snapshot.tokens.map((tok) => ({
    text: opts?.compact ? formatChord(tok.chord) : t(`hints.status.${tok.msg}`, { key: formatChord(tok.chord) }),
    onPress: actions[tok.msg],
  }))
  if (opts?.onOpenSettings && !opts.compact && hintsEnabled) {
    items.push({
      text: `[${t("hints.status.settings")}]`,
      bindingId: "settings.open",
      onPress: snapshot.modal ? undefined : opts.onOpenSettings,
    })
  }
  return items
}

export function StatusKeyHintBar(props: { onOpenSettings?: () => void; compact?: boolean }) {
  const { theme } = useTheme()
  const items = useStatusKeyHintItems({ onOpenSettings: props.onOpenSettings, compact: props.compact })
  if (items.length === 0) return null
  return (
    <box flexDirection="row" flexShrink={0}>
      {items.flatMap((item, index) => [
        index > 0 ? (
          <text key={`sep-${item.text}`} fg={theme.textMuted} wrapMode="none">
            {" · "}
          </text>
        ) : null,
        <box key={item.text} position="relative" onMouseUp={item.onPress}>
          <text fg={theme.textMuted} wrapMode="none">
            {item.text}
          </text>
          {item.bindingId ? <ShortcutRevealBadge bindingId={item.bindingId} cover /> : null}
        </box>,
      ])}
    </box>
  )
}

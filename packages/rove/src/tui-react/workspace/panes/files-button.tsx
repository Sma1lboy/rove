/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { ShortcutRevealBadge } from "../../component/shortcut-reveal"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useHoverFill } from "../../ui/use-hover-fill"

export type FilesToggle = { readonly open: boolean; readonly toggle: () => void }

export function TopBar(props: { readonly files: FilesToggle | null }) {
  return (
    <box flexDirection="row" flexShrink={0} height={2} paddingTop={1} paddingRight={1} justifyContent="flex-end">
      {props.files ? <FilesButton files={props.files} /> : null}
    </box>
  )
}

function FilesButton(props: { readonly files: FilesToggle }) {
  const { theme } = useTheme()
  const t = useT()
  const hover = useHoverFill()
  return (
    <box
      flexShrink={0}
      paddingLeft={1}
      paddingRight={1}
      backgroundColor={props.files.open ? theme.backgroundElement : hover.fill}
      {...hover.handlers}
      onMouseUp={(evt: { stopPropagation(): void }) => {
        evt.stopPropagation()
        props.files.toggle()
      }}
    >
      <text
        fg={props.files.open || hover.hovered ? theme.text : theme.textMuted}
        attributes={props.files.open ? TextAttributes.BOLD : undefined}
        wrapMode="none"
      >
        {t("keys.category.Files")}
      </text>
      <ShortcutRevealBadge bindingId="workspace.filesToggle" />
    </box>
  )
}

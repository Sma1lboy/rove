/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { formatChord } from "@sma1lboy/rove-client/keys/chord-glyphs.ts"
import { legendCap } from "@sma1lboy/rove-client/keys/help-groups.ts"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"

export function NarrowBackBar(props: { readonly onBack: () => void }) {
  const { theme } = useTheme()
  const t = useT()
  const cap = legendCap("focus.sidebar")
  return (
    <box
      flexDirection="row"
      flexShrink={0}
      gap={2}
      paddingLeft={1}
      onMouseUp={(evt) => {
        evt.stopPropagation()
        props.onBack()
      }}
    >
      <text fg={theme.focusAccent} attributes={TextAttributes.BOLD} wrapMode="none">
        {`‹ ${t("workspace.narrowBack")}`}
      </text>
      {cap ? (
        <text fg={theme.textMuted} wrapMode="none">
          {formatChord(cap)}
        </text>
      ) : null}
    </box>
  )
}

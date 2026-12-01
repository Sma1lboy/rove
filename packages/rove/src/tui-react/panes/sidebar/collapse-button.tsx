/** @jsxImportSource @opentui/react */

import { useTheme } from "../../context/theme"
import { useHoverFill } from "../../ui/use-hover-fill"

export interface CollapseButtonProps {
  readonly collapsed: boolean
  readonly onToggle: () => void
  readonly inline?: boolean
}

export function CollapseButton(props: CollapseButtonProps) {
  const { theme } = useTheme()
  const hover = useHoverFill()
  const onMouseUp = (evt: { stopPropagation(): void }) => {
    evt.stopPropagation()
    props.onToggle()
  }
  const glyph = (
    <text fg={hover.hovered ? theme.text : theme.textMuted} wrapMode="none">
      {props.collapsed ? "›" : "‹"}
    </text>
  )
  if (props.inline) {
    return (
      <box flexShrink={0} backgroundColor={hover.fill} {...hover.handlers} onMouseUp={onMouseUp}>
        {glyph}
      </box>
    )
  }
  return (
    <box
      position="absolute"
      bottom={0}
      right={1}
      flexShrink={0}
      backgroundColor={hover.fill}
      {...hover.handlers}
      onMouseUp={onMouseUp}
    >
      {glyph}
    </box>
  )
}

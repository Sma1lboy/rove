/** @jsxImportSource @opentui/react */

import type { RGBA } from "@opentui/core"
import type { ReactNode } from "react"
import { TASK_PARTNER_HUE_DEG } from "../../../tui/lib/border-flow"
import { useTheme } from "../../context/theme"
import { useSpinnerFrame } from "../../panes/sidebar/row-cards"
import { runningPaneFlow } from "./running-pane-chrome"

export function WorkspacePaneFrame(props: {
  readonly workingFlow: boolean
  readonly taskInk: RGBA | undefined
  readonly focused: boolean
  readonly inactiveBorder: RGBA
  readonly title: string | undefined
  readonly onActivate: () => void
  readonly children?: ReactNode
}) {
  const { theme } = useTheme()
  const breath = useSpinnerFrame(props.workingFlow)
  return (
    <box
      flexGrow={1}
      flexShrink={1}
      borderStyle="rounded"
      borderColor={props.focused ? theme.focusAccent : props.inactiveBorder}
      renderAfter={
        props.workingFlow
          ? runningPaneFlow(
              props.taskInk ?? theme.focusAccent,
              props.inactiveBorder,
              props.focused,
              breath,
              props.taskInk ? TASK_PARTNER_HUE_DEG : undefined,
            )
          : undefined
      }
      title={props.workingFlow ? props.title : undefined}
      onMouseUp={props.onActivate}
    >
      {props.children}
    </box>
  )
}

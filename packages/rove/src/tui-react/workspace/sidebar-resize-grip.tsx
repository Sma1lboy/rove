/** @jsxImportSource @opentui/react */

import type { GestureMouseEvent } from "./sidebar-resize-gesture"

export interface SidebarResizeGripProps {
  readonly width: number
  readonly onGripDown: (event: GestureMouseEvent) => void
}

export function SidebarResizeGrip(props: SidebarResizeGripProps) {
  return <box position="absolute" top={0} bottom={0} left={props.width - 1} width={1} onMouseDown={props.onGripDown} />
}

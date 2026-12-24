import { Button } from "@sma1lboy/rove-ui/button.tsx"
import type { ReactNode } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { StatusGlyph } from "../status/status-orb.tsx"

export function SessionPill(props: {
  task: TaskRow
  onOpen: (taskId: string) => void
  current?: boolean
  variant?: "pill" | "mention"
  children?: ReactNode
}) {
  const { task } = props
  return (
    <Button
      variant={props.variant ?? "pill"}
      hit="tight"
      aria-current={props.current}
      title={task.title}
      data-session={task.id}
      onClick={() => props.onOpen(task.id)}
    >
      <StatusGlyph status={task.rowStatus} />
      <span className="max-w-48 truncate">{task.label || task.title}</span>
      {props.children}
    </Button>
  )
}

import type { ReactNode } from "react"
import { EngineIcon } from "../brand/engine-icon.tsx"
import { projectHead } from "../rail/rail.ts"
import { CHIPS, ROW_TITLE_RAIL, ROW_TITLE_RUNNING, rowClass } from "../rail/row.ts"

export const LAUNCH_HEAD = `${projectHead({ moving: false, dragging: false, grab: false })} narrow:mb-0`
export const LAUNCH_HEAD_TEXT =
  "truncate narrow:flex narrow:min-h-11 narrow:items-center narrow:tracking-[0.06em] narrow:uppercase"

export function LaunchRailRow(props: {
  readonly id: string
  readonly title: string
  readonly selected: boolean
  readonly running: boolean
  readonly icon: boolean
  readonly state: ReactNode
  readonly status: ReactNode
  readonly onClick: () => void
}) {
  return (
    <button
      type="button"
      data-launch={props.id}
      className={rowClass({ selected: props.selected, moving: false, lifted: false, size: "rail" })}
      onClick={props.onClick}
    >
      {props.icon && <EngineIcon icon={undefined} blank />}
      <span className={`${ROW_TITLE_RAIL} ${props.running ? ROW_TITLE_RUNNING : ""}`}>{props.title}</span>
      <span className={`${CHIPS} ml-auto items-center`}>
        {props.state}
        {props.status}
      </span>
    </button>
  )
}

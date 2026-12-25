import type { ReactNode } from "react"
import { SETTINGS_NAME, SETTINGS_NOTE } from "./settings-recipes"

export const CARD_NAME_LINE = "flex min-w-0 items-baseline gap-2 [&>:nth-child(2)]:max-w-[50%]"
export const CARD_HEAD = "flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2"
export const CARD_HEAD_TITLE = "flex min-w-0 grow basis-60 items-center gap-3"

export function CardHead(props: {
  mark?: ReactNode
  name: ReactNode
  badge?: ReactNode
  note: ReactNode
  children?: ReactNode
}) {
  return (
    <div className={CARD_HEAD}>
      <span className={CARD_HEAD_TITLE}>
        {props.mark}
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={CARD_NAME_LINE}>
            <span className={SETTINGS_NAME}>{props.name}</span>
            {props.badge}
          </span>
          <span className={SETTINGS_NOTE}>{props.note}</span>
        </span>
      </span>
      {props.children}
    </div>
  )
}

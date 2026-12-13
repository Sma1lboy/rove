import type { ReactNode } from "react"
import { CARD_HEAD, CARD_HEAD_TITLE, CARD_NAME_LINE, SETTINGS_NAME, SETTINGS_NOTE } from "./settings.ts"

export function ConnectorHead(props: {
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

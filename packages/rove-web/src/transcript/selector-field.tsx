import type { KeyboardEvent, ReactNode, Ref } from "react"
import { KB_GROUP } from "../ui/pages/kanban.ts"

const ROLE = { choice: "radiogroup", list: "listbox", cells: "group" } as const

export function SelectorField(props: {
  label: string
  kind?: keyof typeof ROLE
  className?: string
  fieldRef?: Ref<HTMLDivElement>
  onKeyDown: (e: KeyboardEvent) => void
  onClick?: () => void
  children: ReactNode
}) {
  return (
    <div
      ref={props.fieldRef}
      role={ROLE[props.kind ?? "choice"]}
      tabIndex={0}
      aria-label={props.label}
      className={`${KB_GROUP} ${props.className ?? ""}`}
      onKeyDown={props.onKeyDown}
      onClick={props.onClick}
    >
      {props.children}
    </div>
  )
}

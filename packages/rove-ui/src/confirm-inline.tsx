import type { ReactNode } from "react"
import { Button, type ButtonTone } from "./button"
import { Arrive } from "./motion"

export const CONFIRM_INLINE =
  "flex flex-col gap-2 rounded-sm border-hairline border-border bg-secondary px-3 py-2.5 [&_p]:m-0 [&_p]:text-meta [&_p]:text-muted-foreground"
const ACTIONS = "flex flex-wrap items-center justify-end gap-2.5"

export function ConfirmInline(props: {
  title?: ReactNode
  body: ReactNode
  action: ReactNode
  cancelLabel?: ReactNode
  tone?: ButtonTone
  busy?: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <Arrive fresh plain leave={() => true}>
      <div className={CONFIRM_INLINE}>
        {props.title && <strong>{props.title}</strong>}
        <p>{props.body}</p>
        <div className={ACTIONS}>
          <Button disabled={props.busy} onClick={props.onCancel}>{props.cancelLabel ?? "Cancel"}</Button>
          <Button tone={props.tone ?? "danger"} disabled={props.busy} onClick={props.onConfirm}>
            {props.action}
          </Button>
        </div>
      </div>
    </Arrive>
  )
}

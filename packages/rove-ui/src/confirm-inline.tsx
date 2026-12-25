import { type ReactNode, useEffect, useRef } from "react"
import { Button, type ButtonTone } from "./button"
import { Arrive } from "./motion"

export const CONFIRM_INLINE =
  "flex flex-col gap-1 rounded-overlay border-hairline border-border/60 bg-canvas px-4 py-3.5 font-sans text-body [&_p]:m-0 [&_p]:text-meta [&_p]:leading-[1.5] [&_p]:text-pretty [&_p]:text-subtle-foreground"
const ACTIONS = "mt-2.5 flex flex-wrap items-center justify-end gap-2"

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
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current
    const grown = el?.getAnimations?.().map((run) => run.finished) ?? []
    void Promise.allSettled(grown).then(() => el?.isConnected && el.scrollIntoView?.({ block: "nearest" }))
  }, [])
  return (
    <Arrive fresh plain leave={() => true} ref={box}>
      <div className={CONFIRM_INLINE}>
        {props.title && <strong className="font-semibold">{props.title}</strong>}
        <p>{props.body}</p>
        <div className={ACTIONS}>
          <Button tone="raised" disabled={props.busy} onClick={props.onCancel}>
            {props.cancelLabel ?? "Cancel"}
          </Button>
          <Button tone={props.tone ?? "danger"} disabled={props.busy} onClick={props.onConfirm}>
            {props.action}
          </Button>
        </div>
      </div>
    </Arrive>
  )
}

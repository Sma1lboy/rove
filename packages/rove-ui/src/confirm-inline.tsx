import { type ReactNode, useEffect, useRef } from "react"
import { Button, type ButtonTone } from "./button"
import { Arrive } from "./motion"

export const CONFIRM_INLINE =
  "flex flex-col gap-1 rounded-overlay border-hairline border-border bg-secondary p-edge-4 font-sans text-body [&_p]:m-0 [&_p]:text-meta [&_p]:leading-[1.5] [&_p]:text-pretty [&_p]:text-subtle-foreground"
const ACTIONS = "mt-3 flex flex-wrap items-center justify-end gap-2"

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
    el?.querySelector("button")?.focus({ preventScroll: true })
    const grown = el?.getAnimations?.().map((run) => run.finished) ?? []
    void Promise.allSettled(grown).then(() => el?.isConnected && el.scrollIntoView?.({ block: "nearest" }))
  }, [])
  return (
    <Arrive fresh plain leave={() => true} ref={box}>
      <div
        className={CONFIRM_INLINE}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || props.busy) return
          e.stopPropagation()
          props.onCancel()
        }}
      >
        {props.title && <strong className="font-semibold">{props.title}</strong>}
        <p>{props.body}</p>
        <div className={ACTIONS}>
          <Button
            size="lg"
            tone="raised"
            aria-disabled={props.busy || undefined}
            onClick={() => {
              if (!props.busy) props.onCancel()
            }}
          >
            {props.cancelLabel ?? "Cancel"}
          </Button>
          <Button size="lg" tone={props.tone ?? "danger"} busy={props.busy} onClick={props.onConfirm}>
            {props.action}
          </Button>
        </div>
      </div>
    </Arrive>
  )
}

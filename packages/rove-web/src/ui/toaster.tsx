import { IconAlertCircle, IconAlertTriangle, IconCheck, IconHelpCircle, IconX } from "@tabler/icons-react"
import { type CSSProperties, useEffect } from "react"
import { Toaster, toast as sonnerToast } from "sonner"
import { useNarrow } from "../layout.ts"
import { useMode } from "../task-colors.ts"
import { type Toast, type ToastTone, setToastDriver } from "../ui.ts"

const TOASTER_STYLE = { "--width": "380px" } as CSSProperties

const PILL_BASE =
  "group relative inline-flex w-fit max-w-full items-center gap-2 border-hairline border-line bg-float font-sans text-[12.5px] leading-[1.4] text-ink shadow-popover transition-[background-color,border-color,opacity] duration-150 motion-reduce:transition-none"
const PILL_ACTION =
  "flex-none cursor-pointer whitespace-nowrap rounded-full bg-hover px-2.5 py-[3px] font-sans text-meta font-medium text-ink transition-[background-color,transform] duration-120 hover:bg-menu active:scale-97 motion-reduce:active:scale-none focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus"
const PILL_CLOSE =
  "absolute -top-1.5 -left-1.5 grid size-4.5 cursor-pointer place-items-center rounded-full border-hairline border-line bg-float text-muted opacity-0 shadow-popover transition-[opacity,background-color,color] duration-120 hover:bg-menu hover:text-ink group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus touch:opacity-100"
const PILL_TEXT = "min-w-0 flex-1 font-[450] text-ink wrap-anywhere"

export const TOAST_TILE_CARD =
  "inline-flex w-fit max-w-full items-center gap-2 rounded-full border-hairline border-line bg-float py-1.5 pr-2 pl-3 font-sans text-[12.5px] font-[450] leading-[1.4] text-ink shadow-popover"
export const TOAST_TILE_ACTION =
  "flex-none whitespace-nowrap rounded-full bg-hover px-2.5 py-[3px] font-sans text-meta font-medium text-ink"

function ToneIcon({ tone }: { readonly tone: ToastTone }) {
  if (tone === "success")
    return <IconCheck className="size-3.5 flex-none text-success" stroke={2.2} aria-hidden="true" />
  if (tone === "question")
    return <IconHelpCircle className="size-[15px] flex-none text-warning" stroke={1.9} aria-hidden="true" />
  if (tone === "warning")
    return <IconAlertTriangle className="size-[15px] flex-none text-warning" stroke={1.9} aria-hidden="true" />
  if (tone === "error")
    return <IconAlertCircle className="size-[15px] flex-none text-error" stroke={1.9} aria-hidden="true" />
  return null
}

function PillToast({
  item,
  onClose,
  onAction,
}: {
  readonly item: Toast
  readonly onClose: () => void
  readonly onAction?: () => void
}) {
  const multi = item.text.length > 42 || item.text.includes("\n")
  const shape = multi
    ? item.action
      ? "rounded-[14px] py-2 pr-2.5 pl-3"
      : "rounded-[14px] py-2 px-3"
    : item.action
      ? "rounded-full py-1.5 pr-2 pl-3"
      : "rounded-full py-1.5 px-3.25"

  if (!item.action) {
    return (
      <button
        type="button"
        data-pill-toast
        onClick={onClose}
        className={`${PILL_BASE} ${shape} cursor-pointer text-left hover:border-line-active`}
      >
        <ToneIcon tone={item.tone} />
        <span className={PILL_TEXT}>{item.text}</span>
      </button>
    )
  }

  return (
    <div data-pill-toast className={`${PILL_BASE} ${shape}`}>
      <button type="button" className={PILL_CLOSE} onClick={onClose} aria-label="Dismiss">
        <IconX className="size-2.5" stroke={2.25} aria-hidden="true" />
      </button>
      <ToneIcon tone={item.tone} />
      <span className={PILL_TEXT}>{item.text}</span>
      <button type="button" className={PILL_ACTION} onClick={onAction}>
        {item.action.label}
      </button>
    </div>
  )
}

function pushSonnerToast(item: Toast, duration: number, onGone: (id: number) => void): void {
  const close = () => {
    onGone(item.id)
    sonnerToast.dismiss(item.id)
  }
  const runAction = item.action
    ? () => {
        onGone(item.id)
        sonnerToast.dismiss(item.id)
        item.action?.run()
      }
    : undefined

  sonnerToast.custom(() => <PillToast item={item} onClose={close} onAction={runAction} />, {
    id: item.id,
    duration,
    onDismiss: () => onGone(item.id),
    onAutoClose: () => onGone(item.id),
  })
}

const SONNER_DRIVER = {
  push: pushSonnerToast,
  dismiss: (id: number) => void sonnerToast.dismiss(id),
}

export function ToastHost() {
  const narrow = useNarrow()
  const mode = useMode()
  useEffect(() => {
    setToastDriver(SONNER_DRIVER)
    return () => setToastDriver(null)
  }, [])
  return (
    <Toaster
      theme={mode}
      position={narrow ? "top-center" : "bottom-right"}
      visibleToasts={3}
      gap={10}
      offset={narrow ? undefined : { bottom: 38, right: 16 }}
      mobileOffset={{ top: 52, left: 12, right: 12 }}
      swipeDirections={narrow ? ["top", "right"] : ["right", "bottom"]}
      style={TOASTER_STYLE}
      toastOptions={{
        unstyled: true,
        className:
          "flex w-full justify-end narrow:justify-center origin-bottom-right narrow:origin-top [&[data-expanded=false][data-front=false]_[data-pill-toast]>*]:opacity-0",
      }}
    />
  )
}

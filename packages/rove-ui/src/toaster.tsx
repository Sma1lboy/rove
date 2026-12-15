import { IconX } from "@tabler/icons-react"
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react"
import { Toaster as Sonner, toast as sonner } from "sonner"
import { usePhoneWide } from "./phone-wide"

export type ToastTone = "info" | "success" | "warning" | "error" | "question"

export interface ToastItem {
  readonly id: number | string
  readonly text: string
  readonly tone: ToastTone
  readonly action?: { readonly label: string; readonly run: () => void }
}

const TOASTER_STYLE = { "--width": "380px" } as CSSProperties

const PILL_BASE =
  "group relative inline-flex w-fit max-w-full items-center gap-2 border-hairline border-border bg-popover font-sans text-meta leading-[1.4] text-foreground shadow-popover transition-[background-color,border-color,opacity] duration-120 motion-reduce:transition-none"
const PILL_ACTION =
  "flex-none cursor-pointer whitespace-nowrap rounded-full bg-accent px-2.5 py-[3px] font-sans text-meta font-medium text-foreground transition-[background-color,transform] duration-120 hover:bg-selected active:scale-97 motion-reduce:active:scale-none focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring"
const PILL_CLOSE =
  "-mr-0.5 grid size-5 flex-none cursor-pointer place-items-center rounded-full text-muted-foreground transition-[background-color,color] duration-120 hover:bg-accent hover:text-foreground focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring"
const PILL_CLOSE_MARK =
  "-mr-0.5 grid size-5 flex-none place-items-center text-muted-foreground group-hover:text-foreground"
const PILL_TEXT = "min-w-0 flex-1 font-medium text-foreground wrap-anywhere"

export const TOAST_TILE_CARD =
  "inline-flex w-fit max-w-full items-center gap-2 rounded-full border-hairline border-border bg-popover py-1.5 pr-2 pl-3 font-sans text-meta font-medium leading-[1.4] text-foreground shadow-popover"
export const TOAST_TILE_ACTION =
  "flex-none whitespace-nowrap rounded-full bg-accent px-2.5 py-[3px] font-sans text-meta font-medium text-foreground"

const TONE_DOT: Record<ToastTone, string | null> = {
  info: null,
  success: "bg-success",
  warning: "bg-warning",
  question: "bg-warning",
  error: "bg-destructive",
}

function ToneDot({ tone }: { tone: ToastTone }) {
  const colour = TONE_DOT[tone]
  return colour && <span className={`size-1.5 flex-none rounded-full ${colour}`} aria-hidden="true" />
}

export function ToastPill({
  item,
  icon,
  dismissLabel = "Dismiss",
  onClose,
  onAction,
}: {
  item: ToastItem
  icon?: ReactNode
  dismissLabel?: string
  onClose: () => void
  onAction?: () => void
}) {
  const mark = icon ?? <ToneDot tone={item.tone} />
  const multi = item.text.length > 42 || item.text.includes("\n")
  const shape = multi ? "rounded-lg py-2 pr-2.5 pl-3" : "rounded-full py-1.5 pr-2 pl-3"

  if (!item.action) {
    return (
      <button
        type="button"
        data-pill-toast
        onClick={onClose}
        className={`${PILL_BASE} ${shape} cursor-pointer text-left hover:border-border-strong`}
      >
        {mark}
        <span className={PILL_TEXT}>{item.text}</span>
        <span className={PILL_CLOSE_MARK} aria-hidden="true">
          <IconX className="size-3" stroke={2} />
        </span>
      </button>
    )
  }

  return (
    <div data-pill-toast className={`${PILL_BASE} ${shape}`}>
      {mark}
      <span className={PILL_TEXT}>{item.text}</span>
      <button type="button" className={PILL_ACTION} onClick={onAction}>
        {item.action.label}
      </button>
      <button type="button" className={PILL_CLOSE} onClick={onClose} aria-label={dismissLabel}>
        <IconX className="size-3" stroke={2} aria-hidden="true" />
      </button>
    </div>
  )
}

export const dismissToast = (id: number | string): void => void sonner.dismiss(id)

export function showToast(
  item: ToastItem,
  options: { duration?: number; icon?: ReactNode; dismissLabel?: string; onGone?: () => void } = {},
): void {
  const gone = () => options.onGone?.()
  const close = () => {
    gone()
    sonner.dismiss(item.id)
  }
  const runAction = () => {
    close()
    item.action?.run()
  }
  sonner.custom(
    () => (
      <ToastPill
        item={item}
        icon={options.icon}
        dismissLabel={options.dismissLabel}
        onClose={close}
        onAction={item.action && runAction}
      />
    ),
    { id: item.id, duration: options.duration, onDismiss: gone, onAutoClose: gone },
  )
}

const hosts: symbol[] = []
const hostChanged = new Set<() => void>()

function useFirstHost(): boolean {
  const [me] = useState(() => Symbol("toaster"))
  const [first, setFirst] = useState(false)
  useEffect(() => {
    const check = () => setFirst(hosts[0] === me)
    hosts.push(me)
    hostChanged.add(check)
    for (const each of hostChanged) each()
    return () => {
      hosts.splice(hosts.indexOf(me), 1)
      hostChanged.delete(check)
      for (const each of hostChanged) each()
    }
  }, [me])
  return first
}

export function Toaster(props: { narrow?: boolean; theme?: "light" | "dark" | "system" }) {
  const measured = usePhoneWide()
  const narrow = props.narrow ?? measured
  const first = useFirstHost()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const sync = () => {
      const width = el.querySelector<HTMLElement>("[data-front=true] [data-pill-toast]")?.offsetWidth
      if (width) el.style.setProperty("--front-toast-width", `${width}px`)
    }
    const seen = new MutationObserver(sync)
    seen.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-front"] })
    return () => seen.disconnect()
  }, [])
  return (
    <div ref={box} className="contents">
      {first && (
        <Sonner
          theme={props.theme}
          position={narrow ? "top-center" : "bottom-right"}
          visibleToasts={3}
          gap={10}
          offset={narrow ? undefined : { bottom: 16, right: 16 }}
          mobileOffset={{ top: 52, left: 12, right: 12 }}
          swipeDirections={narrow ? ["top"] : ["bottom", "right"]}
          style={TOASTER_STYLE}
          toastOptions={{
            unstyled: true,
            className:
              "flex w-full justify-end narrow:justify-center origin-bottom-right narrow:origin-top [&[data-expanded=false][data-front=false]_[data-pill-toast]]:h-(--front-toast-height) [&[data-expanded=false][data-front=false]_[data-pill-toast]]:w-(--front-toast-width) [&[data-expanded=false][data-front=false]_[data-pill-toast]]:overflow-hidden [&[data-expanded=false][data-front=false]_[data-pill-toast]]:shadow-none [&[data-expanded=false][data-front=false]_[data-pill-toast]>*]:opacity-0",
          }}
        />
      )}
    </div>
  )
}

import { type Placement, autoUpdate, computePosition, flip, offset, shift, size } from "@floating-ui/dom"
import { bindLayer, keepFocus } from "@ui-sdk/core"
import { type ComponentProps, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { buttonClass } from "./button"
import { reducedMotion, turnRound } from "./motion"
import { usePhoneWide } from "./phone-wide"
import { CLIP, popClass } from "./popover-recipes"
import { Sheet } from "./sheet"

type ButtonExtras = Omit<ComponentProps<"button">, "children" | "className" | "onClick" | "type" | "title" | "ref"> &
  Record<`data-${string}`, string | undefined>

const POP_LEAVE_MS = 140
const POP_PAD = 8
const POP_GAP = 4

function clipRightEdge(el: HTMLElement): number {
  let edge = window.innerWidth - POP_PAD
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowX
    if (overflow === "hidden" || overflow === "clip" || overflow === "auto" || overflow === "scroll") {
      edge = Math.min(edge, node.getBoundingClientRect().right - POP_PAD)
    }
  }
  return edge
}

function preferredAlign(anchor: HTMLElement, width: number, align?: "start" | "end"): "start" | "end" {
  if (align === "end") return "end"
  const box = anchor.getBoundingClientRect()
  const rightEdge = clipRightEdge(anchor)
  if (box.left + width > rightEdge && box.right - width >= POP_PAD) return "end"
  return align ?? "start"
}

export function Popover(props: {
  label: ReactNode
  title: string
  noTip?: boolean
  disabled?: boolean
  align?: "start" | "end"
  sans?: boolean
  narrow?: boolean
  tall?: boolean
  className?: string
  wrapClassName?: string
  button?: ButtonExtras
  refocusOnAway?: boolean
  popup?: "menu" | "listbox" | "dialog" | "true"
  onOpen?: () => void
  onClose?: () => void
  children: (close: () => void) => ReactNode
}) {
  const [phase, setPhase] = useState<"closed" | "open" | "leaving">("closed")
  const [resolvedAlign, setResolvedAlign] = useState<"start" | "end">(props.align === "end" ? "end" : "start")
  const [below, setBelow] = useState(false)
  const open = phase === "open"
  const leaving = phase === "leaving"
  const measured = usePhoneWide()
  const narrow = props.narrow ?? measured
  const onClose = useRef(props.onClose)
  onClose.current = props.onClose
  const opened = useRef(false)
  useEffect(() => {
    if (phase !== "closed") opened.current = true
    else if (opened.current) onClose.current?.()
  }, [phase])
  useEffect(() => {
    if (!leaving) return
    const timer = window.setTimeout(() => setPhase("closed"), POP_LEAVE_MS)
    return () => window.clearTimeout(timer)
  }, [leaving])
  const root = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const anchor = root.current
    const el = pop.current
    if (!open || narrow || !anchor || !el) return
    const side = preferredAlign(anchor, el.offsetWidth, props.align)
    setResolvedAlign(side)
    const box = anchor.getBoundingClientRect()
    const rawX = side === "end" ? box.right - el.offsetWidth : box.left
    const x0 = Math.max(POP_PAD, Math.min(window.innerWidth - POP_PAD - el.offsetWidth, rawX))
    const rawY = box.top - POP_GAP - el.offsetHeight
    const y0 = rawY >= POP_PAD ? rawY : Math.min(window.innerHeight - POP_PAD - el.offsetHeight, box.bottom + POP_GAP)
    el.style.left = `${Math.round(x0)}px`
    el.style.top = `${Math.round(Math.max(POP_PAD, y0))}px`
    setBelow(rawY < POP_PAD)
    const placement: Placement = side === "end" ? "top-end" : "top-start"
    const fallbackPlacements: Placement[] =
      side === "end" ? ["top-start", "bottom-end", "bottom-start"] : ["top-end", "bottom-start", "bottom-end"]
    let live = true
    const update = () => {
      void computePosition(anchor, el, {
        strategy: "fixed",
        placement,
        middleware: [
          offset(POP_GAP),
          flip({ fallbackPlacements, padding: POP_PAD }),
          shift({ padding: POP_PAD }),
          size({
            padding: POP_PAD,
            apply: ({ availableHeight }) => {
              el.style.maxHeight = `min(${Math.floor(availableHeight)}px, ${props.tall ? "680px" : "50vh, 420px"})`
            },
          }),
        ],
      }).then((pos) => {
        if (!live) return
        el.style.left = `${Math.round(pos.x)}px`
        el.style.top = `${Math.round(pos.y)}px`
        setResolvedAlign(pos.placement.endsWith("-end") ? "end" : "start")
        setBelow(pos.placement.startsWith("bottom"))
      })
    }
    const stop = autoUpdate(anchor, el, update)
    return () => {
      live = false
      stop()
    }
  }, [open, narrow, props.align, props.tall])
  const dismiss = (refocus: boolean) => {
    if (narrow || reducedMotion()) setPhase("closed")
    else {
      turnRound(pop.current)
      setPhase((now) => (now === "open" ? "leaving" : now))
    }
    if (refocus) keepFocus(() => button.current ?? undefined)
  }
  const close = () => dismiss(true)
  const away = useRef(props.refocusOnAway)
  away.current = props.refocusOnAway
  // biome-ignore lint/correctness/useExhaustiveDependencies: dismiss reads only narrow, already listed
  useEffect(() => {
    const el = pop.current
    if (!open || narrow || !el) return
    return bindLayer(el, {
      contains: (node) => Boolean(root.current?.contains(node)),
      onDismiss: (reason, e) => {
        if (reason === "escape-key") {
          e.stopPropagation()
          return dismiss(true)
        }
        const target = e.target
        if (
          away.current &&
          target instanceof Element &&
          !target.closest("button, input, textarea, select, a, [contenteditable]")
        ) {
          requestAnimationFrame(() => button.current?.focus({ preventScroll: true }))
        }
        dismiss(false)
      },
    })
  }, [open, narrow])
  return (
    <span
      ref={root}
      className={props.wrapClassName ?? "relative inline-flex max-w-full min-w-0"}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
    >
      <button
        ref={button}
        {...props.button}
        type="button"
        className={props.className ?? `${buttonClass()} min-w-0 gap-1 aria-expanded:bg-selected`}
        title={props.noTip ? undefined : props.title}
        aria-haspopup={props.popup ?? "menu"}
        aria-expanded={open}
        disabled={props.disabled}
        onClick={() => {
          if (open) return dismiss(false)
          props.onOpen?.()
          turnRound(pop.current)
          setPhase("open")
        }}
      >
        {typeof props.label === "string" ? <span className={CLIP}>{props.label}</span> : props.label}
      </button>
      {phase !== "closed" &&
        (narrow ? (
          <Sheet label={props.title} tall={props.tall} onClose={close}>
            {(slide) => <div className="flex min-h-0 flex-col">{props.children(slide)}</div>}
          </Sheet>
        ) : (
          createPortal(
            <div
              ref={pop}
              className={popClass(leaving, { align: resolvedAlign, below, sans: props.sans, tall: props.tall })}
              inert={leaving || undefined}
              aria-hidden={leaving || undefined}
              onAnimationEnd={(e) => {
                if (leaving && e.target === e.currentTarget) setPhase("closed")
              }}
            >
              {props.children(close)}
            </div>,
            document.body,
          )
        ))}
    </span>
  )
}

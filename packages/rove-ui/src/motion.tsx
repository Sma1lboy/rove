import { type PointerEvent, type ReactNode, type Ref, useLayoutEffect, useRef, useState } from "react"
import { cn } from "./cn"

export const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches

const letGo = (e: PointerEvent<HTMLElement>) => {
  delete e.currentTarget.dataset.press
}

export const PRESS = {
  onPointerDown: (e: PointerEvent<HTMLElement>) => {
    if (e.button === 0) e.currentTarget.dataset.press = ""
  },
  onPointerUp: letGo,
  onPointerCancel: letGo,
  onPointerLeave: letGo,
}

const ROW_STEP_MS = 30
const ROW_STEPS = 4

export function rowsIn(list: Element | null): void {
  if (!list || reducedMotion()) return
  list.querySelectorAll("button, [role=option]").forEach((row, i) => {
    for (const part of row.children)
      part.animate?.([{ opacity: 0, translate: "0 6px" }, {}], {
        delay: Math.min(i, ROW_STEPS) * ROW_STEP_MS,
        duration: 160,
        easing: "cubic-bezier(0.2, 0, 0, 1)",
        fill: "backwards",
      })
  })
}

export function turnRound(el: Element | null, from = el): void {
  if (!el || !from || reducedMotion() || !from.getAnimations?.().some((a) => a.playState === "running")) return
  const { opacity, translate, scale, transform } = getComputedStyle(from)
  requestAnimationFrame(() => {
    for (const { effect } of el.getAnimations()) {
      if (!(effect instanceof KeyframeEffect)) continue
      effect.setKeyframes([{ opacity, translate, scale, transform }, { ...effect.getKeyframes().at(-1) }])
    }
  })
}

export function Fold({ open, className, children }: { open: boolean; className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-180 ease-snap motion-reduce:transition-none",
        open ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0",
        className,
      )}
      inert={!open}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  )
}

export function Swap({
  on,
  className,
  children,
}: { on: string | number | boolean; className?: string; children: ReactNode }) {
  return (
    <span key={String(on)} className={cn("animate-blur-in motion-reduce:animate-none", className)}>
      {children}
    </span>
  )
}

export const ARRIVE_OUT_MS = 200
export const ARRIVE_OUT = "grid animate-row-out motion-reduce:hidden"

export function Arrive({
  fresh,
  leave,
  plain = false,
  as: Tag = "div",
  ref,
  children,
}: {
  fresh: boolean
  leave?: () => boolean
  plain?: boolean
  as?: "div" | "li"
  ref?: Ref<HTMLElement>
  children: ReactNode
}) {
  const own = useRef<HTMLElement>(null)
  const leaveRef = useRef(leave)
  leaveRef.current = leave
  useLayoutEffect(() => {
    const el = own.current
    const gap = (plain && el?.parentElement && Number.parseFloat(getComputedStyle(el.parentElement).rowGap)) || 0
    el?.style.setProperty("--fold-gap", `${gap}px`)
    return () => {
      if (!el?.parentNode || reducedMotion() || !leaveRef.current?.()) return
      const ghost = document.createElement(Tag)
      ghost.className = plain ? "grid animate-fold-out motion-reduce:hidden" : ARRIVE_OUT
      ghost.style.setProperty("--fold-gap", `${gap}px`)
      ghost.inert = true
      ghost.setAttribute("aria-hidden", "true")
      const inner = ghost.appendChild(document.createElement("div"))
      inner.className = "min-h-0 overflow-hidden"
      for (const node of el.firstElementChild?.children ?? []) inner.append(node.cloneNode(true))
      el.parentNode.insertBefore(ghost, el)
      window.setTimeout(() => ghost.remove(), ARRIVE_OUT_MS + 60)
    }
  }, [plain, Tag])
  return (
    <Tag
      ref={(node: HTMLElement | null) => {
        own.current = node
        if (typeof ref === "function") ref(node)
        else if (ref) ref.current = node
      }}
      className={fresh ? `grid ${plain ? "animate-fold-in" : "animate-row-in"} motion-reduce:animate-none` : "contents"}
    >
      <div
        className={
          fresh
            ? `min-h-0 overflow-hidden ${plain ? "" : "rounded-item animate-row-new motion-reduce:animate-none"}`
            : "contents"
        }
      >
        {children}
      </div>
    </Tag>
  )
}

/**
 * One word of an ordered list, rolled to like a wheel: a later word comes up from below. The strip is one
 * transition, so a second change turns from wherever it is.
 */
export function RollWord({
  words,
  value,
  ref,
  wordClass,
}: { words: readonly string[]; value: string; ref?: Ref<HTMLSpanElement>; wordClass?: string }) {
  const at = Math.max(0, words.indexOf(value))
  const strip = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState<string>()
  useLayoutEffect(() => {
    const measure = () => {
      const word = strip.current?.children[at]
      if (word) setWidth(getComputedStyle(word).width)
    }
    measure()
    void document.fonts?.ready.then(measure)
  })
  return (
    <span
      ref={ref}
      aria-hidden="true"
      // the right padding is room for a longer word while the width is still on its way
      className="-mr-3 box-content inline-block h-6 flex-none overflow-hidden pr-3 text-left [mask-image:linear-gradient(transparent,#000_20%,#000_80%,transparent)] transition-[width] duration-120 ease-snap motion-reduce:transition-none"
      style={{ width }}
    >
      <span
        ref={strip}
        className="flex flex-col items-start transition-[translate] duration-180 ease-snap motion-reduce:transition-none"
        style={{ translate: `0 ${at * -1.5}rem` }}
      >
        {words.map((word) => (
          <span
            key={word}
            data-roll={word === value ? "on" : undefined}
            // drawn by CSS so the words off the window are no part of the control's text
            data-word={word}
            className={cn("h-6 flex-none leading-6 whitespace-pre before:content-[attr(data-word)]", word && wordClass)}
          />
        ))}
      </span>
    </span>
  )
}

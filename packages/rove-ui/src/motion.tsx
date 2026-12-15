import { type ReactNode, type Ref, useLayoutEffect, useRef } from "react"
import { cn } from "./cn"

const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches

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
  appear = true,
  children,
}: { on: string | number | boolean; className?: string; appear?: boolean; children: ReactNode }) {
  const first = useRef(on)
  const changed = useRef(false)
  if (on !== first.current) changed.current = true
  return (
    <span
      key={String(on)}
      className={cn((appear || changed.current) && "animate-blur-in motion-reduce:animate-none", className)}
    >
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
  ref,
  children,
}: {
  fresh: boolean
  leave?: () => boolean
  plain?: boolean
  ref?: Ref<HTMLDivElement>
  children: ReactNode
}) {
  const own = useRef<HTMLDivElement>(null)
  const leaveRef = useRef(leave)
  leaveRef.current = leave
  useLayoutEffect(() => {
    const el = own.current
    const gap = (plain && el?.parentElement && Number.parseFloat(getComputedStyle(el.parentElement).rowGap)) || 0
    el?.style.setProperty("--fold-gap", `${gap}px`)
    return () => {
      if (!el?.parentNode || reducedMotion() || !leaveRef.current?.()) return
      const ghost = document.createElement("div")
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
  }, [plain])
  return (
    <div
      ref={(node) => {
        own.current = node
        if (typeof ref === "function") ref(node)
        else if (ref) ref.current = node
      }}
      className={fresh ? `grid ${plain ? "animate-fold-in" : "animate-row-in"} motion-reduce:animate-none` : "contents"}
    >
      <div
        className={
          fresh
            ? `min-h-0 overflow-hidden ${plain ? "" : "rounded-sm animate-row-new motion-reduce:animate-none"}`
            : "contents"
        }
      >
        {children}
      </div>
    </div>
  )
}

import { type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { JumpToLatest } from "../chat-composer"
import { cn } from "../cn"
import { reducedMotion } from "../motion"

const NEAR = 48

export function useStickToBottom(): {
  viewport: RefObject<HTMLDivElement | null>
  content: RefObject<HTMLDivElement | null>
  pinned: boolean
  toBottom: (smooth?: boolean) => void
} {
  const viewport = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const stuck = useRef(true)
  const [pinned, setPinned] = useState(true)
  const toBottom = useCallback((smooth = false) => {
    const el = viewport.current
    if (!el) return
    stuck.current = true
    setPinned(true)
    el.scrollTo({ top: el.scrollHeight, behavior: smooth && !reducedMotion() ? "smooth" : "instant" })
  }, [])
  useLayoutEffect(() => {
    const el = viewport.current
    if (el) el.scrollTop = el.scrollHeight
  }, [])
  useEffect(() => {
    const el = viewport.current
    const inner = content.current
    if (!el || !inner) return
    let last = el.scrollTop
    const onScroll = () => {
      const near = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR
      if (el.scrollTop < last && !near) stuck.current = false
      else if (near) stuck.current = true
      last = el.scrollTop
      setPinned(stuck.current)
    }
    const follow = new ResizeObserver(() => {
      if (stuck.current) el.scrollTop = el.scrollHeight
      else setPinned(false)
    })
    el.addEventListener("scroll", onScroll, { passive: true })
    follow.observe(inner)
    follow.observe(el)
    return () => {
      el.removeEventListener("scroll", onScroll)
      follow.disconnect()
    }
  }, [])
  return { viewport, content, pinned, toBottom }
}

export function ConversationDivider({
  action,
  className,
  children,
}: {
  action?: ReactNode
  className?: string
  children: ReactNode
}) {
  const line = <span className="h-0 min-w-4 flex-1 border-0 border-t-hairline border-solid border-border" />
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-3 font-sans text-meta text-subtle-foreground motion-safe:animate-fade-in",
        className,
      )}
      data-divider=""
    >
      {line}
      <span className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 text-center text-balance wrap-anywhere">{children}</span>
        {action}
      </span>
      {line}
    </div>
  )
}

export function Conversation({
  label = "Conversation",
  jumpLabel = "Jump to latest",
  empty,
  className,
  contentClassName,
  children,
}: {
  label?: string
  jumpLabel?: string
  empty?: ReactNode
  className?: string
  contentClassName?: string
  children?: ReactNode
}) {
  const { viewport, content, pinned, toBottom } = useStickToBottom()
  return (
    <div className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col", className)}>
      <div
        ref={viewport}
        role="log"
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region has to take focus so the keyboard can scroll it
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto scrollbar-quiet overscroll-contain [overflow-anchor:none] [mask-image:linear-gradient(to_bottom,transparent,#000_12px)] [scrollbar-gutter:stable_both-edges] focus-visible:outline-none"
      >
        <div
          ref={content}
          className={cn(
            "mx-auto flex min-h-full w-full max-w-(--conversation-width,46rem) flex-col gap-6 px-4 pt-6 pb-8",
            contentClassName,
          )}
        >
          {empty ? <div className="m-auto flex flex-col items-center gap-3 text-center">{empty}</div> : children}
        </div>
      </div>
      {!pinned && !empty && (
        <span className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center *:pointer-events-auto">
          <JumpToLatest label={jumpLabel} onClick={() => toBottom(true)} />
        </span>
      )}
    </div>
  )
}

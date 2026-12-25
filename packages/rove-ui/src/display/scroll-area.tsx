import {
  ScrollAreaContent,
  ScrollArea as ScrollAreaRoot,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area"
import type { ReactNode } from "react"
import { cn } from "../cn"

const FADE_Y =
  "[--scroll-area-overflow-y-end:inherit] [--scroll-area-overflow-y-start:inherit] [mask-image:linear-gradient(to_bottom,transparent,#000_min(var(--scroll-area-overflow-y-start,0px),1.5rem),#000_calc(100%_-_min(var(--scroll-area-overflow-y-end,0px),1.5rem)),transparent)]"
const FADE_X =
  "[--scroll-area-overflow-x-end:inherit] [--scroll-area-overflow-x-start:inherit] [mask-image:linear-gradient(to_right,transparent,#000_min(var(--scroll-area-overflow-x-start,0px),1.5rem),#000_calc(100%_-_min(var(--scroll-area-overflow-x-end,0px),1.5rem)),transparent)]"
const BAR =
  "flex touch-none p-0.5 opacity-0 transition-opacity duration-180 ease-out select-none data-dragging:opacity-100 data-visible:opacity-100 motion-reduce:transition-none data-[orientation=horizontal]:h-2.5 data-[orientation=vertical]:w-2.5 data-[orientation=vertical]:flex-col"
const THUMB =
  "relative rounded-control bg-border-strong/45 transition-colors duration-120 ease-out hover:bg-border-strong/70 data-dragging:bg-border-strong motion-reduce:transition-none"

export function ScrollArea({
  label,
  across,
  fade = true,
  always,
  stickToEnd,
  className,
  contentClassName,
  children,
}: {
  label: string
  across?: boolean
  fade?: boolean
  always?: boolean
  stickToEnd?: boolean
  className?: string
  contentClassName?: string
  children: ReactNode
}) {
  return (
    <ScrollAreaRoot
      type={always ? "auto" : "hover"}
      stickToEnd={stickToEnd}
      className={cn("relative min-h-0 min-w-0 overflow-hidden", className)}
    >
      <ScrollAreaViewport
        // biome-ignore lint/a11y/useSemanticElements: the viewport is the SDK's scroller, a section cannot stand in for it
        role="region"
        aria-label={label}
        tabIndex={0}
        className={cn(
          "size-full overscroll-contain rounded-[inherit] focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring",
          fade && (across ? FADE_X : FADE_Y),
        )}
      >
        <ScrollAreaContent className={contentClassName}>{children}</ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar orientation={across ? "horizontal" : "vertical"} className={BAR}>
        <ScrollAreaThumb className={THUMB} />
      </ScrollAreaScrollbar>
    </ScrollAreaRoot>
  )
}

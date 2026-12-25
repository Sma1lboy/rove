import { HoverCardContent, HoverCard as HoverCardRoot, HoverCardTrigger } from "@ui-sdk/react/hover-card"
import type { ReactNode } from "react"
import { cn } from "../cn"
import { SURFACE } from "../popover-recipes"

export const HOVER_LINK =
  "cursor-pointer rounded-xs font-medium text-foreground underline decoration-border-strong/60 underline-offset-[0.2em] transition-[text-decoration-color] duration-120 ease-out hover:decoration-foreground focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring data-open:decoration-foreground motion-reduce:transition-none"
const CARD =
  "z-30 flex w-72 max-w-[calc(100vw-16px)] origin-(--transform-origin) flex-col gap-2 p-3 font-sans text-body leading-body text-foreground outline-none transition-[opacity,scale] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] data-ending-style:scale-97 data-ending-style:opacity-0 data-ending-style:duration-110 data-ending-style:ease-in data-starting-style:scale-96 data-starting-style:opacity-0 motion-reduce:transition-none"

export function HoverCard({
  href,
  card,
  side = "bottom",
  align = "start",
  delay,
  closeDelay,
  className,
  cardClassName,
  children,
}: {
  href?: string
  card: ReactNode
  side?: "top" | "right" | "bottom" | "left"
  align?: "start" | "center" | "end"
  delay?: number
  closeDelay?: number
  className?: string
  cardClassName?: string
  children: ReactNode
}) {
  return (
    <HoverCardRoot delay={delay} closeDelay={closeDelay}>
      <HoverCardTrigger href={href} tabIndex={href ? undefined : 0} className={cn(HOVER_LINK, className)}>
        {children}
      </HoverCardTrigger>
      <HoverCardContent
        side={side}
        align={align}
        sideOffset={8}
        collisionPadding={8}
        className={cn(SURFACE, CARD, cardClassName)}
      >
        {card}
      </HoverCardContent>
    </HoverCardRoot>
  )
}

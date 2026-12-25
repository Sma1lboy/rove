import { Avatar } from "@sma1lboy/rove-ui/display/avatar.tsx"
import { HoverCard } from "@sma1lboy/rove-ui/display/hover-card.tsx"

export default function HoverCardDemo() {
  return (
    <p className="m-0 max-w-xs text-center leading-body text-muted-foreground">
      Opened by{" "}
      <HoverCard
        href="#ada"
        card={
          <>
            <span className="flex items-center gap-2.5">
              <Avatar name="Ada Lovelace" tone="primary" size="lg" status="online" />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-semibold">Ada Lovelace</span>
                <span className="truncate text-meta text-muted-foreground">ada@rove.run</span>
              </span>
            </span>
            <span className="text-muted-foreground">Works on the web client. 14 sessions this week, 11 merged.</span>
          </>
        }
      >
        Ada Lovelace
      </HoverCard>{" "}
      two minutes ago.
    </p>
  )
}

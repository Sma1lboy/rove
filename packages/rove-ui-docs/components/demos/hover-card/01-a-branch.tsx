import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { HoverCard } from "@sma1lboy/rove-ui/display/hover-card.tsx"
import { Fact, Facts } from "@sma1lboy/rove-ui/facts.tsx"

export default function HoverCardBranchDemo() {
  return (
    <HoverCard
      href="#branch"
      side="top"
      align="center"
      className="font-mono text-meta"
      card={
        <>
          <span className="flex items-center justify-between gap-2">
            <span className="truncate font-semibold">perf/cold-start</span>
            <Chip tone="warning">2 behind</Chip>
          </span>
          <Facts>
            <Fact term="Last commit">read the theme before the first paint</Fact>
            <Fact term="Checks">240 passed</Fact>
          </Facts>
        </>
      }
    >
      perf/cold-start
    </HoverCard>
  )
}

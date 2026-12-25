import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { ScrollArea } from "@sma1lboy/rove-ui/display/scroll-area.tsx"

const BRANCHES = [
  "main",
  "perf/cold-start",
  "fix/login-redirect",
  "feat/refund-rounding",
  "docs/keybindings",
  "chore/deps",
]

export default function ScrollAreaAcrossDemo() {
  return (
    <ScrollArea label="Branches" across className="w-full max-w-xs" contentClassName="flex w-max gap-2 pb-3">
      {BRANCHES.map((branch) => (
        <Chip key={branch}>{branch}</Chip>
      ))}
    </ScrollArea>
  )
}

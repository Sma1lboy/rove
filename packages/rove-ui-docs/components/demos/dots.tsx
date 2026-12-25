import { Dots } from "@sma1lboy/rove-ui/dots.tsx"

export default function DotsDemo() {
  return (
    <span className="inline-flex items-center gap-2.5 rounded-control border-hairline border-border/60 bg-panel px-4 py-2 text-meta font-medium text-muted-foreground">
      Waiting for the other device <Dots />
    </span>
  )
}

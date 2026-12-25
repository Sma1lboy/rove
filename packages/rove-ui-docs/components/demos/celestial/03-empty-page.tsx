import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CelestialPlate } from "@sma1lboy/rove-ui/celestial.tsx"

export default function CelestialEmptyPage() {
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-5 rounded-panel border-hairline border-border/60 bg-panel px-6 pt-6 pb-8 text-center">
      <CelestialPlate scene="comet" className="w-72" />
      <div className="flex flex-col gap-1.5">
        <span className="text-display font-medium">No sessions yet</span>
        <span className="text-muted-foreground">Start one and the agent gets its own copy of the project.</span>
      </div>
      <Button tone="primary" size="lg">
        New session
      </Button>
    </div>
  )
}

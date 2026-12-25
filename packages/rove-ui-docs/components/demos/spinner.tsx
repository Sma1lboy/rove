import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Spinner } from "@sma1lboy/rove-ui/display/spinner.tsx"

export default function SpinnerDemo() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <Button tone="primary" aria-busy="true">
        <Spinner size="sm" label="Pushing" />
        Pushing
      </Button>
      <span className="flex items-center gap-2 text-muted-foreground">
        <Spinner />
        Looking for worktrees
      </span>
    </div>
  )
}

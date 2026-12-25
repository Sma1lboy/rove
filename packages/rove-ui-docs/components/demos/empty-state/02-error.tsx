import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { EmptyState } from "@sma1lboy/rove-ui/display/empty-state.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function EmptyStateErrorDemo() {
  return (
    <EmptyState
      art={
        <span className="grid size-11 flex-none place-items-center rounded-overlay bg-destructive/10 text-destructive">
          <Icon name="plug" size="lg" />
        </span>
      }
      title="Could not reach the daemon"
      actions={<Button>Try again</Button>}
    >
      It may still be starting. If this stays, run rove daemon restart.
    </EmptyState>
  )
}

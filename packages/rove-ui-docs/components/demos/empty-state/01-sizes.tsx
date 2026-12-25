import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { EmptyState } from "@sma1lboy/rove-ui/display/empty-state.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function EmptyStateSizesDemo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <div className="rounded-overlay bg-canvas">
        <EmptyState
          size="sm"
          icon={<Icon name="search" />}
          title="No branch matches “cold”"
          actions={<Button size="sm">Clear</Button>}
        />
      </div>
      <div className="rounded-overlay bg-canvas">
        <EmptyState size="lg" icon={<Icon name="folder" />} title="Open a folder to start">
          Rove makes a worktree for each session, so they never step on each other.
        </EmptyState>
      </div>
    </div>
  )
}

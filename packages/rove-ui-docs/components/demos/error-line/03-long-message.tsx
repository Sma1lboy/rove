import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"

export default function ErrorLineLongMessage() {
  return (
    <div className="w-full max-w-xs rounded-panel border-hairline border-border/60 bg-panel p-4">
      <ErrorLine>
        Could not delete /Users/sam/code/rove-refunds/.worktrees/fix-refund-rounding-to-the-nearest-cent: the folder
        has uncommitted changes.
      </ErrorLine>
    </div>
  )
}

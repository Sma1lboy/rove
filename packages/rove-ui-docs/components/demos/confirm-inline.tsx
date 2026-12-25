import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ConfirmInline } from "@sma1lboy/rove-ui/confirm-inline.tsx"
import { useState } from "react"

export default function ConfirmInlineDemo() {
  const [asking, setAsking] = useState(true)
  return (
    <div className="flex w-full max-w-sm flex-col gap-3 rounded-panel border-hairline border-border/60 bg-panel p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium">fix/refund-rounding</span>
        <Button tone="dangerQuiet" disabled={asking} onClick={() => setAsking(true)}>
          Delete worktree
        </Button>
      </div>
      {asking && (
        <ConfirmInline
          title="Delete this worktree?"
          body="The branch stays. Uncommitted changes are lost."
          action="Delete"
          onCancel={() => setAsking(false)}
          onConfirm={() => setAsking(false)}
        />
      )}
    </div>
  )
}

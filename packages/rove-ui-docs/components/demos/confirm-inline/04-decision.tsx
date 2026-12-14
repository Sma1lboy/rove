import { ConfirmInline } from "@sma1lboy/rove-ui/confirm-inline.tsx"
import { useState } from "react"

export default function ConfirmInlineDecision() {
  const [answer, setAnswer] = useState("")
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <ConfirmInline
        title="Delete this worktree?"
        body="The branch stays. Uncommitted changes are lost."
        action="Delete"
        cancelLabel="Keep it"
        onCancel={() => setAnswer("Kept")}
        onConfirm={() => setAnswer("Deleted")}
      />
      <span className="text-meta text-muted-foreground">{answer}</span>
    </div>
  )
}

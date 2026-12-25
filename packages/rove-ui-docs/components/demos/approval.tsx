import { Approval, type ApprovalState } from "@sma1lboy/rove-ui/ai/approval.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

export default function ApprovalDemo() {
  const [state, setState] = useState<ApprovalState>("asking")
  return (
    <div className="flex w-full max-w-md flex-col gap-3 rounded-panel bg-canvas p-4">
      <Approval
        title="Run this command?"
        reason="The agent wants to check its fix."
        tool="bun test billing"
        detail="cd packages/billing && bun test billing --bail"
        state={state}
        onAllow={() => setState("allowed")}
        onAllowAlways={() => setState("allowed")}
        onDeny={() => setState("denied")}
      />
      {state !== "asking" && (
        <Button size="sm" className="self-start" onClick={() => setState("asking")}>
          Ask again
        </Button>
      )}
    </div>
  )
}

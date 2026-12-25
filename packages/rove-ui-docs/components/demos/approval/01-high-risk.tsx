import { Approval, type ApprovalState } from "@sma1lboy/rove-ui/ai/approval.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

export default function ApprovalHighRisk() {
  const [state, setState] = useState<ApprovalState>("asking")
  return (
    <div className="flex w-full max-w-md flex-col gap-3 rounded-panel bg-canvas p-4">
      <Approval
        risk="high"
        title="Delete the build cache?"
        reason="It is outside the project folder."
        tool="rm -rf ~/.cache/billing-build"
        detail={"rm -rf ~/.cache/billing-build\n# 1,204 files, 318 MB, last used 3 weeks ago"}
        allowLabel="Delete"
        state={state}
        onAllow={() => setState("allowed")}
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

import { Approval, type ApprovalState } from "@sma1lboy/rove-ui/ai/approval.tsx"
import { useEffect, useState } from "react"

export default function ApprovalSending() {
  const [state, setState] = useState<ApprovalState>("asking")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!busy) return
    const id = window.setTimeout(() => {
      setBusy(false)
      setState("allowed")
    }, 1600)
    return () => window.clearTimeout(id)
  }, [busy])
  useEffect(() => {
    if (state === "asking") return
    const id = window.setTimeout(() => setState("asking"), 2400)
    return () => window.clearTimeout(id)
  }, [state])
  return (
    <div className="w-full max-w-md rounded-panel bg-canvas p-4">
      <Approval
        title="Push this branch?"
        reason="The buttons wait while the answer is on its way."
        detail="git push origin fix/refund-rounding"
        state={state}
        busy={busy}
        onAllow={() => setBusy(true)}
        onDeny={() => setState("denied")}
      />
    </div>
  )
}

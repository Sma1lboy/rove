import { Approval } from "@sma1lboy/rove-ui/ai/approval.tsx"

const nothing = () => {}

export default function ApprovalDecided() {
  return (
    <div className="flex w-full max-w-md flex-col gap-1">
      <Approval title="Run this command?" tool="bun test billing" state="allowed" onAllow={nothing} onDeny={nothing} />
      <Approval title="Push to main?" tool="git push origin main" state="denied" onAllow={nothing} onDeny={nothing} />
    </div>
  )
}

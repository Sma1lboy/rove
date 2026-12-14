import { AgentGlyph } from "@sma1lboy/rove-ui/agent-status.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { PhoneStatusRow } from "@sma1lboy/rove-ui/phone.tsx"
import { useState } from "react"

export default function PhoneStatusRowExample() {
  const [flash, setFlash] = useState(0)
  return (
    <div className="flex w-full max-w-sm flex-col">
      <PhoneStatusRow
        mark={<AgentGlyph state="executing" />}
        title="Fix the login redirect"
        line2="fix/login-redirect"
        flash={flash}
        status={<Chip tone="primary">running</Chip>}
        onClick={() => setFlash(flash + 1)}
      />
      <PhoneStatusRow
        dim
        mark={<AgentGlyph state="done" />}
        title="Rounding in refunds"
        line2="feat/refund-rounding"
        status={<Chip tone="success">merged</Chip>}
      />
    </div>
  )
}

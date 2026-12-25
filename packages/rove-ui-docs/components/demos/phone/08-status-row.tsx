import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { PhoneGroup, PhoneStatusRow } from "@sma1lboy/rove-ui/phone.tsx"
import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"
import { useState } from "react"

const MARK = "grid size-8 place-items-center rounded-control bg-secondary text-muted-foreground"

export default function PhoneStatusRowExample() {
  const [flash, setFlash] = useState(0)
  return (
    <div className="w-full max-w-sm [--rule-x:3.75rem]">
      <PhoneGroup label="rove">
        <PhoneStatusRow
          mark={
            <span className={MARK}>
              <Icon name="terminal" size="md" />
            </span>
          }
          title="Fix the login redirect"
          line2="fix/login-redirect"
          flash={flash}
          status={<StatusDots look="working" since={Date.now()} />}
          onClick={() => setFlash(flash + 1)}
        />
        <PhoneStatusRow
          dim
          mark={
            <span className={MARK}>
              <Icon name="robot" size="md" />
            </span>
          }
          title="Rounding in refunds"
          line2="feat/refund-rounding"
          status={<StatusDots look="done" />}
        />
      </PhoneGroup>
    </div>
  )
}

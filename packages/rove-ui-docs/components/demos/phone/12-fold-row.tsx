import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { PhoneFoldRow, PhoneGroup, PhoneStatusRow } from "@sma1lboy/rove-ui/phone.tsx"
import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"
import { useState } from "react"

const MARK = "grid size-8 place-items-center rounded-control bg-control text-muted-foreground"
const CHILDREN = [
  { title: "Write the redirect test", line2: "fix/login-redirect-test" },
  { title: "Check the Safari cookie", line2: "fix/login-redirect-safari" },
]

export default function PhoneFoldRowExample() {
  const [open, setOpen] = useState(false)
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
          status={<StatusDots look="working" since={Date.now()} />}
          onClick={() => {}}
        />
        <PhoneFoldRow
          label={open ? "Hide sub-sessions" : `Show ${CHILDREN.length} sub-sessions`}
          a11y={
            open ? "Hide the sub-sessions of Fix the login redirect" : "Show the sub-sessions of Fix the login redirect"
          }
          expanded={open}
          onToggle={() => setOpen(!open)}
        />
        {open &&
          CHILDREN.map((child) => (
            <PhoneStatusRow
              key={child.line2}
              mark={
                <span className={MARK}>
                  <Icon name="robot" size="md" />
                </span>
              }
              title={child.title}
              line2={child.line2}
              status={<StatusDots look="done" />}
              onClick={() => {}}
            />
          ))}
      </PhoneGroup>
    </div>
  )
}

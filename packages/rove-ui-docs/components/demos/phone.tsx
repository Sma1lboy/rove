import { PhoneGroup, PhoneListRow } from "@sma1lboy/rove-ui/phone.tsx"
import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"

export default function PhoneDemo() {
  return (
    <div className="w-full max-w-sm">
      <PhoneGroup label="Sessions">
        <PhoneListRow
          title="Fix the login redirect"
          subtitle="Editing auth.test.ts"
          trailing={<StatusDots look="working" since={Date.now()} />}
          onClick={() => {}}
        />
        <PhoneListRow
          unread="Unread"
          title="Rounding in refunds"
          subtitle="Asks which rounding rule to use"
          trailing={<StatusDots look="waiting" since={Date.now()} />}
          onClick={() => {}}
        />
        <PhoneListRow
          title="Search box in the session list"
          subtitle="Finished 20 minutes ago"
          trailing={<StatusDots look="done" />}
          onClick={() => {}}
        />
      </PhoneGroup>
    </div>
  )
}
